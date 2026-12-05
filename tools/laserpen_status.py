#!/usr/bin/env python3
"""LASERPEN 实时状态小工具（仅标准库）。

命令行：
  python3 laserpen_status.py 自动化 running "检查工作流"
  python3 laserpen_status.py 5 running "检查工作流" --progress 40 --detail "第 3/8 步" --source vps-bot
  python3 laserpen_status.py 自动化 --heartbeat
  python3 laserpen_status.py --list
  python3 laserpen_status.py --clear
成员可以写名字或成员 ID（纯数字视为 ID）。状态：running | idle | paused | error | offline
服务器地址：--url 或环境变量 LASERPEN_URL（默认 http://127.0.0.1:8767）
口令：环境变量 LASERPEN_TOKEN 或 --token

在 Python 里：
  from laserpen_status import send, heartbeat
  send('自动化', 'running', '检查工作流', progress=40)
"""
import argparse, json, os, sys, time, urllib.request, urllib.error

DEFAULT_URL = os.environ.get('LASERPEN_URL', 'http://127.0.0.1:8767')


def _request(method, path, body=None, url=None, token=None, timeout=5):
    url = (url or DEFAULT_URL).rstrip('/') + path
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header('Content-Type', 'application/json')
    tok = token if token is not None else os.environ.get('LASERPEN_TOKEN', '')
    if tok:
        req.add_header('Authorization', 'Bearer ' + tok)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read())
        except Exception:
            return {'ok': False, 'error': f'HTTP {e.code}'}


def _who(member):
    s = str(member).strip()
    return {'member_id': int(s)} if s.lstrip('-').isdigit() else {'name': s}


def update(member, status, task=None, progress=None, detail=None, source='laserpen_status.py'):
    """Build one update dict (for batch posting)."""
    u = {**_who(member), 'status': status, 'source': source, 'ts': time.time()}
    if task is not None: u['task'] = task
    if progress is not None: u['progress'] = progress
    if detail is not None: u['detail'] = detail
    return u


def send(member, status, task=None, progress=None, detail=None, source='laserpen_status.py', url=None, token=None):
    return _request('POST', '/api/status', update(member, status, task, progress, detail, source), url, token)


def send_batch(updates, url=None, token=None):
    return _request('POST', '/api/status', updates, url, token)


def heartbeat(member, source='laserpen_status.py', url=None, token=None, **extra):
    return _request('POST', '/api/heartbeat', {**_who(member), 'source': source, **extra}, url, token)


def current(url=None, token=None):
    return _request('GET', '/api/status', None, url, token)


def clear(url=None, token=None):
    return _request('DELETE', '/api/status', None, url, token)


def main():
    ap = argparse.ArgumentParser(description='向 LASERPEN 总部发送实时状态')
    ap.add_argument('member', nargs='?', help='成员名字或成员 ID')
    ap.add_argument('status', nargs='?', help='running | idle | paused | error | offline')
    ap.add_argument('task', nargs='?', help='当前任务文字')
    ap.add_argument('--progress', type=float)
    ap.add_argument('--detail', help='附加说明 / 日志行')
    ap.add_argument('--source', default='cli')
    ap.add_argument('--url', default=None)
    ap.add_argument('--token', default=None)
    ap.add_argument('--heartbeat', action='store_true', help='只发送心跳')
    ap.add_argument('--list', action='store_true', help='查看当前全部实时状态')
    ap.add_argument('--clear', action='store_true', help='清空实时状态（界面回到演示数据）')
    a = ap.parse_args()
    try:
        if a.list:
            d = current(a.url, a.token)
            for m in d.get('members', []):
                print(f"{m.get('name') or m.get('member_id')}\t{m['status']}\t{m.get('progress', '')}\t{m.get('task', '')}")
            return 0 if d.get('ok') else 1
        if a.clear:
            r = clear(a.url, a.token)
        elif a.member and a.heartbeat:
            r = heartbeat(a.member, a.source, a.url, a.token)
        elif a.member and a.status:
            r = send(a.member, a.status, a.task, a.progress, a.detail, a.source, a.url, a.token)
        else:
            ap.print_help(); return 2
    except urllib.error.URLError as e:
        print('无法连接服务器：', e.reason, file=sys.stderr); return 1
    print(json.dumps(r, ensure_ascii=False))
    return 0 if r.get('ok') else 1


if __name__ == '__main__':
    sys.exit(main())
