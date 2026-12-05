// Room editor for luxe floors: floating panel over the 3D scene + drag-to-move in the scene.
import * as T from 'three';
import { STYLE_META, ADDABLE, metaOf, styleLabel, FLOOR_MATS, SIDE_LABEL, validateLuxeRoom, findFreeSlot, floorDims, assignedIn, stationCount } from './layout.js';

let api, panel, floorId, selectedId = null, dragMode = false, highlight = null, drag = null;
const $ = (sel, root = panel) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round = v => Math.round(v * 10) / 10;

export function initEditor(a) {
  api = a;
  panel = document.createElement('div'); panel.id = 'luxe-editor'; panel.hidden = true;
  panel.style.cssText = 'position:absolute;top:58px;right:12px;bottom:58px;width:300px;z-index:8;overflow:auto;background:#0e1a29f2;border:1px solid #2e4558;border-radius:10px;padding:12px;font-size:12px;color:#dce7ef;box-shadow:0 10px 30px #0008';
  document.querySelector('.scene').append(panel);
  const css = document.createElement('style');
  css.textContent = '#luxe-editor label{display:flex;flex-direction:column;gap:3px;margin:6px 0;color:#9fb3c4}#luxe-editor input,#luxe-editor select{background:#132538;color:#e6eef4;border:1px solid #33506a;border-radius:6px;padding:6px;font-size:12px}#luxe-editor .row{display:flex;gap:6px}#luxe-editor .row>*{flex:1}#luxe-editor button{font-size:12px;padding:6px 9px;margin:3px 3px 3px 0}#luxe-editor .rooms button{display:block;width:100%;text-align:left}#luxe-editor .rooms button.sel{border-color:#64d7b8;background:#1b3a3a}#luxe-editor h3{margin:12px 0 4px;font-size:13px;color:#fff}#luxe-editor .msg{min-height:18px;color:#f4bd61;margin:6px 0}#luxe-editor .ok{color:#6fe0b8}#luxe-editor .danger{border-color:#a5525b;color:#ffb3bb}#luxe-editor .hint{color:#7f96aa;font-size:11px;line-height:1.5}';
  document.head.append(css);
  const c = api.canvas;
  c.addEventListener('pointerdown', onDown, { capture: true });
  window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp);
}

const floor = () => api.data().floors.find(f => f.id === floorId);
const room = id => floor()?.rooms.find(r => r.id === id);
function msg(t, ok = false) { const m = $('.msg'); if (m) { m.textContent = t; m.className = 'msg' + (ok ? ' ok' : ''); } }
function commit(text) { api.save(); api.rebuild(); render(); showHighlight(); msg(text, true); }

export function openEditor(id) {
  floorId = id; const f = floor(); if (!f) return;
  if (!api.isLuxe(f)) { api.ensureLuxe(f); }
  api.selectFloor(id); panel.hidden = false; selectedId = selectedId && room(selectedId) ? selectedId : f.rooms[0]?.id || null; render(); showHighlight();
}
export function closeEditor() { panel.hidden = true; dragMode = false; clearHighlight(); }
export const editorOpen = () => !panel.hidden;

function deptOptions(sel) { return ['公共空间', ...api.departments()].map((n, i) => `<option value="${i - 1}" ${(sel ?? -1) === i - 1 ? 'selected' : ''}>${esc(n)}</option>`).join(''); }
function styleOptions(sel) { const keys = [...new Set([...ADDABLE, sel])]; return keys.map(k => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(styleLabel(k))}</option>`).join(''); }
function matOptions(sel) { return Object.entries(FLOOR_MATS).map(([k, n]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${n}</option>`).join(''); }
function sideOptions(sel) { return Object.entries(SIDE_LABEL).map(([k, n]) => `<option value="${k}" ${k === (sel || 'auto') ? 'selected' : ''}>${n}</option>`).join(''); }

