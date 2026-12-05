// Pure layout logic for luxe floors: room types, edges/doors/frames, station counts and validation.
// Shared by the renderer (floor.js) and the editor (editor.js) so what validates is what renders.

export const STYLE_META = {
  executive: { label: 'CEO办公室', floor: 'floorWood', partition: 'glass', min: [4.5, 4.5], w: 6.5, d: 5.5, stations: 'one' },
  assistant: { label: '助理办公室', floor: 'floorWoodLight', partition: 'glass', min: [4, 3], w: 6, d: 3.6, stations: 'desks' },
  office: { label: '办公室', floor: 'floorWoodLight', partition: 'glass', min: [3.5, 3], w: 5, d: 4.4, stations: 'desks' },
  command: { label: '指挥中心', floor: 'floorMarble', partition: 'open', min: [5, 5], w: 8, d: 6.5, stations: 'console' },
  meeting: { label: '会议室', floor: 'floorMarble', partition: 'glass', min: [3.6, 3], w: 5, d: 4, stations: 'none' },
  lounge: { label: '休息会客区', floor: 'floorWood', partition: 'open', min: [3, 3], w: 4.5, d: 4, stations: 'none' },
  'executive-lounge': { label: '会议 + 会客区', floor: 'floorWood', partition: 'open', min: [7, 3.5], w: 8.2, d: 4.2, stations: 'none' },
  // v6: 1F 部门房型（同一套精装组件）
  research: { label: '情报研究室', floor: 'floorWoodLight', partition: 'glass', min: [4, 4], w: 5.4, d: 5.2, stations: 'desks' },
  trading: { label: '交易室', floor: 'floorWalnut', partition: 'glass', min: [5, 4.4], w: 7.5, d: 5.6, stations: 'desks', pitch: 2.65 },
  engineering: { label: '研发室', floor: 'floorWood', partition: 'glass', min: [4.2, 4.4], w: 5.7, d: 6, stations: 'desks' },
  content: { label: '内容工作室', floor: 'floorCarpet', partition: 'glass', min: [4.6, 4.4], w: 7.2, d: 5.4, stations: 'desks', rowsMax: 1 },
  infrastructure: { label: '机房', floor: 'floorStoneWarm', partition: 'glass', min: [4.2, 4.2], w: 5.3, d: 4.7, stations: 'desks', pitch: 2.3, rowsMax: 1 },
  cafe: { label: '接待 · 茶水间', floor: 'floorMarble', partition: 'open', min: [3.8, 3.6], w: 4.6, d: 4.3, stations: 'none' },
  // v8: compact department rooms + archive
  automation: { label: '自动化研发室（紧凑）', floor: 'floorWalnut', partition: 'glass', min: [3.8, 3.6], w: 4.4, d: 4.4, stations: 'desks', pitch: 1.9, desk: 1.35 },
  miners: { label: '矿工部（紧凑 · VPS）', floor: 'floorStoneWarm', partition: 'glass', min: [3.2, 3.2], w: 3.6, d: 3.8, stations: 'desks', pitch: 2, desk: 1.2, rowsMax: 1 },
  script: { label: '脚本工程师办公室', floor: 'floorWood', partition: 'glass', min: [3.4, 3.2], w: 5.8, d: 3.4, stations: 'desks', pitch: 2.2, desk: 1.5, rowsMax: 1 },
  archive: { label: '档案室', floor: 'floorWalnut', partition: 'glass', min: [3.4, 3.4], w: 4, d: 4.6, stations: 'none' },
};
// Desk width per room type: bigger departments get bigger desks (room.deskW overrides).
export const DESK_W = { trading: 2.3, engineering: 2.0, research: 1.85, office: 1.8, assistant: 1.8, content: 1.6, infrastructure: 1.7, automation: 1.35, miners: 1.2, script: 1.5 };
export const deskWidth = r => +r.deskW || STYLE_META[r.style]?.desk || DESK_W[r.style] || 1.8;
export const ADDABLE = ['executive', 'office', 'command', 'meeting', 'lounge', 'assistant', 'executive-lounge', 'research', 'trading', 'engineering', 'content', 'infrastructure', 'cafe', 'automation', 'miners', 'script', 'archive'];
export const metaOf = s => STYLE_META[s] || STYLE_META.office;
export const styleLabel = s => STYLE_META[s] ? STYLE_META[s].label : '办公室（原类型 ' + s + '）';
export const FLOOR_MATS = { floorWood: '橡木地板', floorWoodLight: '浅色木地板', floorWalnut: '胡桃木地板', floorMarble: '浅色大理石', floorStoneWarm: '暖色石材', floorCarpet: '深灰地毯' };
export const SIDES = ['-x', '+x', '-z', '+z'];
export const SIDE_LABEL = { auto: '自动', '-x': '朝左墙 (−X)', '+x': '朝右 (+X)', '-z': '朝后墙 (−Z)', '+z': '朝前 (+Z)' };
const NORMAL = { '-x': [-1, 0], '+x': [1, 0], '-z': [0, -1], '+z': [0, 1] };
const OPP = { '-x': '+x', '+x': '-x', '-z': '+z', '+z': '-z' };
const THETA = { '-z': 0, '-x': Math.PI / 2, '+x': -Math.PI / 2, '+z': Math.PI };
export const DOOR = 1.3, SNAP = 1.35, SHARE_GAP = .95;

