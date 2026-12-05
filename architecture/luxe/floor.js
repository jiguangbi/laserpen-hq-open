// Generic luxe floor renderer: shell + one preset per room, everything derived from building data.
// Used for 2F (精装版 mode) and for any floor with renderStyle === 'luxe'.
import * as T from 'three';
import {desks as screenCategories} from '../../intelligence/display-content.js';
import * as K from './kit.js';
import { layoutFloor, floorDims, toWorld, metaOf, partitionOf, stationCount, deskGrid, DOOR, deskWidth } from './layout.js';

const WH = 3.0;
export function buildLuxeFloor(group, f, { renderer, lightBudget = 16 }) {
  K.initEnvironment(renderer);
  const { W, D } = floorDims(f), stations = [], obstacles = [], rooms = new Map();
  obstacles.bounds = { x: W - .5, z: D - .45 };
  const lay = layoutFloor(f);
  const addLight = (parent, x, y, z, c, i, d) => { if (lightBudget-- <= 0) return; const l = new T.PointLight(c, i, d, 2); l.position.set(x, y, z); parent.add(l); };
  shell(group, W, D, { open: f.id === 'floor-1', openFrontRight: f.id === 'floor-2' });
  // walls/partitions first (needs all room infos), then room contents
  for (const info of lay.values()) partitions(group, info, lay, obstacles);
  for (const info of lay.values()) {
    const start = group.children.length;
    const r = info.room, g = new T.Group(); g.position.set(info.cx, 0, info.cz); g.rotation.y = info.theta; group.add(g);
    // corridor point is derived layout, kept on the render item — never written back into building data
    const corridor = { x: +info.corridor.x.toFixed(2), z: +info.corridor.z.toFixed(2) };
    rooms.set(r.id, { group: g, floorId: f.id, room: r, corridor, focusRect: info.rect });
    const dc = Math.cos(info.theta), ds = Math.sin(info.theta), ddx = info.doorPt.x - info.cx, ddz = info.doorPt.z - info.cz;
    const door = { u: ddx * dc - ddz * ds, v: ddx * ds + ddz * dc };
    const m = metaOf(r.style), mat = r.floorMat || m.floor, q = info.rect;
    if (r.style !== 'executive-lounge') K.floorPoly(group, [[q.x0, q.z0], [q.x1, q.z0], [q.x1, q.z1], [q.x0, q.z1]], .045, mat, .03);
    const ctx = {
      g, info, r, floorId: f.id, L: info.L, Dp: info.Dp, bv: -info.Dp / 2, mat, door,
      block(lx, lz, w, d) { const p = toWorld(info, lx, lz), sw = Math.abs(Math.sin(info.theta)) > .5; obstacles.push({ x: p.x, z: p.z, w: (sw ? d : w) + .4, d: (sw ? w : d) + .4 }); },
      chair(lx, lz, rot, opts) { const p = toWorld(info, lx, lz); ctx.block(lx, lz, .22, .22); return K.officeChair(group, p.x, p.z, rot + info.theta, opts); },
      plant(lx, lz, opts) { ctx.block(lx, lz, .3, .3); return K.plant(g, lx, lz, opts); },
      lamp(lx, lz, ...a) { ctx.block(lx, lz, .2, .2); return K.floorLamp(g, lx, lz, ...a); },
      station(k, lx, lz, facing, chair) { const p = toWorld(info, lx, lz); stations.push({ id: r.id + '-workstation-' + k, x: p.x, z: p.z, deskZ: p.z, dept: r.dept, roomId: r.id, chair, facing: facing + info.theta, rest: { ...corridor } }); },
      light: (lx, y, lz, c, i, d) => addLight(g, lx, y, lz, c, i, d),
      backWall: info.sides[info.back].type === 'wall',
    };
    (PRESETS[r.style] || PRESETS.office)(ctx);
    const key=r.id==='room-autolab'?'auto':({research:'intel',trading:'trade',engineering:'dev',infrastructure:'infra',automation:'auto'}[r.style]??'other');
    const title=key==='other'?r.name:undefined;
    let deskIndex=0;
    g.traverse(mesh=>{
      if(!mesh.userData.departmentDisplay || mesh.userData.commandDisplay)return;
      if(f.id==='floor-1' && screenCategories[key]){
        const category=mesh.userData.deskDisplay ? screenCategories[key][deskIndex++ % screenCategories[key].length] : '';
        K.setTerminal(mesh,key,r.id,r.name,category);
      } else K.setDataScreen(mesh,key,title);
    });
    // Room floors and movable chairs can be siblings of the furniture group.
    for (const child of group.children.slice(start)) child.userData.focusOwner = r.id;
  }
  for (const s of stations) { s.floorId = f.id; s.group = group; }
  group.userData.rebindShell?.();
  return { stations, obstacles, rooms };
}

function shell(group, W, D, { open = false, openFrontRight = false } = {}) {
  if (open) { openOfficeShell(group, W, D); return; }
  K.tbox(group, W * 2 + .3, .5, D * 2 + .3, 'slab', 0, -.25, 0);
  if (!openFrontRight) {
    K.box(group, W * 2 + .32, .03, .03, 'ledCool', 0, -.03, D + .16, false); K.box(group, .03, .03, D * 2 + .32, 'ledCool', W + .16, -.03, 0, false);
    K.box(group, W * 2 + .32, .02, .02, 'ledCyan', 0, -.47, D + .16, false); K.box(group, .02, .02, D * 2 + .32, 'ledCyan', W + .16, -.47, 0, false);
  }
  K.floorPoly(group, [[-W, -D], [W, -D], [W, D], [-W, D]], .02, 'floorMarble', .04);
  {
    K.tbox(group, W * 2 + .2, WH, .2, 'wallDark', 0, WH / 2, -D - .1); K.tbox(group, .2, WH, D * 2 + .2, 'wallDark', -W - .1, WH / 2, 0);
    K.box(group, W * 2, .05, .08, 'ledWarm', 0, WH - .12, -D + .04, false); K.box(group, .08, .05, D * 2, 'ledWarm', -W + .04, WH - .12, 0, false);
    K.box(group, W * 2, .06, .06, 'metalDark', 0, .03, -D + .03); K.box(group, .06, .06, D * 2, 'metalDark', -W + .03, .03, 0);
    for (let x = -W + 2.2; x < W - 1; x += 2.4) K.box(group, 1.9, 2.5, .03, 'wallPanel', x, 1.4, -D + .015);
    for (let z = -D + 2.2; z < D - 1; z += 2.4) K.box(group, .03, 2.5, 1.9, 'wallPanel', -W + .015, 1.4, z);
    for (let x = -W + 1; x < W; x += 2.4) K.box(group, .035, 2.5, .03, 'ledWarm', x, 1.4, -D + .04, false);
    for (let z = -D + 1; z < D; z += 2.4) K.box(group, .03, 2.5, .035, 'ledWarm', -W + .04, 1.4, z, false);
    K.column(group, -W - .05, -D - .05, WH + .1, .55); K.column(group, -W - .05, D - .2, WH + .1, .5); K.column(group, W - .2, -D - .05, WH + .1, .5);
    if (!openFrontRight) {
      K.glassWall(group, -W + .3, D - .06, W - .06, D - .06, { h: .9, frost: false, frame: false }); K.glassWall(group, W - .06, -D + .3, W - .06, D - .06, { h: .9, frost: false, frame: false });
    }
    return;
  }

}

