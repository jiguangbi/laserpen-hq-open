// Code-authored, skinned (rigged) stylized business characters.
// One SkinnedMesh + one shared vertex-colour material per person, an 18-bone skeleton,
// and AnimationClips (idle / walk / sit / typing) played through an AnimationMixer with crossfades.
// Everything is generated at runtime: no external asset, no network, no licence obligations.
import * as T from 'three';
import { mergeGeometries } from '../../vendor/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from '../../vendor/jsm/geometries/RoundedBoxGeometry.js';

// ---------- skeleton (bind pose, metres, facing +Z, origin on the floor) ----------
const BONES = [
  ['hips', -1, [0, 0.92, 0]],
  ['spine', 0, [0, 0.08, 0]],
  ['chest', 1, [0, 0.2, 0]],
  ['neck', 2, [0, 0.2, 0]],
  ['head', 3, [0, 0.08, 0]],
  ['eyes', 4, [0, 0.1643, 0]],
  ['upperArmL', 2, [0.205, 0.17, 0]],
  ['foreArmL', 6, [0, -0.27, 0]],
  ['handL', 7, [0, -0.24, 0]],
  ['upperArmR', 2, [-0.205, 0.17, 0]],
  ['foreArmR', 9, [0, -0.27, 0]],
  ['handR', 10, [0, -0.24, 0]],
  ['thighL', 0, [0.092, -0.06, 0]],
  ['shinL', 12, [0, -0.4, 0]],
  ['footL', 13, [0, -0.38, 0]],
  ['thighR', 0, [-0.092, -0.06, 0]],
  ['shinR', 15, [0, -0.4, 0]],
  ['footR', 16, [0, -0.38, 0]],
];
const BI = Object.fromEntries(BONES.map((b, i) => [b[0], i]));
const BIND0 = (() => { const w = []; BONES.forEach(([, p, o], i) => { w[i] = p < 0 ? o.slice() : o.map((v, k) => v + w[p][k]); }); return w; })();
const BIND = BIND0;

// ---------- looks driven by member data ----------
const SKIN = ['#f1cfb4', '#e7bd9a', '#d9a57f', '#c48a63', '#a86f4c', '#f5d8c2'];
const HAIR = ['#1f1b1d', '#2d2420', '#3b2a20', '#5a3d2b', '#6e5038', '#2b2b31', '#7a5a3a', '#161414'];
// clothing by department: [top, bottom, accent]
const DEPT = [
  ['#2b3446', '#262c38', '#f2f2ee'], // 总经办 – charcoal / navy business
  ['#7fa3c9', '#3b4658', '#e9eef4'], // 情报部 – light-blue shirts
  ['#e8e6e0', '#2f3540', '#2e4a63'], // 行情室 – white shirt + dark vest
  ['#3e7f86', '#3a4048', '#d8e4e2'], // 研发部 – teal sweater
  ['#a87c96', '#3f3a46', '#efe4ea'], // 内容部 – mauve knit
  ['#c98a3e', '#4a4a42', '#2c3134'], // 矿场   – work jacket
  ['#4f6fa8', '#2a3140', '#e6edf7'], // 自动化研发部 – cobalt hoodie
  ['#6b7a5a', '#3a3c34', '#e2e4d8'], // 矿工部 – olive utility
  ['#5a5f6e', '#2b2f38', '#cfe3f0'], // 脚本工程 – slate
];
function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

