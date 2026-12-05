#!/usr/bin/env python3
"""LASERPEN 便携服务器：静态页面 + 实时状态接口（仅用 Python 标准库，完全离线）。

用法：
  python3 run_portable.py                 # http://127.0.0.1:8767/
  python3 run_portable.py 8800            # 换端口
  python3 run_portable.py --host 0.0.0.0  # 局域网可访问（建议同时设置 LASERPEN_TOKEN）
  python3 run_portable.py --offline-after 120 --state ./laserpen-live-state.json

接口（详见 product/实时状态接口说明.md）：
  POST /api/status      单条或批量状态更新
  GET  /api/status      全部成员当前实时状态
  GET  /api/events      Server-Sent Events 实时推送
  POST /api/heartbeat   心跳（只刷新在线时间）
  DELETE /api/status    清空实时状态（界面回到演示数据）
  GET  /api/health      健康检查
环境变量 LASERPEN_TOKEN：设置后所有写接口必须带 Authorization: Bearer <token>
（或 X-LaserPen-Token 头）；非本机来源的读接口也需要 token（可用 ?token=）。
"""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from urllib.parse import urlparse, parse_qs
import argparse, json, os, queue, sys, threading, time, hmac

STATUSES = ('running', 'idle', 'paused', 'error', 'offline')
ALIASES = {'working': 'running', 'busy': 'running', 'active': 'running', 'waiting': 'idle', 'done': 'idle',
           'completed': 'idle', 'stopped': 'paused', 'failed': 'error', 'fail': 'error'}
MAX_BODY = 256 * 1024
MAX_EVENTS = 200