// A permanent open section. Every edge uses the same unscaled slab envelope.
// No solid outer wall, parapet or camera-dependent wall is created on 1F.
function openOfficeShell(group, W, D) {
  const OX = W + .15, OZ = D + .15, col = .5;
  group.userData.openOfficeShell = true;
  const frame = new T.Group(); group.add(frame);
  const slab = K.box(frame, OX * 2, .12, OZ * 2, 'stoneWarm', 0, -.06, 0);
  slab.userData.floorEnvelope = true;
  slab.userData.noBatch = true;
  K.floorPoly(frame, [[-W, -D], [W, -D], [W, D], [-W, D]], .02, 'floorMarble', .04);
  const layers = [];
  // Clone only 1F shell materials; shared furniture and 2F materials stay untouched.
  const layer = (root, nx, nz, minimum) => root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const original = mesh.material, material = original.clone();
    mesh.material = material; mesh.userData.noBatch = true; mesh.userData.lowAngleShell = true;
    layers.push({ mesh, material, nx, nz, minimum, opacity: original.opacity,
      transparent: original.transparent, depthWrite: original.depthWrite, factor: 1 });
  });
  group.addEventListener('removed', () => { for (const item of layers) item.material.dispose(); });
  const cx = OX - col / 2, cz = OZ - col / 2;
  for (const x of [-cx, cx]) for (const z of [-cz, cz]) {
    // Shared end posts terminate the retained left and back beams.
    if (x > 0 && z > 0) continue;
    K.tbox(frame, col, WH + .1, col, 'stoneWarm', x, (WH + .1) / 2, z);
    K.box(frame, col, .04, col, 'metalLight', x, WH + .12, z);
  }
  // Back (-Z) and left (-X) trim only.
  layer(K.box(frame, OX * 2, .06, .12, 'metalLight', 0, WH + .02, -(OZ - .06)), 0, -1, .12);
  layer(K.box(frame, .12, .06, OZ * 2, 'metalLight', -(OX - .06), WH + .02, 0), -1, 0, .12);
  layer(K.box(frame, OX * 2 - .24, .025, .04, 'ledWarm', 0, WH - .025, -(OZ - .06), false), 0, -1, .08);
  layer(K.box(frame, .04, .025, OZ * 2 - .24, 'ledWarm', -(OX - .06), WH - .025, 0, false), -1, 0, .08);
  K.box(frame, OX * 2, .03, .06, 'metalLight', 0, .015, -(OZ - .03));
  K.box(frame, .06, .03, OZ * 2, 'metalLight', -(OX - .03), .015, 0);
  const state = { sides: [{ id: '-x', nx: -1, nz: 0, current: 1 },
    { id: '-z', nx: 0, nz: -1, current: 1 }], fittings: [], frame };
  group.userData.rebindShell = () => {
    state.fittings.length = 0;
    bindCutawayFurnishings(group, W, D, state);
  };
  const direction = new T.Vector3();
  group.userData.updateShell = camera => {
    camera.getWorldDirection(direction);
    const lowAngle = 1 - T.MathUtils.smoothstep(Math.abs(direction.y), Math.sin(Math.PI / 10), .5);
    for (const item of layers) {
      const near = T.MathUtils.smoothstep(-(direction.x * item.nx + direction.z * item.nz), .05, .4);
      const factor = 1 - lowAngle * near * (1 - item.minimum);
      item.mesh.visible = factor > .015;
      if (factor === item.factor || (factor !== 1 && Math.abs(factor - item.factor) < .0001)) continue;
      item.factor = factor;
      const transparent = item.transparent || factor < .9999;
      if (item.material.transparent !== transparent) {
        item.material.transparent = transparent; item.material.needsUpdate = true;
      }
      item.material.opacity = item.opacity * factor;
      item.material.depthWrite = factor < .9999 ? false : item.depthWrite;
    }
    for (const side of state.sides) {
      const facing = direction.x * side.nx + direction.z * side.nz;
      if (facing < -.16) side.current = 0;
      else if (facing > -.02) side.current = 1;
    }
    // Only existing wall-mounted equipment is view-dependent. No wall can reappear.
    for (const f of state.fittings) {
      if (f.meshes) for (const mesh of f.meshes) mesh.visible = f.sides.every(s => s.current === 1);
      if (f.instanced) for (const rec of f.map) {
        const on = rec.sides.every(s => s.current === 1);
        if (on === rec.on) continue;
        rec.on = on; f.instanced.setMatrixAt(rec.i, on ? rec.mat : _zeroMat);
        f.instanced.instanceMatrix.needsUpdate = true;
      }
    }
  };
}