export function lookFor(m, index = 0) {
  const h = hash(`${m.id}|${m.name}|${m.role}`);
  const pick = (arr, salt) => arr[(h >>> salt) % arr.length];
  const dept = DEPT[(m.dept ?? 0) % DEPT.length];
  const ceo = m.role === 'CEO' || (m.dept === 0 && index === 0 && /ceo|总裁|总经理/i.test(m.role || 'CEO'));
  const styles = ['short', 'side', 'long', 'bun', 'crop', 'bob', 'quiff'];
  const style = ceo ? 'side' : pick(styles, 3);
  const top = ceo ? '#1d2433' : dept[0];
  return {
    ceo,
    skin: ceo ? '#e9c09d' : pick(SKIN, 7),
    hair: ceo ? '#23201f' : pick(HAIR, 11),
    style,
    top,
    bottom: ceo ? '#1b2130' : dept[1],
    accent: dept[2],
    shirt: ceo ? '#f3f3f0' : dept[2],
    tie: ceo ? '#8a2f35' : (m.dept === 2 ? '#2c4f72' : null),
    jacket: ceo || m.dept === 0 || m.dept === 5,
    vest: m.dept === 2 && !ceo,
    glasses: !ceo && ((h >>> 17) % 3 === 0 || m.dept === 1 && (h & 1)),
    badge: !ceo && m.dept !== 0,
    rolled: m.dept === 3 || m.dept === 5,
    build: ceo ? 1.04 : 0.95 + ((h >>> 21) % 10) / 100, // shoulder width variation
    height: ceo ? 1.02 : 0.96 + ((h >>> 25) % 7) / 100,
    shoe: ceo ? '#191514' : pick(['#1d1a18', '#3a2a20', '#2a2e35', '#e5e2dc'], 5),
  };
}

// ---------- geometry helpers ----------
const _c = new T.Color();
const HEAD_SCALE = 1.13, HEADS = new T.Matrix4().makeTranslation(0, 1.5, 0).multiply(new T.Matrix4().makeScale(HEAD_SCALE, HEAD_SCALE, HEAD_SCALE)).multiply(new T.Matrix4().makeTranslation(0, -1.5, 0));
function part(list, geo, bone, color, matrix) {
  let g = geo.index ? geo : geo; if (matrix) g.applyMatrix4(matrix);
  if (!g.attributes.uv) g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  const n = g.attributes.position.count; _c.set(color);
  const col = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const bi = typeof bone === 'number' ? bone : BI[bone];
  if (bi === BI.head || bi === BI.eyes) g.applyMatrix4(HEADS);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; si[i * 4] = bi; sw[i * 4] = 1; }
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new T.BufferAttribute(sw, 4));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
  if (!g.index) { const idx = []; for (let i = 0; i < n; i++) idx.push(i); g.setIndex(idx); }
  list.push(g); return g;
}
const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz));
// capsule between two points (vertical limbs only need y separation, but keep it generic)
function limb(list, bone, a, b, r, color, seg = 10) {
  const A = new T.Vector3(...a), B = new T.Vector3(...b), len = A.distanceTo(B);
  const g = new T.CapsuleGeometry(r, Math.max(0.001, len), 4, seg);
  const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  g.applyQuaternion(q); const mid = A.add(B).multiplyScalar(0.5); g.translate(mid.x, mid.y, mid.z);
  return part(list, g, bone, color);
}
function lathe(points, seg = 18) { return new T.LatheGeometry(points.map(([r, y]) => new T.Vector2(r, y)), seg); }