export function floorDims(f) { return { W: (f.width || 18) / 2, D: (f.depth || 13) / 2 }; }
export const partitionOf = r => r.partition || metaOf(r.style).partition;
export function stationCount(r) {
  if (r.dept === null || r.dept === undefined) return 0;
  if (r.memberIndex !== undefined) return 1;
  const s = metaOf(r.style).stations;
  return s === 'one' ? 1 : s === 'desks' ? Math.max(1, r.capacity || 1) : s === 'console' ? Math.min(5, Math.max(1, r.capacity || 1)) : 0;
}
const rawRect = r => ({ x0: r.x - r.w / 2, x1: r.x + r.w / 2, z0: r.z - r.d / 2, z1: r.z + r.d / 2 });

// Full layout of a floor: per room adjusted rect, edge types, back side, door, corridor point, frame.
export function layoutFloor(f, rooms = f.rooms) {
  const { W, D } = floorDims(f), raw = rooms.map(rawRect), out = new Map();
  rooms.forEach((r, i) => {
    const q = raw[i], sides = {};
    for (const s of SIDES) {
      const ax = s[1], hi = s[0] === '+', coord = ax === 'x' ? (hi ? q.x1 : q.x0) : (hi ? q.z1 : q.z0);
      const len = ax === 'x' ? q.z1 - q.z0 : q.x1 - q.x0, e = { side: s, type: 'free', coord, neighbor: null, owner: true };
      if (s === '-x' && q.x0 <= -W + SNAP) Object.assign(e, { type: 'wall', coord: -W + .02 });
      else if (s === '-z' && q.z0 <= -D + SNAP) Object.assign(e, { type: 'wall', coord: -D + .02 });
      else if (s === '+x' && q.x1 >= W - SNAP) Object.assign(e, { type: 'rail', coord: W - .06 });
      else if (s === '+z' && q.z1 >= D - SNAP) Object.assign(e, { type: 'rail', coord: D - .06 });
      else rooms.forEach((o, j) => {
        if (j === i || e.type === 'shared') return; const p = raw[j];
        const gap = s === '+x' ? p.x0 - q.x1 : s === '-x' ? q.x0 - p.x1 : s === '+z' ? p.z0 - q.z1 : q.z0 - p.z1;
        const ov = ax === 'x' ? Math.min(q.z1, p.z1) - Math.max(q.z0, p.z0) : Math.min(q.x1, p.x1) - Math.max(q.x0, p.x0);
        if (gap >= -.01 && gap <= SHARE_GAP && ov >= .8 * len) Object.assign(e, { type: 'shared', coord: coord + (hi ? gap / 2 : -gap / 2), neighbor: o.id, owner: i < j });
      });
      sides[s] = e;
    }
    const rect = { x0: sides['-x'].coord, x1: sides['+x'].coord, z0: sides['-z'].coord, z1: sides['+z'].coord };
    const cx = (rect.x0 + rect.x1) / 2, cz = (rect.z0 + rect.z1) / 2;
    let back = SIDES.includes(r.back) ? r.back : sides['-z'].type === 'wall' ? '-z' : sides['-x'].type === 'wall' ? '-x' : (sides['+z'].type === 'rail' && sides['-z'].type === 'free') ? '+z' : '-z';
    let door = SIDES.includes(r.doorSide) && !['wall', 'rail'].includes(sides[r.doorSide].type) && r.doorSide !== back ? r.doorSide : null;
    if (!door) {
      const tc = [-cx, -cz], n = Math.hypot(...tc) || 1;
      const score = s => (NORMAL[s][0] * tc[0] + NORMAL[s][1] * tc[1]) / n;
      const cand = SIDES.filter(s => s !== back && sides[s].type === 'free');
      const cand2 = SIDES.filter(s => s !== back && sides[s].type === 'shared');
      const list = cand.length ? cand : cand2.length ? cand2 : SIDES.filter(s => s !== back && sides[s].type === 'rail');
      door = list.sort((a, b) => score(b) - score(a))[0] || '+z';
    }
    const ax = door[1], lo = ax === 'x' ? rect.z0 : rect.x0, hi2 = ax === 'x' ? rect.z1 : rect.x1;
    const t = Number.isFinite(r.doorPos) ? Math.min(.95, Math.max(.05, r.doorPos)) : .5;
    const dc = Math.min(hi2 - DOOR / 2 - .1, Math.max(lo + DOOR / 2 + .1, lo + (hi2 - lo) * t));
    const [nx, nz] = NORMAL[door], ec = sides[door].coord;
    const doorPt = ax === 'x' ? { x: ec, z: dc } : { x: dc, z: ec };
    const corridor = { x: Math.max(-W + .7, Math.min(W - .8, doorPt.x + nx * .75)), z: Math.max(-D + .7, Math.min(D - .75, doorPt.z + nz * .75)) };
    const theta = THETA[back], swap = Math.abs(Math.sin(theta)) > .5;
    const L = swap ? rect.z1 - rect.z0 : rect.x1 - rect.x0, Dp = swap ? rect.x1 - rect.x0 : rect.z1 - rect.z0;
    out.set(r.id, { room: r, index: i, sides, rect, cx, cz, back, door, doorCenter: dc, doorPt, corridor, theta, L, Dp });
  });
  return out;
}
// Local (u along back wall, v away from it) -> world.
export function toWorld(info, lx, lz) { const c = Math.cos(info.theta), s = Math.sin(info.theta); return { x: info.cx + lx * c + lz * s, z: info.cz - lx * s + lz * c }; }
export function deskGrid(L, Dp) { const cols = Math.max(1, Math.floor((L - .6) / 2.2)), rows = Dp >= 2.4 ? Math.floor((Dp - 2.4) / 2.1) + 1 : 0; return { cols, rows }; }