const _fitBox = new T.Box3(), _instBox = new T.Box3(), _instMat = new T.Matrix4(), _zeroMat = new T.Matrix4().makeScale(0, 0, 0);
function isPlantMesh(mesh) {
  let n = 0, o = mesh;
  while (o) { if (o.userData && o.userData.plant) return true; o = o.parent; }
  if (mesh.geometry && mesh.geometry.type === 'PlaneGeometry') {
    const c = mesh.material && mesh.material.color, h = c ? c.getHSL({ h: 0, s: 0, l: 0 }).h : 0, s = c ? c.getHSL({ h: 0, s: 0, l: 0 }).s : 0;
    if (s > .25 && h > .15 && h < .5) return true;
  }
  return false;
}
function sideHits(min, max, W, D, shell, slop, maxDepth) {
  const sx = max.x - min.x, sz = max.z - min.z, hit = [];
  if (min.x < -W + slop && sx < maxDepth) { const s = shell.sides.find(s => s.id === '-x'); if (s) hit.push(s); }
  if (min.z < -D + slop && sz < maxDepth) { const s = shell.sides.find(s => s.id === '-z'); if (s) hit.push(s); }
  return hit;
}
function collectMeshes(obj, into) {
  obj.traverse(m => { if (m.isMesh && !m.isInstancedMesh) { m.userData.noBatch = true; into.push(m); } });
}
// Wall-hung / flush furnishings hide with the solid wall they sit on. Instanced copies
// (batchFloor) are zero-scaled per instance so a mixed batch does not stay as a dark slab.
// At t=1 everything is visible, so the default overview is unchanged.
function bindCutawayFurnishings(floorGroup, W, D, shell) {
  floorGroup.updateMatrixWorld(true);
  const shellObjs = new Set();
  shell.frame.traverse(o => shellObjs.add(o));
  const seen = new Set();
  // 1) whole wallHang groups (shelves, screens, cabinets) — every descendant mesh.
  floorGroup.traverse(obj => {
    if (!obj.userData || !obj.userData.wallHang || seen.has(obj)) return;
    let p = obj.parent;
    while (p) { if (p.userData && p.userData.wallHang) return; p = p.parent; }
    _fitBox.setFromObject(obj);
    if (_fitBox.isEmpty()) return;
    const hit = sideHits(_fitBox.min, _fitBox.max, W, D, shell, 1.2, 1.6);
    if (!hit.length) return;
    obj.traverse(o => seen.add(o));
    const meshes = [];
    collectMeshes(obj, meshes);
    if (meshes.length) shell.fittings.push({ meshes, sides: hit, pivot: null });
  });
  // 2) leftover individual flush meshes (untagged cabinets, thin panels).
  floorGroup.traverse(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || shellObjs.has(mesh) || seen.has(mesh)) return;
    if (isPlantMesh(mesh)) return;
    if (mesh.geometry && mesh.geometry.type === 'PlaneGeometry' && mesh.material && mesh.material.transparent) return;
    _fitBox.setFromObject(mesh);
    if (_fitBox.isEmpty()) return;
    const min = _fitBox.min, max = _fitBox.max, sy = max.y - min.y;
    if (max.y < 1.0 || sy < .35) return;
    const hit = sideHits(min, max, W, D, shell, .9, .85);
    if (!hit.length) return;
    mesh.userData.noBatch = true;
    seen.add(mesh);
    shell.fittings.push({ meshes: [mesh], sides: hit, pivot: null });
  });
  // 3) instanced batches that still include flush instances of a solid wall.
  floorGroup.traverse(mesh => {
    if (!mesh.isInstancedMesh || shellObjs.has(mesh)) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const map = [];
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, _instMat);
      _instBox.copy(mesh.geometry.boundingBox).applyMatrix4(_instMat).applyMatrix4(mesh.matrixWorld);
      if (_instBox.isEmpty() || _instBox.max.y < 1.0 || (_instBox.max.y - _instBox.min.y) < .35) continue;
      const hit = sideHits(_instBox.min, _instBox.max, W, D, shell, .9, .85);
      if (!hit.length) continue;
      const mat = new T.Matrix4();
      mesh.getMatrixAt(i, mat);
      map.push({ i, mat, sides: hit, on: true });
    }
    if (map.length) shell.fittings.push({ instanced: mesh, map, sides: [] });
  });
}

function partitions(group, info, lay, obstacles) {
  const r = info.room, q = info.rect, glass = partitionOf(r) === 'glass';
  for (const e of Object.values(info.sides)) {
    if (e.type === 'wall' || e.type === 'rail') continue;
    const nb = e.type === 'shared' ? lay.get(e.neighbor) : null, nbGlass = nb && partitionOf(nb.room) === 'glass';
    if (nb) { const mutual = nb.sides[opp(e.side)]?.neighbor === r.id; if (mutual && !e.owner) continue; if (!(glass || nbGlass)) continue; }
    else if (!glass) continue;
    const alongX = e.side[1] === 'z', a = alongX ? q.x0 : q.z0, b = alongX ? q.x1 : q.z1, gaps = [];
    if (info.door === e.side) gaps.push(info.doorCenter);
    if (nb && nb.door === opp(e.side) && nb.sides[nb.door].neighbor === r.id) gaps.push(nb.doorCenter);
    const gapRanges = gaps.map(c => [Math.max(0, c - DOOR / 2 - a), Math.min(b - a, c + DOOR / 2 - a)]);
    const gw = group.userData.openOfficeShell ? { gaps: gapRanges, backGlass: 'partitionGlassBack' } : { gaps: gapRanges };
    const first = group.children.length;
    if (alongX) K.glassWall(group, a, e.coord, b, e.coord, gw); else K.glassWall(group, e.coord, a, e.coord, b, gw);
    for (const child of group.children.slice(first)) {
      child.userData.focusOwner = r.id;
      if (nb) child.userData.focusNeighbor = nb.room.id;
    }
    let s = 0; for (const [g0, g1] of [...gapRanges.sort((u, v) => u[0] - v[0]), [b - a, b - a]]) { if (g0 - s > .05) { const mid = a + (s + g0) / 2, len = g0 - s; obstacles.push(alongX ? { x: mid, z: e.coord, w: len, d: .45 } : { x: e.coord, z: mid, w: .45, d: len }); } s = g1; }
  }
}
const opp = s => ({ '-x': '+x', '+x': '-x', '-z': '+z', '+z': '-z' })[s];