class Live:
    """Thread-safe in-memory state with JSON persistence and SSE fan-out."""

    def __init__(self, path, offline_after):
        self.path, self.offline_after = Path(path), offline_after
        self.lock = threading.RLock()
        self.members, self.events, self.clients, self.seq = {}, [], set(), 0
        self.load()

    def load(self):
        try:
            data = json.loads(self.path.read_text('utf-8'))
            self.members = data.get('members', {})
            self.events = data.get('events', [])[-MAX_EVENTS:]
            self.seq = int(data.get('seq', 0))
        except FileNotFoundError:
            pass
        except Exception as e:  # corrupt file: keep a copy, start empty
            print(f'状态文件无法读取，已忽略：{e}', file=sys.stderr)
            try:
                self.path.rename(self.path.with_suffix('.bad.json'))
            except OSError:
                pass

    def save(self):
        tmp = self.path.with_suffix('.tmp')
        tmp.write_text(json.dumps({'version': 1, 'seq': self.seq, 'members': self.members, 'events': self.events},
                                  ensure_ascii=False, indent=1), 'utf-8')
        os.replace(tmp, self.path)

    @staticmethod
    def key_of(u):
        if u.get('member_id') is not None:
            return 'id:' + str(u['member_id'])
        return 'name:' + str(u['name'])

    def validate(self, u):
        if not isinstance(u, dict):
            raise ValueError('每条更新必须是 JSON 对象')
        mid, name = u.get('member_id', u.get('id')), u.get('name')
        if mid is None and not name:
            raise ValueError('需要 member_id 或 name')
        if mid is not None:
            if isinstance(mid, bool) or not isinstance(mid, (int, str)) or (isinstance(mid, str) and not mid.strip()):
                raise ValueError('member_id 必须是整数或字符串')
            if isinstance(mid, str) and mid.strip().lstrip('-').isdigit():
                mid = int(mid.strip())
        st = str(u.get('status', '')).strip().lower()
        st = ALIASES.get(st, st)
        if st not in STATUSES:
            raise ValueError('status 必须是 ' + '|'.join(STATUSES))
        out = {'member_id': mid, 'name': str(name).strip()[:60] if name else None, 'status': st}
        for k, n in (('task', 300), ('detail', 500), ('source', 60)):
            if u.get(k) is not None:
                out[k] = str(u[k])[:n]
        if u.get('progress') is not None:
            try:
                p = float(u['progress'])
            except (TypeError, ValueError):
                raise ValueError('progress 必须是 0-100 的数字')
            if not 0 <= p <= 100:
                raise ValueError('progress 必须是 0-100 的数字')
            out['progress'] = round(p, 1)
        ts = u.get('ts')
        if ts is not None:
            if isinstance(ts, (int, float)) and not isinstance(ts, bool):
                out['ts'] = float(ts) / (1000 if ts > 1e11 else 1)  # accept seconds or milliseconds
            else:
                out['ts_text'] = str(ts)[:40]
        return out

    def heartbeat_update(self, raw):
        if not isinstance(raw, dict):
            raise ValueError('每条心跳必须是 JSON 对象')
        u = dict(raw)
        if 'status' not in u:
            mid = u.get('member_id', u.get('id'))
            if mid is None and not u.get('name'):
                raise ValueError('需要 member_id 或 name')
            probe = self.validate({**u, 'status': 'idle'})
            prev = self.members.get(self.key_of(probe))
            if prev is None:
                u['status'] = 'idle'
            elif prev['status'] == 'offline' and prev.get('reason') == 'timeout':
                u['status'] = prev.get('before', 'idle')  # back online: restore the status before the timeout
            else:
                u['status'] = prev['status']
        return self.validate(u)

    def apply(self, updates, kind='status'):
        now = time.time()
        accepted, errors, changed = [], [], []
        with self.lock:
            for i, raw in enumerate(updates):
                try:
                    if kind == 'heartbeat':
                        u = self.heartbeat_update(raw)
                    else:
                        u = self.validate(raw)
                except ValueError as e:
                    errors.append({'index': i, 'error': str(e)})
                    continue
                k = self.key_of(u)
                prev = self.members.get(k, {})
                rec = {**u, 'key': k, 'received': now, 'last_seen': now}
                for f in ('task', 'progress', 'detail') if kind == 'heartbeat' else ('task',):
                    if f not in u and prev.get(f) is not None:
                        rec[f] = prev[f]
                rec.pop('reason', None)
                rec.pop('before', None)
                if not rec.get('name') and prev.get('name'):
                    rec['name'] = prev['name']
                self.members[k] = rec
                self.seq += 1
                quiet = kind == 'heartbeat' and prev.get('status') == rec['status'] and prev.get('task') == rec.get('task')
                ev = {'seq': self.seq, 'type': kind, **{f: rec.get(f) for f in ('key', 'member_id', 'name', 'status', 'task', 'progress', 'detail', 'source')}, 'at': now}
                if not quiet:
                    self.events.append(ev)
                accepted.append(k)
                changed.append((ev, rec, quiet))
            self.events = self.events[-MAX_EVENTS:]
            if changed:
                self.save()
        for ev, rec, quiet in changed:
            self.broadcast('heartbeat' if quiet else 'status', {'event': ev, 'member': rec})
        return accepted, errors

    def sweep(self):
        """Mark members without a heartbeat/update for offline_after seconds as offline."""
        if self.offline_after <= 0:
            return
        now, changed = time.time(), []
        with self.lock:
            for k, rec in self.members.items():
                if rec['status'] != 'offline' and now - rec.get('last_seen', now) > self.offline_after:
                    rec['before'], rec['status'], rec['reason'] = rec['status'], 'offline', 'timeout'
                    self.seq += 1
                    ev = {'seq': self.seq, 'type': 'timeout', 'key': k, 'member_id': rec.get('member_id'), 'name': rec.get('name'),
                          'status': 'offline', 'task': rec.get('task'), 'detail': f'{self.offline_after:g} 秒无心跳，判定离线', 'source': 'server', 'at': now}
                    self.events.append(ev)
                    changed.append((ev, dict(rec)))
            if changed:
                self.events = self.events[-MAX_EVENTS:]
                self.save()
        for ev, rec in changed:
            self.broadcast('status', {'event': ev, 'member': rec})

    def clear(self):
        with self.lock:
            self.members, self.events = {}, []
            self.seq += 1
            self.save()
        self.broadcast('reset', {'seq': self.seq})

    def snapshot(self):
        with self.lock:
            return {'server_time': time.time(), 'offline_after': self.offline_after, 'seq': self.seq,
                    'members': list(self.members.values()), 'events': self.events[-50:]}

    def broadcast(self, event, data):
        msg = f'event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n'.encode()
        for q in list(self.clients):
            try:
                q.put_nowait(msg)
            except queue.Full:
                pass


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.css': 'text/css', '.html': 'text/html; charset=utf-8'}
    live: Live = None
    token = ''
    protocol_version = 'HTTP/1.1'

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, max-age=0')
        super().end_headers()

    def log_message(self, *a):
        pass

    # ---------- helpers
    def json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def authorized(self, write):
        if not self.token:
            return True
        loopback = self.client_address[0] in ('127.0.0.1', '::1')
        if not write and loopback:
            return True
        given = self.headers.get('X-LaserPen-Token') or ''
        auth = self.headers.get('Authorization') or ''
        if auth.lower().startswith('bearer '):
            given = auth[7:].strip()
        if not given:
            given = (parse_qs(urlparse(self.path).query).get('token') or [''])[0]
        return hmac.compare_digest(given.encode(), self.token.encode())

    def raw_body(self):
        # always drain the request body so keep-alive connections stay in sync, even for rejected requests
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            n = 0
        if n > MAX_BODY:
            self.close_connection = True
            return None
        return self.rfile.read(n) if n > 0 else b''

    def body(self, raw):
        if raw is None:
            raise ValueError('请求体过大')
        ctype = (self.headers.get('Content-Type') or '').split(';')[0].strip().lower()
        if ctype != 'application/json':  # also blocks cross-site "simple" form posts
            raise ValueError('Content-Type 必须是 application/json')
        data = json.loads(raw or b'null')
        if isinstance(data, dict) and isinstance(data.get('updates'), list):
            return data['updates']
        return data if isinstance(data, list) else [data]

    def route(self):
        return urlparse(self.path).path.rstrip('/') or '/'

    # ---------- verbs
    def do_GET(self):
        r = self.route()
        if not r.startswith('/api/'):
            return super().do_GET()
        if not self.authorized(False):
            return self.json(401, {'ok': False, 'error': '需要 token'})
        if r == '/api/status':
            self.live.sweep()
            return self.json(200, {'ok': True, **self.live.snapshot()})
        if r == '/api/health':
            return self.json(200, {'ok': True, 'token_required': bool(self.token), 'offline_after': self.live.offline_after, 'members': len(self.live.members)})
        if r == '/api/events':
            return self.sse()
        return self.json(404, {'ok': False, 'error': '未知接口'})

    def do_HEAD(self):
        if self.route().startswith('/api/'):
            return self.json(405, {'ok': False})
        return super().do_HEAD()

    def do_POST(self):
        r = self.route()
        raw = self.raw_body()
        if r not in ('/api/status', '/api/heartbeat'):
            return self.json(404, {'ok': False, 'error': '未知接口'})
        if not self.authorized(True):
            return self.json(401, {'ok': False, 'error': 'token 无效或缺失'})
        try:
            updates = self.body(raw)
        except (ValueError, json.JSONDecodeError, UnicodeDecodeError) as e:
            return self.json(400, {'ok': False, 'error': str(e)})
        if not updates or len(updates) > 500:
            return self.json(400, {'ok': False, 'error': '需要 1-500 条更新'})
        acc, errs = self.live.apply(updates, 'heartbeat' if r == '/api/heartbeat' else 'status')
        return self.json(200 if acc else 400, {'ok': bool(acc), 'accepted': len(acc), 'errors': errs})

    def do_DELETE(self):
        self.raw_body()
        if self.route() != '/api/status':
            return self.json(404, {'ok': False, 'error': '未知接口'})
        if not self.authorized(True):
            return self.json(401, {'ok': False, 'error': 'token 无效或缺失'})
        self.live.clear()
        return self.json(200, {'ok': True})

    def do_OPTIONS(self):  # no CORS: cross-origin writes stay blocked by the browser
        self.send_response(204)
        self.send_header('Content-Length', '0')
        self.end_headers()

    def sse(self):
        q = queue.Queue(maxsize=500)
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream; charset=utf-8')
        self.send_header('Connection', 'keep-alive')
        self.send_header('X-Accel-Buffering', 'no')
        self.end_headers()
        self.close_connection = True
        try:
            self.wfile.write(f'retry: 3000\nevent: snapshot\ndata: {json.dumps(self.live.snapshot(), ensure_ascii=False)}\n\n'.encode())
            self.wfile.flush()
            self.live.clients.add(q)
            while True:
                try:
                    msg = q.get(timeout=15)
                except queue.Empty:
                    msg = b': keepalive\n\n'
                self.wfile.write(msg)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            self.live.clients.discard(q)