function buildGeometry(L) {
  const P = [], w = L.build, J = BIND;
  const ax = 0.205 * w; // arm x
  // --- legs & shoes
  for (const [s, th, sh, ft] of [[1, 'thighL', 'shinL', 'footL'], [-1, 'thighR', 'shinR', 'footR']]) {
    const x = 0.092 * s;
    limb(P, th, [x, J[BI[th]][1], 0], [x, J[BI[sh]][1] + 0.02, 0], 0.074, L.bottom);
    limb(P, sh, [x, J[BI[sh]][1], 0], [x, 0.13, 0], 0.058, L.bottom);
    part(P, new RoundedBoxGeometry(0.108, 0.085, 0.27, 2, 0.035), ft, L.shoe, M(x, 0.045, 0.045));
    part(P, new RoundedBoxGeometry(0.112, 0.022, 0.275, 1, 0.01), ft, '#151313', M(x, 0.011, 0.045));
  }
  // --- pelvis / trousers top + belt
  part(P, lathe([[0.001, 0.8], [0.13, 0.8], [0.155, 0.86], [0.16, 0.95], [0.152, 1.0], [0.001, 1.0]]), 'hips', L.bottom, M(0, 0, 0, 0, 0, 0, w, 1, 0.72));
  part(P, new T.CylinderGeometry(0.166, 0.166, 0.036, 24), 'hips', '#1c1a1a', M(0, 0.972, 0, 0, 0, 0, w, 1, 0.74));
  part(P, new RoundedBoxGeometry(0.05, 0.03, 0.02, 1, 0.006), 'hips', '#b9a57a', M(0, 0.972, 0.125));
  // --- torso (waist on spine, chest on chest bone)
  const tz = 0.64, top = L.jacket || L.vest ? L.top : L.top;
  part(P, lathe([[0.001, 0.985], [0.15, 0.985], [0.156, 1.03], [0.163, 1.1], [0.001, 1.1]]), 'spine', L.vest ? L.accent : top, M(0, 0, 0, 0, 0, 0, w, 1, tz));
  part(P, lathe([[0.001, 1.09], [0.158, 1.09], [0.168, 1.12], [0.18, 1.17], [0.192, 1.26], [0.188, 1.33], [0.15, 1.38], [0.07, 1.415], [0.001, 1.42]]), 'chest', L.vest ? L.accent : top, M(0, 0, 0, 0, 0, 0, w, 1, tz));
  const front = (r) => r * tz + 0.004;
  if (L.jacket || L.vest) {
    // open front showing the shirt, lapels, tie
    part(P, new T.CylinderGeometry(0.06, 0.035, 0.26, 3, 1), 'chest', L.vest ? L.top : L.shirt, M(0, 1.28, front(0.185) - 0.012, Math.PI, 0, 0, 1, 1, 0.25));
    if (L.tie) {
      part(P, new RoundedBoxGeometry(0.036, 0.24, 0.014, 1, 0.006), 'chest', L.tie, M(0, 1.25, front(0.19) + 0.006, -0.08));
      part(P, new RoundedBoxGeometry(0.044, 0.035, 0.02, 1, 0.008), 'chest', L.tie, M(0, 1.375, front(0.165) + 0.004, -0.2));
    }
    for (const s of [-1, 1]) part(P, new RoundedBoxGeometry(0.05, 0.2, 0.012, 1, 0.004), 'chest', L.jacket ? shade(L.top, 0.82) : shade(L.accent, 0.8), M(s * 0.055, 1.27, front(0.19) + 0.002, -0.1, 0, s * 0.32));
    if (L.jacket) { // jacket skirt over hips + buttons
      part(P, lathe([[0.168, 0.84], [0.17, 0.93], [0.166, 1.0], [0.162, 1.08]], 20), 'spine', L.top, M(0, 0, 0, 0, 0, 0, w * 1.01, 1, tz + 0.06));
      for (const y of [1.06, 0.98]) part(P, new T.SphereGeometry(0.009, 6, 4), 'spine', '#0e0f12', M(0.012, y, front(0.165) + 0.016));
    }
  } else {
    // collar + placket
    part(P, new T.TorusGeometry(0.068, 0.018, 6, 16), 'chest', shade(L.top, 1.12), M(0, 1.405, 0.0, Math.PI / 2 - 0.25, 0, 0, 1, 1, 1));
    for (let i = 0; i < 3; i++) part(P, new T.SphereGeometry(0.008, 6, 4), 'chest', L.accent, M(0, 1.33 - i * 0.075, front(0.19) - 0.002 + i * 0.002));
  }
  if (L.badge) {
    part(P, new RoundedBoxGeometry(0.045, 0.06, 0.008, 1, 0.003), 'chest', '#f5f6f2', M(0.085, 1.25, front(0.19) - 0.004, -0.1, 0.35));
    part(P, new RoundedBoxGeometry(0.03, 0.008, 0.01, 1, 0.003), 'chest', '#3a7bd5', M(0.085, 1.265, front(0.19) + 0.0, -0.1, 0.35));
  }
  // --- arms
  for (const [s, ua, fa, hd] of [[1, 'upperArmL', 'foreArmL', 'handL'], [-1, 'upperArmR', 'foreArmR', 'handR']]) {
    const x = ax * s, sy = J[BI[ua]][1], ey = J[BI[fa]][1], wy = J[BI[hd]][1];
    part(P, new T.SphereGeometry(0.056, 12, 8), ua, L.vest ? L.top : L.top, M(x - s * 0.005, sy - 0.01, 0, 0, 0, 0, 1, 0.9, 1));
    limb(P, ua, [x, sy - 0.02, 0], [x, ey, 0], 0.056, L.vest ? L.top : L.top);
    const sleeve = L.rolled ? L.skin : (L.vest ? L.top : L.top);
    limb(P, fa, [x, ey, 0], [x, wy + 0.03, 0], L.rolled ? 0.042 : 0.05, sleeve);
    if (L.rolled) part(P, new T.CylinderGeometry(0.054, 0.054, 0.05, 12), fa, L.top, M(x, ey - 0.04, 0));
    else if (L.jacket) part(P, new T.CylinderGeometry(0.044, 0.044, 0.02, 12), fa, L.shirt, M(x, wy + 0.025, 0));
    part(P, new T.SphereGeometry(0.046, 12, 8), hd, L.skin, M(x, wy - 0.04, 0.006, 0, 0, 0, 0.72, 1.15, 0.95));
    part(P, new T.CapsuleGeometry(0.014, 0.04, 2, 6), hd, L.skin, M(x - s * 0.002, wy - 0.035, 0.04, 0.6, 0, 0));
  }
  // --- neck & head
  limb(P, 'neck', [0, 1.37, -0.005], [0, 1.5, 0.0], 0.048, L.skin);
  const hy = 1.6, hz = 0.008;
  part(P, new T.SphereGeometry(0.135, 24, 18), 'head', L.skin, M(0, hy, hz, 0, 0, 0, 0.98, 1.1, 1.03));
  part(P, new T.SphereGeometry(0.092, 16, 10), 'head', L.skin, M(0, hy - 0.07, hz + 0.022, 0, 0, 0, 1, 0.72, 1.0)); // jaw
  for (const s of [-1, 1]) part(P, new T.SphereGeometry(0.03, 10, 8), 'head', shade(L.skin, 0.95), M(s * 0.13, hy - 0.005, hz - 0.005, 0, 0, 0, 0.5, 1, 0.8));
  part(P, new T.SphereGeometry(0.022, 10, 8), 'head', shade(L.skin, 0.97), M(0, hy - 0.025, hz + 0.137, 0, 0, 0, 0.85, 1, 0.9)); // nose
  part(P, new RoundedBoxGeometry(0.05, 0.012, 0.01, 1, 0.004), 'head', '#9a5a52', M(0, hy - 0.075, hz + 0.115, -0.25));
  for (const s of [-1, 1]) {
    part(P, new T.SphereGeometry(0.019, 10, 8), 'eyes', '#fbfbf7', M(s * 0.047, 1.61, hz + 0.117, 0, 0, 0, 1, 1, 0.5));
    part(P, new T.SphereGeometry(0.012, 10, 8), 'eyes', '#2a211c', M(s * 0.047, 1.61, hz + 0.124, 0, 0, 0, 1, 1.05, 0.5));
    part(P, new RoundedBoxGeometry(0.045, 0.011, 0.012, 1, 0.004), 'head', shade(L.hair, 0.9), M(s * 0.05, 1.61 + 0.04, hz + 0.122, -0.2, 0, -s * 0.08));
  }
  if (L.glasses) {
    for (const s of [-1, 1]) part(P, new T.TorusGeometry(0.03, 0.0045, 5, 16), 'head', '#2b2f36', M(s * 0.048, 1.61, hz + 0.137));
    part(P, new RoundedBoxGeometry(0.03, 0.006, 0.006, 1, 0.002), 'head', '#2b2f36', M(0, 1.61 + 0.005, hz + 0.139));
    for (const s of [-1, 1]) part(P, new RoundedBoxGeometry(0.006, 0.006, 0.12, 1, 0.002), 'head', '#2b2f36', M(s * 0.08, 1.61 + 0.005, hz + 0.08));
  }
  hair(P, L, hy, hz);
  const geo = mergeGeometries(P, false);
  // global height variation (scales around the floor)
  geo.computeBoundingSphere();
  return geo;
}
function shade(hex, f) { const c = new T.Color(hex); c.multiplyScalar(f); return '#' + c.getHexString(); }
function hair(P, L, hy, hz) {
  const c = L.hair, cap = (th = 1.45, sc = [1.03, 1.08, 1.07], y = 0.012, z = -0.006) =>
    part(P, new T.SphereGeometry(0.142, 24, 14, 0, Math.PI * 2, 0, th), 'head', c, M(0, hy + y, hz + z, -0.18, 0, 0, ...sc));
  switch (L.style) {
    case 'short': cap(1.5); part(P, new T.SphereGeometry(0.141, 18, 10, Math.PI * 1.1, Math.PI * 0.8, 1.2, 0.85), 'head', c, M(0, hy, hz - 0.006, 0, 0, 0, 1.03, 1.08, 1.06)); break;
    case 'crop': cap(1.3, [1.01, 1.05, 1.04]); break;
    case 'side': cap(1.42); part(P, new T.SphereGeometry(0.1, 16, 10), 'head', c, M(0.035, hy + 0.1, hz + 0.04, 0, 0, -0.3, 1.1, 0.36, 0.9));
      part(P, new T.SphereGeometry(0.141, 18, 10, Math.PI * 1.1, Math.PI * 0.8, 1.2, 0.85), 'head', c, M(0, hy, hz - 0.006, 0, 0, 0, 1.03, 1.08, 1.06)); break;
    case 'quiff': cap(1.35); part(P, new T.SphereGeometry(0.085, 14, 10), 'head', c, M(0, hy + 0.135, hz + 0.06, 0, 0, 0, 1.25, 0.6, 0.9)); break;
    case 'bun': cap(1.6); part(P, new T.SphereGeometry(0.06, 14, 10), 'head', c, M(0, hy + 0.12, hz - 0.12)); break;
    case 'bob': cap(1.75, [1.08, 1.1, 1.1]); part(P, new T.CylinderGeometry(0.15, 0.155, 0.16, 20, 1, true, Math.PI * 0.24, Math.PI * 1.52), 'head', c, M(0, hy - 0.03, hz - 0.005, 0, 0, 0, 1.04, 1, 1.03)); break;
    case 'long': default: cap(1.7, [1.07, 1.1, 1.1]);
      part(P, new RoundedBoxGeometry(0.27, 0.32, 0.08, 2, 0.035), 'head', c, M(0, hy - 0.15, hz - 0.1, 0.08));
      for (const s of [-1, 1]) part(P, new RoundedBoxGeometry(0.05, 0.2, 0.07, 2, 0.02), 'head', c, M(s * 0.125, hy - 0.07, hz + 0.0)); break;
  }
}