// ---------------------------------------------------------------- presets (local frame: u along back wall, v from back (-) to front (+))
const PRESETS = {
  executive(c) {
    const { g, L, Dp, bv } = c, du = L > 7 ? .5 : 0, fw = Math.max(1.6, Math.min(3.2, L - (L >= 6.5 ? 4.2 : 1.2)));
    K.tbox(g, fw, WH - .2, .1, 'walnut', du, (WH - .2) / 2, bv + .06);
    for (let i = 0; i <= 16; i++) K.box(g, .05, WH - .3, .04, 'walnut', du - fw / 2 + i * fw / 16, (WH - .2) / 2, bv + .13);
    for (const s of [-1, 1]) K.box(g, .03, WH - .3, .03, 'ledWarm', du + s * (fw / 2 + .05), (WH - .2) / 2, bv + .1, false);
    const art = K.group(g, du, bv + .19); K.rbox(art, Math.min(2, fw - .3), 1.25, .05, .01, 'black', 0, 1.95, 0);
    const pm = new T.Mesh(new T.PlaneGeometry(Math.min(2, fw - .3) - .08, 1.17), K.mat('painting')); pm.position.set(0, 1.95, .03); art.add(pm);
    const cw = Math.min(2.4, fw); K.credenza(g, du, bv + .45, 0, { w: cw }); c.block(du, bv + .45, cw, .5);
    const deskV = bv + Math.min(3.1, Math.max(1.9, Dp * .5)), sitV = deskV - 1.02;
    K.rugAt(g, du, deskV - .3, Math.min(3.4, L - .6), Math.min(4, Dp - .4), 'rugDark', .065);
    K.execDesk(g, du, deskV, Math.PI, { w: Math.min(2.5, L - 1.4), d: 1.05 }); c.block(du, deskV, Math.min(2.5, L - 1.4), 1.05);
    const ch = c.chair(du, sitV, 0, { exec: true, m: 'leatherBlack' });
    if (stationCount(c.r) > 0) c.station(0, du, sitV, 0, ch);
    if (Dp >= 4.6) { for (const s of [-.55, .55]) K.armchair(g, du + s, deskV + 1.25, Math.PI, { m: 'leatherBrown' }).scale.setScalar(.78); c.block(du, deskV + 1.25, 2, .8); }
    if (L >= 6.5) { K.bookshelf(g, L / 2 - 1.05, bv + .22, 0, { w: 1.7, h: 2.5 }); c.block(L / 2 - 1.05, bv + .22, 1.7, .4); c.plant(L / 2 - .45, Dp / 2 - .45, { size: .95, kind: 'tall', pot: 'potDark', seed: 3 }); }
    if (L >= 7.5 && Dp >= 4) {
      const uL = -L / 2 + 1.35; K.rugAt(g, uL, bv + 2.1, 2.2, 3.2, 'rugLight', .065);
      K.sofa(g, uL, bv + .6, 0, { w: 2.1, m: 'fabricGrey' }); c.block(uL, bv + .6, 2.1, .9);
      K.coffeeTable(g, uL, bv + 1.85, { r: .42 }); c.block(uL, bv + 1.85, .9, .9);
      K.armchair(g, uL - .3, bv + 3.15, Math.PI - .35, { m: 'fabricBeige' }); c.block(uL - .3, bv + 3.15, 1, 1);
      c.lamp(uL + 1.35, bv + .45);
    }
    c.plant(-L / 2 + .45, Dp / 2 - .45, { size: .9, kind: 'palm', pot: 'potConcrete', seed: 7 });
    c.light(du, 2.7, deskV - .3, 0xffd7a8, 7, 6.5); if (L >= 7.5) c.light(-L / 2 + 1.5, 2.6, bv + 2, 0xffd2a0, 4, 5);
  },
  office(c) {
    const { g, L, Dp, bv, r } = c, n = stationCount(r), grid = deskGrid(L, Dp), cap = grid.cols * grid.rows;
    const decor = r.style === 'assistant' ? 1 : 0, total = Math.min(cap, n === 0 ? Math.max(1, r.capacity || 2) : n + decor);
    const cols = Math.min(grid.cols, Math.max(1, total)), pitch = L / cols, dw = Math.min(1.8, pitch - .4);
    if (c.backWall) for (let i = 0, k = Math.max(1, Math.floor((L - .8) / 1.6)); i < k; i++) { const u = -L / 2 + (L / k) * (i + .5), w = K.group(g, u, bv + .03); w.userData.wallHang = true; K.box(w, 1.3, 2.1, .04, 'black', 0, 1.45, 0); K.box(w, 1.28, 2.08, .016, 'screenBack', 0, 1.45, -.03); const m = new T.Mesh(new T.PlaneGeometry(1.2, 2), K.mat('city')); m.position.set(0, 1.45, .025); w.add(m); }
    for (let k = 0; k < total; k++) {
      const col = k % cols, row = Math.floor(k / cols), u = -L / 2 + pitch * (col + .5), dv = bv + 1.55 + row * 2.1;
      K.workDesk(g, u, dv, Math.PI, { w: dw, monitors: k < n || n === 0 ? 2 : 1 }); c.block(u, dv, dw, .8);
      const ch = c.chair(u, dv - .95, k < n ? 0 : .3, { m: 'fabricNavy' });
      if (k < n) c.station(k, u, dv - .95, 0, ch);
    }
    const lastRowV = bv + 1.55 + (Math.ceil(total / cols) - 1) * 2.1;
    if (Dp - (lastRowV - bv) > 1.8 && L > 3.6) { K.box(g, .5, 1, 1.4, 'white', -L / 2 + .3, .5, Dp / 2 - .9); K.box(g, .52, .03, 1.42, 'oak', -L / 2 + .3, 1.01, Dp / 2 - .9); c.block(-L / 2 + .3, Dp / 2 - .9, .5, 1.4); K.flowers(g, -L / 2 + .3, 1.02, Dp / 2 - .5); }
    c.plant(-L / 2 + .35, bv + .35, { size: 1, kind: 'broad', pot: 'potConcrete', seed: 11 + (r.id.length % 5) });
    c.plant(L / 2 - .35, bv + .35, { size: .95, kind: 'tall', seed: 13 });
    c.light(0, 2.6, 0, 0xffe2bd, 5, Math.max(5, L));
  },
  assistant(c) { PRESETS.office(c); },
  command(c) {
    const { g, L, Dp, bv, r } = c, Rs = Math.max(5.5, L * .85), cz = bv + .3 + Rs, A = Math.asin(Math.min(.98, (L / 2 - .1) / Rs));
    const dr = Math.min(2.6, Dp / 2 - .6), dcz = bv + .3 + Math.min(3, Dp / 2);
    const disc = new T.Mesh(new T.CircleGeometry(dr, 72), K.mat('stoneWhite')); disc.rotation.x = -Math.PI / 2; disc.position.set(0, .05, dcz); disc.receiveShadow = true; g.add(disc);
    for (const [k0, k1, m] of [[1, 1.03, 'metalSteel'], [1.13, 1.145, 'ledCyan'], [.58, .595, 'metalSteel'], [1.38, 1.395, 'metalSteel']]) { if (dr * k1 > Math.min(L, Dp) / 2 + .2) continue; const ring = new T.Mesh(new T.RingGeometry(dr * k0, dr * k1, 128), K.mat(m)); ring.rotation.x = -Math.PI / 2; ring.position.set(0, .052, dcz); g.add(ring); }
    K.screenArc(g, 0, cz, Rs, -A, A, .75, 1.95, ['intel','trade','dev','auto','infra','other']);
    for (let i = 0; i <= 12; i++) { const a = -A + 2 * A * i / 12; c.block(Math.sin(a) * Rs, cz - Math.cos(a) * Rs, .5, .5); }
    if (Dp >= 4.6) {
      const Rc = Rs - 1.85, CA = Math.min(.6, 2.6 / Rc, Math.asin(Math.min(.95, (L / 2 - .6) / Rc))), seats = L >= 6 ? 5 : 3;
      K.consoleArc(g, 0, cz, Rc, -CA, CA, seats, { chairs: false });
      for (let i = 0; i <= 8; i++) { const a = -CA + 2 * CA * i / 8; c.block(Math.sin(a) * Rc, cz - Math.cos(a) * Rc, .5, .5); }
      const n = stationCount(r);
      for (let i = 0; i < seats; i++) { const a = -CA + 2 * CA * (i + .5) / seats, lx = Math.sin(a) * (Rc - .78), lz = cz - Math.cos(a) * (Rc - .78); const ch = c.chair(lx, lz, Math.PI - a, { m: 'leatherBlack' }); if (i < n) c.station(i, lx, lz, Math.PI - a, ch); }
    }
    if (Dp >= 6) { K.serverCabinet(g, L / 2 - .4, Dp / 2 - .9, -Math.PI / 2); K.serverCabinet(g, L / 2 - .4, Dp / 2 - 1.55, -Math.PI / 2); c.block(L / 2 - .4, Dp / 2 - 1.2, .7, 1.3); }
    c.plant(-L / 2 + .45, bv + .3, { size: 1.15, kind: 'tall', pot: 'potDark', seed: 17 });
    c.plant(-L / 2 + .45, Dp / 2 - .45, { size: .9, kind: 'palm', pot: 'potWhite', seed: 23 });
    c.light(0, 2.8, dcz - 1.2, 0xbfdcff, 6, 7); c.light(0, 2.6, dcz + 1.2, 0xffe6c8, 4, 6);
  },
  meeting(c) {
    const { g, L, Dp, bv } = c, w = Math.max(1.4, Math.min(3.6, L - 2.2)), per = Math.max(1, Math.floor(w / 1.05));
    if (Dp >= 3.6) K.wallScreen(g, 0, bv + .08, 0, Math.min(2.4, L - 1.6), Math.min(1.3, (Math.min(2.4, L - 1.6)) * .56), 'kpi');
    const tz = Dp >= 4 ? .25 : 0; K.meetingTable(g, 0, tz, 0, { w, d: 1.1, chairsPerSide: per }); c.block(0, tz, w + 1.3, 1.9);
    c.plant(-L / 2 + .4, Dp / 2 - .4, { size: .85, kind: 'broad', pot: 'potWhite', seed: 29 }); c.plant(L / 2 - .4, Dp / 2 - .4, { size: .8, kind: 'palm', pot: 'potWhite', seed: 41 });
    c.light(0, 2.6, tz, 0xffe0b8, 5, 6);
  },
  lounge(c) {
    const { g, L, Dp, bv } = c, sw = Math.max(1.4, Math.min(2.3, L - 1.6));
    K.rugAt(g, 0, .1, Math.max(1.5, L - .8), Math.max(1.5, Dp - 1), 'rugLight', .07);
    K.sofa(g, 0, bv + .65, 0, { w: sw, m: 'fabricBeige', cushion: 'cushionAmber', seats: sw > 2 ? 3 : 2 }); c.block(0, bv + .65, sw, .9);
    K.coffeeTable(g, 0, Math.min(.25, bv + 2.1), { round: false, w: Math.min(1.2, L - 2), d: .65 }); c.block(0, Math.min(.25, bv + 2.1), 1.2, .65);
    if (L >= 4.2) { K.armchair(g, L / 2 - .75, .3, -Math.PI / 2, { m: 'fabricGrey' }); K.armchair(g, -L / 2 + .75, .3, Math.PI / 2, { m: 'fabricGrey' }); c.block(L / 2 - .75, .3, 1, 1); c.block(-L / 2 + .75, .3, 1, 1); }
    c.plant(L / 2 - .45, Dp / 2 - .45, { size: 1.1, kind: 'broad', pot: 'potConcrete', seed: 31 }); c.plant(-L / 2 + .45, Dp / 2 - .45, { size: .85, kind: 'palm', pot: 'potWhite', seed: 37 });
    c.lamp(L / 2 - .5, bv + .4, false);
    c.light(0, 2.6, 0, 0xffd4a3, 4, 5.5);
  },
  'executive-lounge'(c) {
    const { g, L, Dp, bv, mat } = c, mL = -L / 2 + .6, split = -L / 2 + Math.min(4.7, L * .57), fz = Dp / 2;
    K.floorPoly(g, [[split, bv], [L / 2, bv], [L / 2, fz], [split, fz]], .045, mat, .03);
    // meeting glass box (u in local coords; glassWall is placed in local group)
    const o = mL, gl = (ax, az, bx, bz, gaps) => K.glassWall(g, ax, az, bx, bz, { gaps });
    gl(o, bv, L / 2, bv, [[split - o - 1.2, split - o - .08], [split - o + .08, split - o + 1.2]]);
    c.block((o + split - 1.2) / 2, bv, split - 1.2 - o, .05); c.block((split + 1.2 + L / 2) / 2, bv, L / 2 - split - 1.2, .05);
    gl(o, bv, o, fz, [[0, 1.0]]); c.block(o, (bv + 1 + fz) / 2, .05, fz - bv - 1);
    gl(split, bv, split, fz, [[fz - bv - 1.3, fz - bv]]); c.block(split, (bv + fz - 1.3) / 2, .05, fz - bv - 1.3);
    const mx = (o + split) / 2, mz = (bv + fz) / 2, tw = Math.min(3.2, split - o - 1.6);
    K.meetingTable(g, mx, mz, 0, { w: tw, d: 1.1, chairsPerSide: Math.max(1, Math.floor(tw / 1.05)) }); c.block(mx, mz, tw + 1.2, 2.2);
    c.plant(o + .4, fz - .45, { size: .9, kind: 'broad', pot: 'potWhite', seed: 29 });
    const lx = (split + L / 2) / 2, lz = (bv + fz) / 2;
    K.rugAt(g, lx, lz + .1, L / 2 - split - .8, Dp - 1, 'rugLight', .07);
    K.sofa(g, lx, bv + .65, 0, { w: 2.3, m: 'fabricBeige', cushion: 'cushionAmber' }); c.block(lx, bv + .65, 2.3, .9);
    K.coffeeTable(g, lx, lz + .25, { round: false, w: 1.2, d: .65 }); c.block(lx, lz + .25, 1.2, .65);
    K.armchair(g, L / 2 - .75, lz + .3, -Math.PI / 2, { m: 'fabricGrey' }); K.armchair(g, split + .75, lz + .3, Math.PI / 2, { m: 'fabricGrey' });
    c.block(L / 2 - .75, lz + .3, 1, 1); c.block(split + .75, lz + .3, 1, 1);
    c.plant(L / 2 - .45, fz - .45, { size: 1.1, kind: 'broad', pot: 'potConcrete', seed: 31 }); c.plant(split + .45, fz - .45, { size: .85, kind: 'palm', pot: 'potWhite', seed: 37 });
    c.lamp(L / 2 - .5, bv + .4, false);
    c.light(mx, 2.6, mz, 0xffe0b8, 5, 6); c.light(lx, 2.6, lz, 0xffd4a3, 4, 5.5);
  },
  // ---- v6: 1F department rooms, same luxe kit ------------------------------------------------
  research(c) {
    const { g, L, Dp, bv, r } = c, n = stationCount(r), sw = Math.min(1.5, (L - 2.6) / 2);
    if (c.floorId === 'floor-1' && r.id === 'room-intel' && c.backWall && sw > .8) {
      const shelfX = -L / 2 + .25 + sw / 2;
      K.bookshelf(g, shelfX, bv + .2, 0, { w: sw, h: 2.4 });
      c.block(shelfX, bv + .2, sw, .4);
      // Reserve clearance for the bezel at both ends of the unoccupied wall.
      const left = shelfX + sw / 2 + .22, right = L / 2 - .29;
      const width = Math.min(3.4, right - left);
      K.wallScreen(g, (left + right) / 2, bv + .05, 0, width, width * (1.235 / 3.4), 'news', 1.7);
    } else if (c.backWall && sw > .8) {
      for (const s of [-1, 1]) { const u = s * (L / 2 - .25 - sw / 2); K.bookshelf(g, u, bv + .2, 0, { w: sw, h: 2.4 }); c.block(u, bv + .2, sw, .4); }
      K.wallScreen(g, 0, bv + .05, 0, Math.max(1, Math.min(2, L - 2 * sw - .9)), .95, 'news', 1.65);
    } else { const aw = Math.min(2.4, L - 1.4); K.archiveCabinet(g, 0, bv + .3, 0, aw); c.block(0, bv + .3, aw, .45); K.wallScreen(g, 0, bv + .05, 0, Math.min(2, L - 1.6), .9, 'news', 1.85); }
    const total = Math.max(n, Math.min(3, Math.floor((L - .5) / 2.1)));
    desks(c, { total, v0: bv + 1.95, pitchMax: 2.6, w: deskWidth(r), make: (u, v, rot, w) => K.workDesk(g, u, v, rot, { w, monitors: 2, kind: ['news', 'map'] }) });
    if (Dp >= 4.4 && L >= 4) { const [u, v] = farCorner(c, 1.05, .95); K.rugAt(g, u, v, 1.9, 1.5, 'rugLight', .065); K.armchair(g, u - .4, v, Math.PI, { m: 'leatherBrown' }).scale.setScalar(.85); K.coffeeTable(g, u + .45, v, { r: .3 }); c.block(u, v, 1.7, .9); c.lamp(u + (u > 0 ? .75 : -.75), v + .35, false); }
    c.plant(-L / 2 + .35, Dp / 2 - .35, { size: .9, kind: 'tall', pot: 'potWhite', seed: 5 });
    c.light(0, 2.6, 0, 0xffe2bd, 5, Math.max(5, L));
  },
  trading(c) {
    const { g, L, Dp, bv, r } = c, n = stationCount(r), mw = Math.min(L - 1.2, 6.8), main = Math.min(2.7, mw * .42), sw = Math.min(1.9, (mw - main - .3) / 2);
    K.tbox(g, mw + .3, 2.0, .06, 'wallDark', 0, 1.55, bv + .05).userData.wallHang = true;
    K.wallScreen(g, 0, bv + .1, 0, main, main * .52, 'candles', 1.65);
    if (sw > .7) { K.wallScreen(g, -(main / 2 + .15 + sw / 2), bv + .1, 0, sw, sw * .56, 'line2', 1.7); K.wallScreen(g, main / 2 + .15 + sw / 2, bv + .1, 0, sw, sw * .56, 'bars', 1.7); }
    K.box(g, mw, .025, .03, 'ledCyan', 0, 2.52, bv + .1, false); K.box(g, mw, .025, .03, 'ledWarm', 0, .58, bv + .1, false);
    const total = Math.max(n, Math.min(3, Math.floor((L - .5) / 2.65)));
    desks(c, { total, v0: bv + 1.75, back: true, w: deskWidth(r), d: .9, pitchMin: 2.65, chairM: 'leatherBlack', make: (u, v, rot, w, k) => K.tradingDesk(g, u, v, rot, { w, screens: k < n ? 4 : 3 }) });
    if (Dp >= 4.8) { const [u, v] = farCorner(c, 1.1, .45); K.credenza(g, u, v, Math.PI, { w: 1.6 }); c.block(u, v, 1.6, .5); K.flowers(g, u, .82, v); }
    c.plant(-L / 2 + .35, bv + .35, { size: 1, kind: 'broad', pot: 'potDark', seed: 17 }); c.plant(L / 2 - .35, bv + .35, { size: .95, kind: 'tall', pot: 'potDark', seed: 19 });
    c.light(0, 2.6, bv + 1.4, 0x9fd8ff, 4, 6); c.light(0, 2.6, Dp / 4, 0xffe2bd, 4, 6);
  },
  engineering(c) {
    const { g, L, Dp, bv, r } = c, n = stationCount(r);
    const ww = Math.max(1, Math.min(2.1, L / 2 - .7)); K.whiteboard(g, -L / 4, bv + .04, 0, ww);
    K.wallScreen(g, L / 4, bv + .05, 0, Math.max(1, Math.min(1.9, L / 2 - .8)), .95, 'code', 1.6);
    const total = Math.max(n, Math.min(3, Math.floor((L - .5) / 2.1)));
    desks(c, { total, v0: bv + 1.95, pitchMax: 2.7, w: deskWidth(r), d: .85, make: (u, v, rot, w) => K.workDesk(g, u, v, rot, { w, d: .85, monitors: 3, kind: ['code', 'line', 'code'] }) });
    if (Dp >= 4.6) { const [u, v] = farCorner(c, 1.05, .5); K.workbench(g, u, v, Math.PI, 1.6); c.block(u, v, 1.6, .75); }
    c.plant(-L / 2 + .35, bv + .35, { size: .95, kind: 'palm', pot: 'potConcrete', seed: 23 }); c.plant(L / 2 - .35, Dp / 2 - .35, { size: .9, kind: 'broad', pot: 'potWhite', seed: 27 });
    c.light(0, 2.6, 0, 0xffe2bd, 5, Math.max(5, L));
  },
  content(c) {
    const { g, L, Dp, bv, r } = c, n = stationCount(r), bw = Math.max(1.6, Math.min(2.6, L - 1.8));
    K.studioSet(g, 0, bv + .12, 0, bw); c.block(0, bv + .75, bw, 1.4);
    c.light(0, 2.4, bv + 1.2, 0xfff0dc, 4, 4);
    const total = Math.max(n, 2), v0 = bv + Math.min(3.25, Math.max(2.4, Dp * .45));
    desks(c, { total, v0, pitchMax: 2.3, w: deskWidth(r), make: (u, v, rot, w) => K.workDesk(g, u, v, rot, { w, monitors: 2, kind: ['video', 'brand'] }) });
    if (Dp - (v0 - bv) > 2.4) {
      const sv = Dp / 2 - .6, su = farCorner(c, 1.3, .6)[0]; K.rugAt(g, su, sv - .6, 2.6, 1.9, 'rugDark', .065);
      K.sofa(g, su, sv, Math.PI, { w: 2, m: 'fabricGrey', cushion: 'cushionAmber', seats: 2 }); c.block(su, sv, 2, .9);
      K.coffeeTable(g, su, sv - 1, { round: false, w: 1, d: .55 }); c.block(su, sv - 1, 1, .55);
    }
    c.plant(L / 2 - .35, bv + .35, { size: .95, kind: 'tall', pot: 'potDark', seed: 43 }); c.plant(-L / 2 + .35, bv + .35, { size: .9, kind: 'broad', pot: 'potDark', seed: 47 });
    c.light(0, 2.6, Dp / 4, 0xffd9b0, 4, 6);
  },
  infrastructure(c) {
    const { g, L, Dp, bv, r } = c, n = stationCount(r), cab = Math.max(2, Math.min(6, Math.floor((L - 1.4) / .64))), rw = cab * .64;
    const two = Dp >= 4.2;
    K.serverRow(g, 0, bv + .55, 0, cab); c.block(0, bv + .55, rw, .7);
    if (two) { K.serverRow(g, 0, bv + 2.0, Math.PI, cab); c.block(0, bv + 2.0, rw, .7); K.box(g, rw, .02, .5, 'ledCyan', 0, .012, bv + 1.28, false); }
    K.box(g, rw + .2, .06, .3, 'metalDark', 0, 2.45, bv + .55); if (two) K.box(g, rw + .2, .06, .3, 'metalDark', 0, 2.45, bv + 2.0);
    const dv = bv + (two ? 3.0 : 1.95), dw = Math.min(deskWidth(r), Math.max(1.2, L / 2 - .3)), du = c.door.u > 0 ? -(L / 2 - dw / 2 - .3) : L / 2 - dw / 2 - .3;
    for (let k = 0; k < Math.max(1, n); k++) {
      const u = du + (du > 0 ? -1 : 1) * k * (dw + .5);
      K.tradingDesk(g, u, dv, 0, { w: dw, screens: 3, kinds: ['ops', 'kpi', 'line'] }); c.block(u, dv, dw, .85);
      const ch = c.chair(u, dv + .95, Math.PI, { m: 'leatherBlack' }); if (k < n) c.station(k, u, dv + .95, Math.PI, ch);
    }
    K.cyl(g, .09, .09, .6, '#c23b32', -du > 0 ? L / 2 - .3 : -L / 2 + .3, .3, Dp / 2 - .3); c.block(-du > 0 ? L / 2 - .3 : -L / 2 + .3, Dp / 2 - .3, .2, .2);
    c.light(0, 2.5, bv + 1.3, 0x7fc8ff, 5, 5); c.light(du, 2.5, dv + .4, 0xffe2bd, 3, 4);
  },
  cafe(c) {
    const { g, L, Dp, bv } = c, pw = Math.max(1.8, Math.min(3.2, L - 1.2));
    K.pantryCounter(g, 0, bv + .35, 0, pw); c.block(0, bv + .35, pw, .65);
    if (Dp >= 3.4) { const bw = Math.min(1.6, L - 2), bvv = bv + 1.7; K.barTable(g, 0, bvv, 0, bw); for (let i = 0; i < 3; i++) K.barStool(g, (i - 1) * bw / 3, bvv + .5); c.block(0, bvv + .15, bw, 1); }
    if (Dp >= 4) {
      const rw = Math.min(2.2, L * .45), [ru, rv] = farCorner(c, rw / 2 + .3, .55); K.receptionDesk(g, ru, rv, 0, rw); c.block(ru, rv, rw, .75);
      K.officeChair(g, ru, rv - .7, Math.PI, { m: 'leatherBrown' }); c.block(ru, rv - .7, .3, .3);
      const au = -ru; K.armchair(g, au, Dp / 2 - .7, Math.PI, { m: 'fabricBeige' }).scale.setScalar(.85); K.coffeeTable(g, au + (au > 0 ? -.75 : .75), Dp / 2 - .7, { r: .28 }); c.block(au, Dp / 2 - .7, 1.7, .9);
    }
    c.plant(-L / 2 + .35, bv + .35, { size: 1.05, kind: 'broad', pot: 'potConcrete', seed: 53 }); c.plant(L / 2 - .35, bv + .35, { size: 1, kind: 'palm', pot: 'potWhite', seed: 59 });
    c.light(0, 2.6, bv + 1, 0xffd4a3, 5, 5.5);
  },
  // ---- v8: compact automation lab (two trading agents), miners (server racks), script engineer, archive ----------
  automation(c) {
    const { g, L, Dp, bv, r } = c, n = stationCount(r), dw = deskWidth(r);
    const kinds = [['candles', 'line2'], ['bars', 'candles'], ['line', 'kpi']];
    desks(c, { total: Math.max(n, 2), v0: bv + 1.85, w: dw, d: .7, pitchMin: 1.9, pitchMax: 2.1, chairM: 'leatherBlack', make: (u, v, rot, w, k) => K.workDesk(g, u, v, rot, { w, d: .7, monitors: 2, kind: kinds[k % 3] }) });
    const cu = c.door.u > 0 ? -L / 2 + .45 : L / 2 - .45; K.serverCabinet(g, cu, bv + .45, 0).scale.set(1, .5, 1); c.block(cu, bv + .45, .6, .7);
    K.rbox(g, .64, .04, .74, .01, 'walnut', cu, 1.02, bv + .45); K.flowers?.(g, cu, 1.04, bv + .45);
    c.plant(-cu, bv + .35, { size: .8, kind: 'tall', pot: 'potDark', seed: 61 });
    if (Dp >= 4) { const [u, v] = farCorner(c, .5, .4); c.lamp(u, v, false); }
    c.light(0, 2.5, bv + 1.6, 0x9fd8ff, 3.5, 4.5);
  },
  miners(c) {
    const { g, L, Dp, bv, r } = c, n = stationCount(r), cab = Math.max(1, Math.min(3, Math.floor((L - 1.6) / .64)));
    const ru = c.door.u > 0 ? -(L / 2 - .3 - cab * .32) : L / 2 - .3 - cab * .32;
    K.serverRow(g, ru, bv + .5, 0, cab); c.block(ru, bv + .5, cab * .64, .7);
    const lamp = new T.Mesh(new T.CylinderGeometry(.07, .07, .05, 20), new T.MeshStandardMaterial({ color: '#3a2c18', emissive: '#e0a040', emissiveIntensity: .9, roughness: .4 })); lamp.position.set(ru, 2.16, bv + .5); g.add(lamp);
    const pu = -ru; K.tbox(g, 1.1, 1.9, .06, 'wallDark', pu, .95, bv + .25).userData.wallHang = true; K.wallScreen(g, pu, bv + .29, 0, .95, .55, 'vps', 1.35); K.wallScreen(g, pu, bv + .21, Math.PI, .95, .55, 'vps', 1.35); c.block(pu, bv + .25, 1.1, .1);
    desks(c, { total: Math.max(n, 1), v0: bv + 2.55, w: deskWidth(r), d: .65, pitchMin: 2, chairM: 'fabricGrey', make: (u, v, rot, w) => K.workDesk(g, u, v, rot, { w, d: .65, monitors: 1, kind: 'ops' }) });
    c.light(0, 2.4, bv + 1, 0x7fc8ff, 3, 4);
  },
  script(c) {
    const { g, L, Dp, bv, r } = c, n = stationCount(r);
    if (c.backWall) { const sw = Math.max(1, Math.min(1.8, L * .45)); K.wallScreen(g, -L / 4 + .05, bv + .05, 0, sw, sw * .56, 'code', 1.6); K.whiteboard(g, L / 4, bv + .04, 0, Math.max(.9, Math.min(1.4, L / 2 - .5))); }
    desks(c, { total: Math.max(n, 1), v0: bv + 1.95, w: deskWidth(r), pitchMin: 2.2, chairM: 'leatherBlack', make: (u, v, rot, w) => K.workDesk(g, u, v, rot, { w, monitors: 2, kind: ['code', 'code'] }) });
    if (Dp >= 4.6) { const [u, v] = farCorner(c, .95, .35); K.archiveCabinet(g, u, v, Math.PI, 1.3); c.block(u, v, 1.3, .45); }
    c.plant(L / 2 - .35, bv + .35, { size: .85, kind: 'palm', pot: 'potWhite', seed: 67 });
    c.light(0, 2.6, 0, 0xffe2bd, 4, Math.max(4.5, L));
  },
  archive(c) {
    const { g, L, Dp, bv } = c, n = Math.max(1, Math.floor((L - .5) / 1.6)), sw = Math.min(1.5, (L - .5) / n - .05);
    for (let i = 0; i < n; i++) { const u = (i - (n - 1) / 2) * (sw + .05); K.bookshelf(g, u, bv + .2, 0, { w: sw, h: 2.5 }); } c.block(0, bv + .2, n * (sw + .05), .4);
    const cw = Math.max(1.2, L - 2.4);
    for (const [k, v] of [[0, bv + 1.75], [1, bv + 2.85]]) if (v + .5 < Dp / 2 - .9) { K.archiveCabinet(g, 0, v, k ? Math.PI : 0, cw); c.block(0, v, cw, .45); }
    const [u, v] = farCorner(c, .75, .55); K.coffeeTable(g, u, v, { r: .35 }); c.block(u, v, .8, .8);
    K.armchair(g, u + (u > 0 ? -.75 : .75), v, u > 0 ? Math.PI / 2 : -Math.PI / 2, { m: 'leatherBrown' }).scale.setScalar(.8); c.block(u + (u > 0 ? -.75 : .75), v, .8, .8);
    const ku = c.door.u + (c.door.u > 0 ? -1.1 : 1.1), kv = Dp / 2 - .45; K.tbox(g, .6, 1.4, .06, 'metalDark', ku, .7, kv); K.wallScreen(g, ku, kv - .04, Math.PI, .5, .7, 'archive', 1.05); K.wallScreen(g, ku, kv + .04, 0, .5, .7, 'archive', 1.05); c.block(ku, kv, .6, .1);
    c.light(0, 2.6, 0, 0xffd9b0, 4, Math.max(5, L));
  },
};