def main():
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser(description='LASERPEN 便携服务器（静态页面 + 实时状态接口）')
    ap.add_argument('port', nargs='?', type=int, default=8767)
    ap.add_argument('--host', default='127.0.0.1', help='监听地址，默认仅本机；局域网用 0.0.0.0')
    ap.add_argument('--offline-after', type=float, default=float(os.environ.get('LASERPEN_OFFLINE_AFTER', 90)),
                    help='多少秒没有更新/心跳判定离线，0 表示不判定（默认 90）')
    ap.add_argument('--state', default=str(here / 'laserpen-live-state.json'), help='实时状态持久化文件')
    a = ap.parse_args()
    Handler.live = Live(a.state, a.offline_after)
    Handler.token = os.environ.get('LASERPEN_TOKEN', '')
    root = here.parent
    try:
        server = ThreadingHTTPServer((a.host, a.port), partial(Handler, directory=str(root)))
    except OSError as e:
        print(f'无法监听 {a.host}:{a.port}（{e}）：可能已有一个副本在运行，直接打开 http://127.0.0.1:{a.port}/ 即可。', flush=True)
        sys.exit(1)
    server.daemon_threads = True

    def sweeper():
        while True:
            time.sleep(2)
            try:
                Handler.live.sweep()
            except Exception as e:
                print('离线判定出错：', e, file=sys.stderr)
    threading.Thread(target=sweeper, daemon=True).start()
    if a.host not in ('127.0.0.1', 'localhost', '::1') and not Handler.token:
        print('⚠ 正在对局域网开放且未设置 LASERPEN_TOKEN，任何同网设备都能写入状态。', flush=True)
    print(f'交接副本已启动：http://{"127.0.0.1" if a.host in ("0.0.0.0", "") else a.host}:{a.port}/ （Control-C停止）', flush=True)
    print(f'实时状态接口：POST/GET /api/status · GET /api/events · 离线判定 {a.offline_after:g}s · token {"已启用" if Handler.token else "未启用"} · 状态文件 {a.state}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