export function assignedIn(data, r) {
  let n = 0, maxIdx = -1;
  for (const v of Object.values(data.assignments || {})) if (typeof v === 'string' && v.startsWith(r.id + '-workstation-')) { n++; maxIdx = Math.max(maxIdx, +v.split('-').at(-1)); }
  return { n, maxIdx };
}

// Validate a (new or changed) room on a luxe floor. Returns null or a Chinese error message.
export function validateLuxeRoom(f, r, data, oldRoom = null) {
  const { W, D } = floorDims(f), m = metaOf(r.style);
  if (!String(r.name || '').trim()) return '请输入房间名称';
  if (![r.x, r.z, r.w, r.d].every(Number.isFinite)) return '位置和尺寸必须是数字';
  if (r.w < m.min[0] || r.d < m.min[1]) return `${m.label}至少 ${m.min[0]} × ${m.min[1]} 米`;
  if (r.x - r.w / 2 < -W - .01 || r.x + r.w / 2 > W + .01 || r.z - r.d / 2 < -D - .01 || r.z + r.d / 2 > D + .01) return `房间超出楼板（本层 X ±${W}，Z ±${D}）`;
  for (const o of f.rooms) if (o.id !== r.id && Math.abs(o.x - r.x) < (o.w + r.w) / 2 + .15 && Math.abs(o.z - r.z) < (o.d + r.d) / 2 + .15) return `与「${o.name}」重叠或贴得太近（至少留 0.15 米）`;
  const rooms = f.rooms.some(o => o.id === r.id) ? f.rooms.map(o => o.id === r.id ? r : o) : [...f.rooms, r];
  const lay = layoutFloor(f, rooms);
  for (const info of lay.values()) {
    const c = info.corridor, inside = rooms.find(o => o.id !== info.room.id && Math.abs(c.x - o.x) < o.w / 2 + .2 && Math.abs(c.z - o.z) < o.d / 2 + .2);
    if (inside && lay.get(inside.id) && info.sides[info.door].type !== 'shared') return `「${info.room.name}」的门口被「${inside.name}」挡住，请调整位置或门的方向`;
  }
  const info = lay.get(r.id), n = stationCount(r);
  if (m.stations === 'none' && r.dept !== null && r.dept !== undefined && r.memberIndex === undefined) return `${m.label}没有工位，请把部门设为“公共空间”`;
  if (m.stations === 'desks') { const g = deskGrid(info.L, info.Dp), cols = m.pitch ? Math.max(1, Math.floor((info.L - .5) / m.pitch)) : g.cols, rows = Math.min(g.rows, m.rowsMax ?? 99); if (cols * rows < n) return `当前尺寸最多放 ${cols * rows} 个工位，请加大房间或减少工位`; }
  if (m.stations === 'console' && n > 0 && info.Dp < 5.5) return '指挥中心有工位时进深至少 5.5 米';
  if (oldRoom && data) {
    const a = assignedIn(data, oldRoom);
    if (a.n) {
      if (r.dept !== oldRoom.dept) return `该房间有 ${a.n} 位成员入座，请先在“管理成员工位”里移走成员再改部门`;
      if (n < a.maxIdx + 1) return `该房间有成员坐在第 ${a.maxIdx + 1} 号工位，工位数/类型不能少于这个数`;
    }
  }
  return null;
}
export function findFreeSlot(f, proto, data) {
  const { W, D } = floorDims(f);
  for (let z = -D + proto.d / 2; z <= D - proto.d / 2 + .001; z += .5) for (let x = -W + proto.w / 2; x <= W - proto.w / 2 + .001; x += .5) {
    const r = { ...proto, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 };
    if (!validateLuxeRoom(f, r, data)) return { x: r.x, z: r.z };
  }
  return null;
}