// ---------- animation clips (shared by every character) ----------
const ZERO = BONES.map(() => [0, 0, 0]);
function poseBase() { return { r: ZERO.map(v => v.slice()), hips: BIND[0].slice(), blink: 1 }; }
function setR(p, name, x = 0, y = 0, z = 0) { p.r[BI[name]] = [x, y, z]; }
function standArms(p, s = 0) { setR(p, 'upperArmL', 0.02, 0, 0.09 + s); setR(p, 'upperArmR', 0.02, 0, -0.09 - s); setR(p, 'foreArmL', -0.12); setR(p, 'foreArmR', -0.12); }
function seated(p) {
  p.hips = [0, 0.56, -0.07];
  setR(p, 'thighL', -1.5, 0, 0.04); setR(p, 'thighR', -1.5, 0, -0.04);
  setR(p, 'shinL', 1.45); setR(p, 'shinR', 1.45); setR(p, 'footL', 0.05); setR(p, 'footR', 0.05);
}
const POSES = {
  idle(t, T0) { const p = poseBase(), b = Math.sin(t / T0 * Math.PI * 2);
    p.hips[1] += b * 0.004; setR(p, 'spine', 0.01 + b * 0.008); setR(p, 'chest', b * 0.012, 0, 0);
    setR(p, 'head', 0.03, Math.sin(t / T0 * Math.PI * 2) * 0.18, 0); standArms(p, b * 0.01);
    setR(p, 'thighL', 0, 0, 0.015); setR(p, 'thighR', 0, 0, -0.015);
    p.blink = (t % T0) > T0 * 0.6 && (t % T0) < T0 * 0.6 + 0.12 ? 0.1 : 1; return p; },
  walk(t, T0) { const ph = t / T0 * Math.PI * 2, s = Math.sin(ph), c = Math.cos(ph); const p = poseBase();
    p.hips[1] += Math.abs(Math.cos(ph)) * 0.025 - 0.012; setR(p, 'hips', 0, s * 0.07, 0);
    setR(p, 'spine', 0.05, -s * 0.05, 0); setR(p, 'chest', 0.02, -s * 0.06, 0); setR(p, 'head', -0.02, s * 0.05, 0);
    setR(p, 'thighL', -s * 0.5, 0, 0.02); setR(p, 'thighR', s * 0.5, 0, -0.02);
    setR(p, 'shinL', Math.max(0, -c) * 0.85 + 0.08); setR(p, 'shinR', Math.max(0, c) * 0.85 + 0.08);
    setR(p, 'footL', -s * 0.18); setR(p, 'footR', s * 0.18);
    setR(p, 'upperArmL', s * 0.42, 0, 0.08); setR(p, 'upperArmR', -s * 0.42, 0, -0.08);
    setR(p, 'foreArmL', -0.3 + Math.min(0, s) * 0.25); setR(p, 'foreArmR', -0.3 + Math.min(0, -s) * 0.25); return p; },
  sit(t, T0) { const p = poseBase(), b = Math.sin(t / T0 * Math.PI * 2); seated(p);
    setR(p, 'spine', 0.04 + b * 0.008); setR(p, 'chest', 0.02 + b * 0.01); setR(p, 'head', 0.05, Math.sin(t / T0 * Math.PI * 2) * 0.22, 0);
    setR(p, 'upperArmL', -0.35, 0, 0.12); setR(p, 'upperArmR', -0.35, 0, -0.12); setR(p, 'foreArmL', -0.95, 0, 0); setR(p, 'foreArmR', -0.95, 0, 0);
    setR(p, 'handL', 0, 0, 0.2); setR(p, 'handR', 0, 0, -0.2);
    p.blink = (t % T0) > T0 * 0.3 && (t % T0) < T0 * 0.3 + 0.12 ? 0.1 : 1; return p; },
  typing(t, T0) { const p = poseBase(), ph = t / T0 * Math.PI * 2; seated(p); p.hips[2] += 0.04;
    setR(p, 'spine', 0.16); setR(p, 'chest', 0.08 + Math.sin(ph / 4) * 0.008); setR(p, 'head', 0.12 + Math.sin(ph / 2) * 0.02, Math.sin(ph / 8) * 0.06, 0);
    setR(p, 'upperArmL', -0.55, 0, 0.2); setR(p, 'upperArmR', -0.55, 0, -0.2);
    setR(p, 'foreArmL', -1.05 + Math.sin(ph) * 0.05, 0.25, 0); setR(p, 'foreArmR', -1.05 + Math.sin(ph + 2.1) * 0.05, -0.25, 0);
    setR(p, 'handL', 0.25 + Math.max(0, Math.sin(ph * 2)) * 0.18, 0, 0.1); setR(p, 'handR', 0.25 + Math.max(0, Math.sin(ph * 2 + 1.7)) * 0.18, 0, -0.1);
    p.blink = (t % (T0 * 4)) > T0 * 2.2 && (t % (T0 * 4)) < T0 * 2.2 + 0.1 ? 0.1 : 1; return p; },
};
function makeClip(name, dur, fps) {
  const n = Math.round(dur * fps) + 1, times = new Float32Array(n), q = BONES.map(() => new Float32Array(n * 4)), hp = new Float32Array(n * 3), eye = new Float32Array(n * 3);
  const e = new T.Euler(), qq = new T.Quaternion();
  for (let i = 0; i < n; i++) { const t = (i / (n - 1)) * dur; times[i] = t; const p = POSES[name](i === n - 1 ? 0 : t, dur);
    p.r.forEach((r, b) => { qq.setFromEuler(e.set(r[0], r[1], r[2])); qq.toArray(q[b], i * 4); });
    hp.set(p.hips, i * 3); eye.set([1, p.blink, 1], i * 3); }
  const tracks = BONES.map(([b], i) => new T.QuaternionKeyframeTrack(`${b}.quaternion`, times, q[i]));
  tracks.push(new T.VectorKeyframeTrack('hips.position', times, hp));
  tracks.push(new T.VectorKeyframeTrack('eyes.scale', times, eye, T.InterpolateDiscrete));
  return new T.AnimationClip(name, dur, tracks);
}
let CLIPS = null;
export function clips() { return CLIPS ||= { idle: makeClip('idle', 4.2, 12), walk: makeClip('walk', 1.0, 24), sit: makeClip('sit', 5, 10), typing: makeClip('typing', 0.6, 24) }; }