function render() {
  const f = floor(); if (!f) return; const { W, D } = floorDims(f), r = room(selectedId) || (pendingNew && pendingNew.id === selectedId ? pendingNew : null);
  panel.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:14px">编辑楼层 · ${esc(f.name)}</b><button data-a="close" aria-label="关闭编辑器">×</button></div>
  <p class="hint">楼板 ${W * 2} × ${D * 2} 米（X ±${W}，Z ±${D}）。修改即时保存到本机浏览器。</p>
  <button data-a="drag" style="${dragMode ? 'border-color:#64d7b8;background:#1b3a3a' : ''}">${dragMode ? '✋ 拖动房间：开（左键拖动房间）' : '✋ 拖动房间：关'}</button>
  <div class="msg"></div>
  <h3>房间（${f.rooms.length}）</h3><div class="rooms">${f.rooms.map(o => `<button data-room="${o.id}" class="${o.id === selectedId ? 'sel' : ''}">${esc(o.name)} <small style="color:#7f96aa">· ${esc(styleLabel(o.style))}</small></button>`).join('')}</div>
  <button data-a="new">＋ 新增房间</button>
  ${r ? roomForm(r) : ''}
  <h3>楼层</h3>
  <label>楼层名称<input id="fe-name" value="${esc(f.name)}"></label><label>用途<input id="fe-use" value="${esc(f.use || '')}"></label>
  <div class="row"><label>楼板宽 (X)<input id="fe-w" type="number" step="1" value="${W * 2}"></label><label>楼板深 (Z)<input id="fe-d" type="number" step="1" value="${D * 2}"></label></div>
  <label>扩建 / 缩小方向<select id="fe-dir"><option value="x">向右扩（+X，房间贴左墙不动）</option><option value="z">向前扩（+Z，房间贴后墙不动）</option><option value="c">两侧均分</option></select></label>
  <button data-a="save-floor">保存楼层信息 / 尺寸</button><button data-a="del-floor" class="danger">删除本楼层</button>`;
  panel.querySelectorAll('[data-room]').forEach(b => b.onclick = () => { selectedId = b.dataset.room; render(); showHighlight(); });
  panel.querySelectorAll('[data-a]').forEach(b => b.onclick = () => action(b.dataset.a));
  const st = $('#re-style'); if (st) st.onchange = () => { const m = metaOf(st.value); $('#re-mat').value = m.floor; $('#re-part').value = m.partition; for (const [id, k] of [['#re-w', 0], ['#re-d', 1]]) { const e = $(id); if (e && +e.value < m.min[k]) e.value = m.min[k]; } };
}
function roomForm(r) {
  const a = assignedIn(api.data(), r), isNew = r.__new;
  return `<h3>${isNew ? '新增房间' : '房间设置'}</h3>
  <label>名称<input id="re-name" value="${esc(r.name)}" maxlength="30"></label>
  <label>类型<select id="re-style">${styleOptions(r.style)}</select></label>
  <div class="row"><label>部门<select id="re-dept">${deptOptions(r.dept)}</select></label><label>工位数<input id="re-cap" type="number" min="0" max="12" value="${r.memberIndex !== undefined ? 1 : (r.capacity ?? 0)}" ${r.memberIndex !== undefined ? 'disabled title="专属成员房间固定 1 个工位"' : ''}></label></div>
  <div class="row"><label>地面材质<select id="re-mat">${matOptions(r.floorMat || metaOf(r.style).floor)}</select></label><label>隔断<select id="re-part"><option value="glass" ${(r.partition || metaOf(r.style).partition) === 'glass' ? 'selected' : ''}>玻璃隔断</option><option value="open" ${(r.partition || metaOf(r.style).partition) === 'open' ? 'selected' : ''}>开放式</option></select></label></div>
  <label>门的方向<select id="re-door">${sideOptions(r.doorSide)}</select></label>
  <div class="row"><label>中心 X<input id="re-x" type="number" step="0.1" value="${r.x}"></label><label>中心 Z<input id="re-z" type="number" step="0.1" value="${r.z}"></label></div>
  <div class="row"><label>宽 (X)<input id="re-w" type="number" step="0.1" value="${r.w}"></label><label>深 (Z)<input id="re-d" type="number" step="0.1" value="${r.d}"></label></div>
  <p class="hint">${isNew ? '确认后才会加入楼层。' : `ID：${esc(r.id)}${a.n ? `；已入座成员 ${a.n} 位（不能删除或改部门）` : ''}`}</p>
  <button data-a="apply">${isNew ? '添加到本层' : '应用修改'}</button>${isNew ? '<button data-a="cancel-new">取消</button>' : '<button data-a="delete" class="danger">删除该房间</button>'}`;
}
function readForm(r) {
  const v = id => $(id).value, dept = +v('#re-dept'), style = v('#re-style');
  const next = { ...r, name: v('#re-name').trim(), style, layout: style, dept: dept < 0 ? null : dept, x: round(+v('#re-x')), z: round(+v('#re-z')), w: round(+v('#re-w')), d: round(+v('#re-d')), floorMat: v('#re-mat'), partition: v('#re-part'), capacityLocked: true };
  if (r.memberIndex === undefined) next.capacity = Math.max(0, Math.min(12, Math.round(+v('#re-cap') || 0)));
  const door = v('#re-door'); if (door === 'auto') delete next.doorSide; else next.doorSide = door;
  delete next.__new; return next;
}
function action(a) {
  const f = floor(), data = api.data();
  try {
    if (a === 'close') return closeEditor();
    if (a === 'drag') { dragMode = !dragMode; render(); return msg(dragMode ? '拖动模式已开启：在场景中按住房间拖动，松开后保存；视角旋转暂停。' : '拖动模式已关闭。', true); }
    if (a === 'new') {
      const style = 'office', m = STYLE_META[style], proto = { id: api.uid(), floorId: f.id, name: '新办公室', style, layout: style, dept: null, w: m.w, d: m.d, capacity: 2, capacityLocked: true, floorMat: m.floor, partition: m.partition, shape: 'luxe', furniture: [{ id: api.uid(), recipe: style, placement: 'room-local' }] };
      let slot = null; for (const [w, d] of [[5, 4.4], [4.4, 3.6], [3.6, 3]]) { Object.assign(proto, { w, d }); slot = findFreeSlot(f, proto, data); if (slot) break; }
      if (!slot) throw Error('本层已没有空位：可在下方“楼板宽/深”扩建楼层，或先缩小/删除其他房间，或新建楼层');
      Object.assign(proto, slot, { __new: true }); pendingNew = proto; selectedId = proto.id; render(); showHighlight(proto);
      return msg('已找到空位，调整类型/尺寸后点“添加到本层”。', true);
    }
    if (a === 'cancel-new') { pendingNew = null; selectedId = f.rooms[0]?.id || null; render(); showHighlight(); return; }
    if (a === 'apply') {
      const r = room(selectedId), isNew = !r && pendingNew && pendingNew.id === selectedId, base = r || pendingNew; const next = readForm(base);
      if (isNew) next.furniture = [{ id: api.uid(), recipe: next.style, placement: 'room-local' }];
      const err = validateLuxeRoom(f, next, data, r || null); if (err) throw Error(err);
      if (isNew) { f.rooms.push(next); pendingNew = null; } else Object.assign(r, next);
      if (r && r.memberIndex === undefined && next.capacity === undefined) delete r.capacity;
      return commit(isNew ? `已添加「${next.name}」` : `已保存「${next.name}」`);
    }
    if (a === 'delete') {
      const r = room(selectedId); if (!r) return; const as = assignedIn(data, r);
      if (as.n) throw Error(`「${r.name}」有 ${as.n} 位成员入座，请先在“管理成员工位”中把成员调到其他工位`);
      if (!window.confirm(`确定删除「${r.name}」？此操作会立即保存。`)) return;
      f.rooms = f.rooms.filter(o => o.id !== r.id); selectedId = f.rooms[0]?.id || null; return commit(`已删除「${r.name}」`);
    }
    if (a === 'save-floor') {
      const n = $('#fe-name').value.trim(); if (!n) throw Error('请输入楼层名称');
      const w = Math.round(+$('#fe-w').value), dp = Math.round(+$('#fe-d').value), dir = $('#fe-dir').value, ow = f.width || 18, od = f.depth || 13;
      if (!(w >= 10 && w <= 40 && dp >= 8 && dp <= 30)) throw Error('楼板宽 10–40 米，深 8–30 米');
      const sx = dir === 'x' ? -(w - ow) / 2 : 0, sz = dir === 'z' ? -(dp - od) / 2 : 0;
      const trial = { ...f, width: w, depth: dp, rooms: f.rooms.map(r => ({ ...r, x: round(r.x + sx), z: round(r.z + sz) })) };
      if (w !== ow || dp !== od) for (const r of trial.rooms) { const { W, D } = floorDims(trial); if (r.x - r.w / 2 < -W - .01 || r.x + r.w / 2 > W + .01 || r.z - r.d / 2 < -D - .01 || r.z + r.d / 2 > D + .01) throw Error(`缩小后「${r.name}」会超出楼板，请先移动或缩小它`); }
      f.name = n; f.use = $('#fe-use').value; f.width = w; f.depth = dp; f.rooms.forEach((r, i) => { r.x = trial.rooms[i].x; r.z = trial.rooms[i].z; });
      api.save(); api.rebuild(); api.navigation(); render(); showHighlight(); return msg(w !== ow || dp !== od ? `楼板已调整为 ${w} × ${dp} 米` : '楼层信息已保存', true);
    }
    if (a === 'del-floor') {
      if (f.rooms.length || api.agentsOn(f.id)) throw Error('只能删除没有房间和成员的空楼层，请先删除本层所有房间');
      if (data.floors.length <= 1) throw Error('至少保留一层');
      if (!window.confirm(`确定删除楼层「${f.name}」？`)) return;
      data.floors = data.floors.filter(o => o.id !== f.id); api.save(); closeEditor(); api.rebuild(); api.selectFloor(data.floors[0].id); return;
    }
  } catch (e) { msg(e.message); }
}
let pendingNew = null;
export const editorFloor = () => floorId;
export function startNewRoom() { action('new'); }

// ---- highlight & drag ------------------------------------------------------
function clearHighlight() { if (highlight) { highlight.removeFromParent(); highlight.geometry.dispose(); highlight = null; } }
function showHighlight(r = room(selectedId) || (pendingNew && pendingNew.id === selectedId ? pendingNew : null), color = 0x5fe0c8) {
  clearHighlight(); if (!r || panel.hidden) return; const g = api.floorGroup(floorId); if (!g) return;
  highlight = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(r.w, 2.9, r.d)), new T.LineBasicMaterial({ color, transparent: true, opacity: .9, depthTest: false }));
  highlight.renderOrder = 10; highlight.position.set(r.x, 1.45, r.z); g.add(highlight);
}
function floorPoint(e) {
  const rect = api.canvas.getBoundingClientRect(), p = new T.Vector2((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1);
  const ray = new T.Raycaster(); ray.setFromCamera(p, api.camera); const g = api.floorGroup(floorId); const y = g ? g.position.y + .05 : 0;
  const hit = new T.Vector3(); return ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -y), hit) ? hit : null;
}
function onDown(e) {
  if (panel.hidden || !dragMode || e.button !== 0) return; const p = floorPoint(e), f = floor(); if (!p || !f) return;
  const r = [...f.rooms].reverse().find(o => Math.abs(p.x - o.x) <= o.w / 2 && Math.abs(p.z - o.z) <= o.d / 2); if (!r) return;
  api.controls.enabled = false; selectedId = r.id; render(); drag = { r, start: p, x: r.x, z: r.z, nx: r.x, nz: r.z }; showHighlight(r); e.preventDefault();
}
function onMove(e) {
  if (!drag) return; const p = floorPoint(e); if (!p) return;
  drag.nx = round(drag.x + p.x - drag.start.x); drag.nz = round(drag.z + p.z - drag.start.z);
  const err = validateLuxeRoom(floor(), { ...drag.r, x: drag.nx, z: drag.nz }, api.data(), drag.r);
  if (highlight) { highlight.position.set(drag.nx, 1.45, drag.nz); highlight.material.color.set(err ? 0xff6b6b : 0x5fe0c8); }
  msg(err ? '⚠ ' + err : `移动到 X ${drag.nx} · Z ${drag.nz}，松开保存`, !err);
}
function onUp() {
  if (!drag) return; const d = drag; drag = null; api.controls.enabled = true;
  if (d.nx === d.x && d.nz === d.z) return showHighlight(d.r);
  const err = validateLuxeRoom(floor(), { ...d.r, x: d.nx, z: d.nz }, api.data(), d.r);
  if (err) { showHighlight(d.r); return msg('未移动：' + err); }
  d.r.x = d.nx; d.r.z = d.nz; commit(`「${d.r.name}」已移动到 X ${d.nx} · Z ${d.nz}`);
}
// programmatic hook for tests / automation
export function moveRoomBy(id, dx, dz) { const r = room(id); const n = { ...r, x: round(r.x + dx), z: round(r.z + dz) }; const err = validateLuxeRoom(floor(), n, api.data(), r); if (err) return err; Object.assign(r, n); commit('moved'); return null; }

// ---- new floor dialog ------------------------------------------------------
export function newFloorDialog() {
  let d = document.querySelector('#luxe-new-floor'); if (!d) { d = document.createElement('dialog'); d.id = 'luxe-new-floor'; document.body.append(d); }
  const data = api.data();
  d.innerHTML = `<form method="dialog" style="min-width:320px"><div class="dialog-top"><h2>新增楼层（精装）</h2><button value="cancel">×</button></div>
  <label>楼层名称<input id="nf-name" value="${data.floors.length + 1}F · 新楼层"></label><label>用途<input id="nf-use" value="办公"></label>
  <div class="fields"><label>宽度 (米)<input id="nf-w" type="number" value="18" min="10" max="30"></label><label>深度 (米)<input id="nf-d" type="number" value="13" min="8" max="24"></label></div>
  <label>初始布局<select id="nf-tpl"><option value="office">标准办公层（2 间办公室 + 会议室 + 会客区）</option><option value="empty">空楼层</option></select></label>
  <p id="nf-err" style="color:#f4bd61"></p><button id="nf-ok" value="default">创建楼层</button></form>`;
  d.querySelector('#nf-ok').onclick = e => {
    e.preventDefault();
    const name = d.querySelector('#nf-name').value.trim(), w = Math.round(+d.querySelector('#nf-w').value), dp = Math.round(+d.querySelector('#nf-d').value);
    if (!name) return d.querySelector('#nf-err').textContent = '请输入楼层名称';
    if (!(w >= 10 && w <= 30 && dp >= 8 && dp <= 24)) return d.querySelector('#nf-err').textContent = '宽度 10–30 米，深度 8–24 米';
    const f = { id: api.uid(), name, use: d.querySelector('#nf-use').value, width: w, depth: dp, renderStyle: 'luxe', rooms: [] };
    if (d.querySelector('#nf-tpl').value === 'office') {
      const W = w / 2, D = dp / 2, mk = (style, name, x0, z0, x1, z1, extra = {}) => ({ id: api.uid(), floorId: f.id, name, style, layout: style, dept: null, x: round((x0 + x1) / 2), z: round((z0 + z1) / 2), w: round(x1 - x0), d: round(z1 - z0), capacityLocked: true, shape: 'luxe', furniture: [{ id: api.uid(), recipe: style, placement: 'room-local' }], ...extra });
      const mx = round(-W + w * .5), mz = round(-D + dp * .5);
      const cands = [mk('office', '办公室 A', -W + .1, -D + .1, mx - .7, mz - .6, { capacity: 4 }), mk('meeting', '会议室', mx + .7, -D + .1, W - .1, mz - .6), mk('office', '办公室 B', -W + .1, mz + .6, mx - .7, D - .1, { capacity: 4 }), mk('lounge', '休息会客区', mx + .7, mz + .6, W - .1, D - .1)];
      for (const r of cands) if (!validateLuxeRoom(f, r, data)) f.rooms.push(r);
    }
    data.floors.push(f); api.save(); api.rebuild(); api.navigation(); api.selectFloor(f.id); d.close(); openEditor(f.id);
  };
  d.showModal();
}
