// 实时状态叠加层：连接 run_portable.py 的 /api/events（SSE），把外部智能体状态叠加到成员名单 / 3D 人物 / 动态面板。
// 不修改 localStorage 里的成员数据（数据保护检查不受影响）；接口不可用时保持“演示数据”。
(function () {
  const UI = { running: 'working', idle: 'idle', paused: 'paused', error: 'error', offline: 'offline' };
  const records = new Map(); // key -> record from the server
  const feed = [];
  let connected = false, es = null, reconnectTimer = null, offlineAfter = 0;
  const hosted = location.hostname === "hq.your-domain.example" || location.hostname === "your-project.pages.dev" || location.hostname.endsWith(".your-project.pages.dev");
  const params = new URLSearchParams(location.search);
  if (params.get('token')) sessionStorage.setItem('laserpen-live-token', params.get('token'));
  const token = sessionStorage.getItem('laserpen-live-token') || '';
  const q = token ? '?token=' + encodeURIComponent(token) : '';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const members = () => window.officeMembers?.() || [];

  // latest record for a member: matched by member_id first, then by exact name
  function liveOf(m) {
    if (!m) return null;
    const a = records.get('id:' + m.id), b = records.get('name:' + m.name);
    const r = a && b ? (a.received >= b.received ? a : b) : a || b;
    return r ? { ...r, ui: UI[r.status] || 'idle' } : null;
  }
  window.liveOf = liveOf;
  window.liveStatus = m => liveOf(m)?.ui || null;
  window.liveState = () => ({ connected, members: [...records.values()], feed: feed.slice(-50), offlineAfter });

  function memberFor(r) {
    const ms = members();
    return ms.find(m => r.member_id != null && String(m.id) === String(r.member_id)) || ms.find(m => r.name && m.name === r.name) || null;
  }

  // ---------- UI: header badge, feed panel, legend
  const badge = $('.local');
  function renderBadge() {
    if (!badge) return;
    const mine = members().filter(m => liveOf(m));
    if (mine.length) {
      const online = mine.filter(m => liveOf(m).ui !== 'offline').length;
      badge.innerHTML = connected ? `<i style="background:#5bdfb0;box-shadow:0 0 8px #5bdfb0"></i> 实时数据 · ${online}/${mine.length} 在线` : `<i style="background:#f4bd61"></i> 实时数据 · 连接中断（显示最后状态）`;
      badge.title = '状态来自 /api/status（实时叠加，不改动本机保存的成员资料）';
      badge.classList.add('is-live');
    } else if (hosted) {
      const intel = document.documentElement.dataset.intelConnection;
      const status = intel === 'connected' ? '情报面板已连接' : intel === 'isolated' ? '情报面板已连接 · 隔离验收' : '情报连接未确认，详情见面板';
      badge.textContent = status + ' · 本地实时覆盖层未启用';
      badge.title = '情报面板独立连接管理接口；本地实时覆盖层仅用于便携运行';
      badge.classList.remove('is-live');
    } else {
      badge.innerHTML = `<i></i> 本地运行 · 演示数据${connected ? '（接口已连接，等待数据）' : ''}`;
      badge.title = connected ? '实时接口已连接，还没有收到任何智能体状态' : '未连接实时接口（用 run_portable.py 启动即可）';
      badge.classList.remove('is-live');
    }
  }
  const panel = document.createElement('div');
  panel.id = 'live-feed';
  panel.innerHTML = '<button class="live-head" type="button">实时动态 <span>0</span></button><ol></ol>';
  panel.querySelector('.live-head').onclick = () => { panel.dataset.touched = '1'; panel.classList.toggle('open'); };
  function mountPanel() { if (hosted) return; const scene = $('.scene'); if (scene && !panel.isConnected) scene.append(panel); }
  const LABEL = { running: '进行中', idle: '待命', paused: '暂停', error: '异常', offline: '离线' };
  const COLOR = { running: '#5bdfb0', idle: '#a8b4c7', paused: '#f4bd61', error: '#ff5f6d', offline: '#5d6878' };
  function renderFeed() {
    if (hosted) return;
    mountPanel();
    panel.querySelector('.live-head span').textContent = feed.length;
    panel.querySelector('ol').innerHTML = feed.slice(-30).reverse().map(e => {
      const m = memberFor(e), t = new Date((e.at || Date.now() / 1000) * 1000).toLocaleTimeString('zh-CN', { hour12: false });
      const who = m ? m.name : (e.name || e.member_id) + '（未匹配成员）';
      const txt = e.detail || e.task || '';
      return `<li><time>${t}</time><b style="color:${COLOR[e.status] || '#ccc'}">${LABEL[e.status] || esc(e.status)}</b> <strong>${esc(who)}</strong>${e.progress != null ? ` <small>${e.progress}%</small>` : ''}<span>${esc(txt)}</span>${e.source ? `<em>${esc(e.source)}</em>` : ''}</li>`;
    }).join('') || '<li class="empty">暂无实时事件 · 用 laserpen_status.py 或 POST /api/status 发送</li>';
  }
  function legend() {
    const lg = $('.legend'); if (!lg || lg.querySelector('.error')) return;
    lg.querySelector('em')?.insertAdjacentHTML('beforebegin', '<span><i class="error"></i>异常</span><span><i class="offline"></i>离线</span>');
  }
  let pending = false;
  function refresh() {
    if (pending) return; pending = true;
    requestAnimationFrame(() => { pending = false; window.officeRenderRoster?.(); renderBadge(); renderFeed(); });
  }

  // ---------- connection
  function applySnapshot(s) {
    records.clear(); feed.length = 0;
    for (const r of s.members || []) records.set(r.key, r);
    feed.push(...(s.events || []));
    offlineAfter = s.offline_after || 0;
    refresh();
  }
  async function connect() {
    if (hosted || !window.EventSource) return;
    try {
      const response = await fetch('/api/events' + q, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000) });
      const isStream = response.ok && /^text\/event-stream(?:\s*;|$)/i.test(response.headers.get('Content-Type') || '');
      await response.body?.cancel();
      if (!isStream) return;
    } catch { return; }
    es = new EventSource('/api/events' + q);
    es.addEventListener('snapshot', e => { connected = true; applySnapshot(JSON.parse(e.data)); });
    es.addEventListener('status', e => { const d = JSON.parse(e.data); records.set(d.member.key, d.member); feed.push(d.event); if (feed.length > 200) feed.shift(); if (!panel.dataset.touched) panel.classList.add('open'); refresh(); window.dispatchEvent(new CustomEvent('laserpen-live', { detail: d })); });
    es.addEventListener('heartbeat', e => { const d = JSON.parse(e.data); records.set(d.member.key, d.member); });
    es.addEventListener('reset', () => { records.clear(); feed.length = 0; refresh(); });
    es.onerror = () => {
      // Recheck the response before reopening. Access HTML must never reach EventSource.
      es.close();
      connected = false;
      refresh();
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 15000);
    };
  }
  window.addEventListener('DOMContentLoaded', () => { legend(); mountPanel(); renderBadge(); renderFeed(); });
  if (document.readyState !== 'loading') { legend(); mountPanel(); renderBadge(); renderFeed(); }
  if (hosted) new MutationObserver(renderBadge).observe(document.documentElement, { attributes: true, attributeFilter: ['data-intel-connection'] });
  connect();
})();