// Desk rows: office style (sitter between back wall and desk, facing front) or back:true (sitter faces the back wall/screens).
function desks(c, { total, v0, back = false, w = 1.8, d = .8, make, chairM = 'fabricNavy', pitchMin = 2.1, pitchMax = 99 }) {
  const { L, r } = c, n = stationCount(r), cols = Math.max(1, Math.min(total, Math.floor((L - .5) / pitchMin))), pitch = Math.min(pitchMax, L / cols), dw = Math.max(1, Math.min(w, pitch - .45));
  for (let k = 0; k < total; k++) {
    const col = k % cols, row = Math.floor(k / cols), u = (col - (cols - 1) / 2) * pitch, dv = v0 + row * 2.2;
    make(u, dv, back ? 0 : Math.PI, dw, k); c.block(u, dv, dw, d);
    const sv = back ? dv + .95 : dv - .95, f = back ? Math.PI : 0;
    const ch = c.chair(u, sv, f + (k < n ? 0 : .3), { m: chairM });
    if (k < n) c.station(k, u, sv, f, ch);
  }
}
// Front corner farthest from the door (keeps the entrance clear).
function farCorner(c, du, dv) {
  const { L, Dp, door } = c, cs = [[-L / 2 + du, Dp / 2 - dv], [L / 2 - du, Dp / 2 - dv]];
  return cs.sort((a, b) => Math.hypot(b[0] - door.u, b[1] - door.v) - Math.hypot(a[0] - door.u, a[1] - door.v))[0];
}