let MATERIAL = null, DIM = null;
function dimMaterial() { return DIM ||= new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, color: '#5a6170', transparent: true, opacity: 0.55, depthWrite: true }); }
function material() { return MATERIAL ||= new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.0, envMapIntensity: 0.85 }); }

const geoCache = new Map(), markers = {};
function markerTexture(kind) {
  if (markers[kind]) return markers[kind];
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const col = kind === 'error' ? '#ff4d5e' : '#f4bd61';
  g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 18; g.beginPath(); g.arc(64, 64, 44, 0, Math.PI * 2); g.fill();
  g.shadowBlur = 0; g.fillStyle = '#fff'; g.font = 'bold 70px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(kind === 'error' ? '!' : 'II', 64, 68);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return markers[kind] = t;
}
export function createCharacter(m, index) {
  const L = lookFor(m, index), key = JSON.stringify(L);
  let geo = geoCache.get(key); if (!geo) { geo = buildGeometry(L); geoCache.set(key, geo); }
  const root = new T.Group(); root.name = 'person-' + m.id;
  const bones = BONES.map(([n]) => { const b = new T.Bone(); b.name = n; return b; });
  BONES.forEach(([, p, o], i) => { bones[i].position.set(...o); if (p >= 0) bones[p].add(bones[i]); });
  const mesh = new T.SkinnedMesh(geo, material());
  mesh.add(bones[0]); mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false;
  mesh.scale.setScalar(L.height);
  root.add(mesh); mesh.updateMatrixWorld(true); mesh.bind(new T.Skeleton(bones));
  // invisible, cheap pick proxy (raycasting a skinned mesh is expensive)
  const pick = new T.Mesh(new T.CylinderGeometry(0.3, 0.3, 1.75, 8), new T.MeshBasicMaterial({ visible: false }));
  pick.position.y = 0.88; root.add(pick);
  const mixer = new T.AnimationMixer(mesh), C = clips(), actions = {};
  for (const [k, c] of Object.entries(C)) { const a = mixer.clipAction(c); a.enabled = true; a.setEffectiveWeight(0); a.play(); actions[k] = a; }
  actions.typing.time = (index * 0.13) % 0.6; actions.idle.time = index * 0.7; actions.sit.time = index * 0.9;
  let currentName = null;
  function play(name, fade = 0.4) {
    if (name === currentName) return; const next = actions[name];
    if (!currentName) { next.setEffectiveWeight(1); }
    else { const prev = actions[currentName]; next.enabled = true; next.setEffectiveTimeScale(1); next.setEffectiveWeight(1); if (name === 'walk') next.time = 0; prev.crossFadeTo(next, fade, false); }
    currentName = name;
  }
  // status overlay: 'normal' | 'dim' (offline) and an optional floating marker ('error' | 'paused' | null)
  let marker = null;
  function setStatusLook(mode, mark) {
    mesh.material = mode === 'dim' ? dimMaterial() : material();
    mesh.castShadow = mode !== 'dim';
    if (mark && !marker) { marker = new T.Sprite(new T.SpriteMaterial({ map: markerTexture(mark), depthTest: false, transparent: true })); marker.scale.set(0.42, 0.42, 1); marker.renderOrder = 10; marker.position.y = 2.15; root.add(marker); }
    if (marker) { marker.visible = !!mark; if (mark) { marker.material.map = markerTexture(mark); marker.material.needsUpdate = true; } }
  }
  function tick(t) { if (marker?.visible) { marker.position.y = 2.1 + Math.sin(t * 4) * 0.05; const s = 0.4 + Math.sin(t * 6) * 0.03; marker.scale.set(s, s, 1); } }
  return { root, mesh, pick, mixer, actions, play, setStatusLook, tick, look: L, get anim() { return currentName; } };
}
