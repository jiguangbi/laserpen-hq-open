import {createIntelWall} from './intel-wall.js';
import {content} from '../../intelligence/display-content.js';
import {screenState,subscribeScreenState} from '../../intelligence/screen-state.js';
// Reusable furniture / architecture components for the luxe 2F scene.
// Every component returns a THREE.Group in local coordinates (front = +Z) so rooms can be
// recomposed from data later (step B: editable rooms).
import * as T from 'three';
import { RoundedBoxGeometry } from '../../vendor/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from '../../vendor/jsm/environments/RoomEnvironment.js';
import { tex, microSurface } from './textures.js';
import { ergonomicChair, botanicalPlant } from './detail-assets.js';

let envMap = null;
let screenScale=1,screenAnisotropy=1,intelWallWidth=960;
export function initEnvironment(renderer) {
  if(renderer){
    const mobile=matchMedia('(pointer: coarse), (max-width: 700px)').matches;
    intelWallWidth=Math.min(renderer.capabilities.maxTextureSize,mobile?1440:1920);
    screenScale=Math.min(2,Math.ceil(renderer.getPixelRatio()));screenAnisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());}
  if (envMap || !renderer) return envMap;
  const pm = new T.PMREMGenerator(renderer);
  envMap = pm.fromScene(new RoomEnvironment(), .04).texture; pm.dispose();
  return envMap;
}

// ---- materials ---------------------------------------------------------
const M = new Map();
function std(key, o) {
  if (!M.has(key)) {
    const m = o.physical ? new T.MeshPhysicalMaterial(o.p) : new T.MeshStandardMaterial(o.p);
    m.name = key;
    if (/floorWood|floorWalnut|walnut|oak/.test(key)) {
      m.bumpMap = m.map; m.bumpScale = .005;
      m.roughnessMap = microSurface('wood');
    } else if (/fabric|leather/.test(key)) {
      m.bumpMap = microSurface('fabric');
      const woven = key.startsWith('fabric');
      m.bumpScale = woven ? .006 : .0015;
      m.roughness = woven ? .92 : .46;
    } else if (key.startsWith('wall')) {
      m.bumpMap = microSurface('stone'); m.bumpScale = .005;
    }
    m.envMap = envMap; m.envMapIntensity = o.env ?? .6;
    M.set(key, m);
  }
  return M.get(key);
}
export function setArchitecturalEnvironment(day){for(const m of M.values()){m.userData.baseEnv??=m.envMapIntensity;m.envMapIntensity=m.userData.baseEnv*(day?.65:1);}}
export function mat(name) {
  switch (name) {
    case 'floorMarble': return std(name, { env: .32, p: { map: tex('marble', 'light', { repeat: [1 / 6.4, 1 / 6.4] }), roughness: .48, metalness: 0, bumpMap: microSurface('stone'), bumpScale:.006 } });
    case 'floorWood': return std(name, { env: .45, p: { map: tex('wood', 'oak', { repeat: [1 / 6.4, 1 / 6.4] }), roughness: .42, metalness: 0 } });
    case 'floorWoodLight': return std(name, { env: .45, p: { map: tex('wood', 'light', { repeat: [1 / 6.4, 1 / 6.4] }), roughness: .45, metalness: 0 } });
    case 'floorWalnut': return std(name, { env: .45, p: { map: tex('wood', 'walnut', { repeat: [1 / 6.4, 1 / 6.4] }), roughness: .4, metalness: 0 } });
    case 'floorStoneWarm': return std(name, { env: .35, p: { map: tex('marble', 'warm', { repeat: [1 / 6.4, 1 / 6.4] }), roughness: .46, metalness: 0 } });
    case 'floorCarpet': return std(name, { env: .05, p: { map: tex('fabric', '#bcbcb1', { repeat: [1 / 1.2, 1 / 1.2] }), roughness: 1, metalness: 0 } });
    case 'walnut': return std(name, { env: .5, p: { map: tex('veneer', 'walnut', { repeat: [.5, .5] }), roughness: .38, metalness: 0 } });
    case 'oak': return std(name, { env: .5, p: { map: tex('veneer', 'oak', { repeat: [.5, .5] }), roughness: .4, metalness: 0 } });
    case 'stoneDark': return std(name, { env: .8, p: { map: tex('marble', 'dark', { repeat: [.5, .5] }), roughness: .15, metalness: 0 } });
    case 'stoneWarm': return std(name, { env: .7, p: { map: tex('marble', 'warm', { repeat: [.6, .6] }), roughness: .2, metalness: 0 } });
    case 'stoneWhite': return std(name, { env: .8, p: { map: tex('marble', 'light', { repeat: [.35, .35] }), roughness: .14, metalness: 0 } });
    case 'slab': return std(name, { env: .3, p: { color: '#d2d0c7', roughness: .6, metalness: .2 } });
    case 'wallDark': return std(name, { env: .35, p: { color: '#e5e3d9', roughness: .7, metalness: .05 } });
    case 'wallPanel': return std(name, { env: .4, p: { color: '#dbded8', roughness: .55, metalness: .1 } });
    case 'wallWarm': return std(name, { env: .3, p: { color: '#e0dbcf', roughness: .8, metalness: 0 } });
    case 'metalDark': return std(name, { env: 1, p: { color: '#667373', roughness: .39, metalness: .85 } });
    case 'metalBrass': return std(name, { env: 1.2, p: { color: '#b39770', roughness: .34, metalness: 1 } });
    case 'metalSteel': return std(name, { env: 1.2, p: { color: '#9aa1a8', roughness: .25, metalness: 1 } });
    case 'black': return std(name, { env: .4, p: { color: '#121418', roughness: .5, metalness: .2 } });
    case 'white': return std(name, { env: .5, p: { color: '#e9e7e2', roughness: .45, metalness: 0 } });
    case 'leatherBlack': return std(name, { env: .7, p: { color: '#657173', roughness: .45, metalness: 0 } });
    case 'leatherBrown': return std(name, { env: .6, p: { color: '#b4a487', roughness: .5, metalness: 0 } });
    case 'fabricBeige': return std(name, { env: .25, p: { map: tex('fabric', '#cfc5b4'), roughness: .95, metalness: 0 } });
    case 'fabricGrey': return std(name, { env: .25, p: { map: tex('fabric', '#aeb5b0'), roughness: .95, metalness: 0 } });
    case 'fabricNavy': return std(name, { env: .25, p: { map: tex('fabric', '#738787'), roughness: .95, metalness: 0 } });
    case 'cushionAmber': return std(name, { env: .2, p: { map: tex('fabric', '#c6b28c'), roughness: .9 } });
    case 'rugDark': return std(name, { env: .1, p: { map: tex('rug', 'light'), roughness: 1 } });
    case 'rugLight': return std(name, { env: .1, p: { map: tex('rug', 'light'), roughness: 1 } });
    case 'glass': return std(name, { env: .7, p: { color: '#9fc0cc', transparent: true, opacity: .1, roughness: .05, metalness: .1, depthWrite: false, side: T.DoubleSide } });
    case 'glassFrost': return std(name, { env: .4, p: { color: '#c9d6db', transparent: true, opacity: .3, roughness: .4, depthWrite: false } });
    // v7 partition glass: near-clear, faint cool tint, weak reflections, never writes depth (no AO / no darkening behind)
    case 'glassClear': return std(name, { env: .18, p: { color: '#f2f7f8', transparent: true, opacity: .065, roughness: .07, metalness: 0, depthWrite: false, side: T.DoubleSide } });
    // Facade panes: keep a pale tint and almost no env reflection so back-lit / low-angle views do not read as a black slab.
    case 'facadeGlass': return std(name, { env: 0, p: { color: '#e9f0f4', transparent: true, opacity: .07, roughness: .09, metalness: 0, depthWrite: false, side: T.DoubleSide, premultipliedAlpha: true, emissive: '#d7e3ea', emissiveIntensity: .04 } });
    // Inward-facing pane so looking out through the facade does not read the dark void as a black board.
    case 'facadeGlassBack': return std(name, { env: 0, p: { color: '#e4edf3', transparent: true, opacity: .07, roughness: .09, metalness: 0, depthWrite: false, side: T.FrontSide, premultipliedAlpha: true, emissive: '#dce6ee', emissiveIntensity: .03 } });
    case 'partitionGlassBack': return std(name, { env: 0, p: { color: '#eef4f8', transparent: true, opacity: .11, roughness: .28, metalness: 0, depthWrite: false, side: T.FrontSide, premultipliedAlpha: true, emissive: '#e4eef4', emissiveIntensity: .04 } });
    case 'mullionLight': return std(name, { env: .12, p: { color: '#ddd6cc', roughness: .5, metalness: .2, emissive: '#d2ccc3', emissiveIntensity: .14 } });
    case 'screenBack': return std(name, { env: .8, p: { color: '#c5c8cc', roughness: .28, metalness: .85 } });
    case 'monitorSilver': return std(name, { env: .9, p: { color: '#c8ccd0', roughness: .26, metalness: .88 } });
    case 'appleLogo': {
      const tex = appleLogoTexture();
      return std(name, { env: 0, p: { map: tex, transparent: true, depthWrite: false, roughness: .35, metalness: .7, color: '#ffffff' } });
    }
    case 'glassEdge': return std(name, { env: .45, p: { color: '#a7cbc4', emissive: '#d5eae4', emissiveIntensity: .025, transparent: true, opacity: .52, roughness: .2, metalness: 0, depthWrite: false } });
    case 'glassBand': return std(name, { env: .15, p: { color: '#ffffff', transparent: true, opacity: .1, roughness: .6, metalness: 0, depthWrite: false } });
    case 'metalLight': return std(name, { env: .7, p: { color: '#cdc6b8', roughness: .4, metalness: .85 } });
    case 'ledWarm': return std(name, { env: 0, p: { color: '#ffd9a0', emissive: '#ffc77a', emissiveIntensity: 3.2, roughness: 1 } });
    case 'ledCool': return std(name, { env: 0, p: { color: '#cfe8ff', emissive: '#9fd4ff', emissiveIntensity: 2.6, roughness: 1 } });
    case 'ledCyan': return std(name, { env: 0, p: { color: '#7fe3ff', emissive: '#45c8ff', emissiveIntensity: 2.2, roughness: 1 } });
    case 'lampShade': return std(name, { env: 0, p: { color: '#f3e6cf', emissive: '#ffd59a', emissiveIntensity: 1.6, roughness: .9, side: T.DoubleSide } });
    case 'leafNatural': return std(name,{env:.2,p:{color:'#ffffff',roughness:.85,side:T.DoubleSide,bumpMap:microSurface('leaf'),bumpScale:.006}});
    case 'bark': return std(name,{env:.1,p:{color:'#746b52',roughness:.95,bumpMap:microSurface('wood'),bumpScale:.015}});
    case 'leaf1': return std(name, { env: .3, p: { color: '#2f6b35', roughness: .55, side: T.DoubleSide } });
    case 'leaf2': return std(name, { env: .3, p: { color: '#4a8a3c', roughness: .55, side: T.DoubleSide } });
    case 'leaf3': return std(name, { env: .3, p: { color: '#22552c', roughness: .6, side: T.DoubleSide } });
    case 'potWhite': return std(name, { env: .5, p: { color: '#ecebe6', roughness: .35 } });
    case 'potDark': return std(name, { env: .5, p: { color: '#e2e2d9', roughness: .4, metalness: .2 } });
    case 'potConcrete': return std(name, { env: .3, p: { color: '#a19d96', roughness: .85 } });
    case 'soil': return std(name, { env: 0, p: { color: '#2b2016', roughness: 1 } });
    case 'painting': return std(name, { env: .2, p: { map: tex('painting'), roughness: .8 } });
    case 'city': return std(name, { env: 0, p: { map: tex('city'), emissive: '#ffffff', emissiveMap: tex('city'), emissiveIntensity: .7, roughness: .2 } });
    case 'flower': return std(name, { env: .2, p: { color: '#f4f1ea', roughness: .7 } });
    case 'paper': return std(name, { env: .2, p: { color: '#f2efe8', roughness: .9 } });
    default:
      if (name.startsWith('screen:')) { const t = tex('screen', name.slice(7)); return std(name, { env: .3, p: { color: '#000', map: t, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 1.25, roughness: .25 } }); }
      if (name.startsWith('books:')) return std(name, { env: .1, p: { map: tex('books', +name.slice(6)), roughness: .85 } });
      if (name.startsWith('#')) return std(name, { env: .5, p: { color: name, roughness: .6 } });
      throw Error('unknown material ' + name);
  }
}

// ---- primitive helpers --------------------------------------------------
const G = new Map();
function geo(key, fn) { if (!G.has(key)) G.set(key, fn()); return G.get(key); }
function shadow(m, cast = true) { m.castShadow = cast; m.receiveShadow = true; return m; }
export function box(p, w, h, d, m, x = 0, y = 0, z = 0, cast = true) {
  const g = geo('b', () => new T.BoxGeometry(1, 1, 1)), mesh = shadow(new T.Mesh(g, typeof m === 'string' ? mat(m) : m), cast);
  mesh.scale.set(w, h, d); mesh.position.set(x, y, z); p.add(mesh); return mesh;
}
// Box with UVs in world units (textures with repeat=1/size look the same at any scale).
export function tbox(p, w, h, d, m, x = 0, y = 0, z = 0, cast = true) {
  const g = new T.BoxGeometry(w, h, d), uv = g.attributes.uv, pos = g.attributes.position, nor = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const [u, v] = ny > .5 ? [pos.getX(i), pos.getZ(i)] : nx > .5 ? [pos.getZ(i), pos.getY(i)] : [pos.getX(i), pos.getY(i)];
    uv.setXY(i, u, v);
  }
  const mesh = shadow(new T.Mesh(g, typeof m === 'string' ? mat(m) : m), cast); mesh.position.set(x, y, z); p.add(mesh); return mesh;
}
export function rbox(p, w, h, d, r, m, x = 0, y = 0, z = 0) {
  const k = [w, h, d, r].map(v => v.toFixed(3)).join(','), g = geo('rb' + k, () => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) - .0001));
  const mesh = shadow(new T.Mesh(g, typeof m === 'string' ? mat(m) : m)); mesh.position.set(x, y, z); p.add(mesh); return mesh;
}
export function cyl(p, rt, rb, h, m, x = 0, y = 0, z = 0, seg = 24) {
  const g = geo(`c${rt},${rb},${h},${seg}`, () => new T.CylinderGeometry(rt, rb, h, seg)), mesh = shadow(new T.Mesh(g, typeof m === 'string' ? mat(m) : m));
  mesh.position.set(x, y, z); p.add(mesh); return mesh;
}
export function group(parent, x = 0, z = 0, rotY = 0, y = 0) { const g = new T.Group(); g.position.set(x, y, z); g.rotation.y = rotY; parent?.add(g); return g; }
function plane(p, w, h, m, x, y, z) { const mesh = new T.Mesh(geo(`pl${w},${h}`, () => new T.PlaneGeometry(w, h)), typeof m === 'string' ? mat(m) : m); mesh.position.set(x, y, z); p.add(mesh); return mesh; }

// Flat polygon floor finish in XZ (y = top surface). UVs = world metres.
export function floorPoly(p, pts, y, m, thick = .04) {
  const s = new T.Shape(); pts.forEach(([x, z], i) => i ? s.lineTo(x, -z) : s.moveTo(x, -z)); s.closePath();
  const g = new T.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y - thick, 0);
  const uv = g.attributes.uv, pos = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i), pos.getZ(i));
  const mesh = new T.Mesh(g, typeof m === 'string' ? mat(m) : m); mesh.receiveShadow = true; p.add(mesh); return mesh;
}

// ---- furniture ---------------------------------------------------------
export function execDesk(p, x, z, rot, { w = 2.4, d = 1.05 } = {}) {
  const g = group(p, x, z, rot), h = .76;
  rbox(g, w, .07, d, .025, 'stoneWhite', 0, h - .035, 0);
  rbox(g, w - .2, .012, d * .55, .005, 'fabricBeige', 0, h + .006, -.02);
  for (const s of [-1, 1]) rbox(g, .09, h - .07, d - .08, .02, 'walnut', s * (w / 2 - .12), (h - .07) / 2, 0);
  rbox(g, w - .3, .5, .04, .01, 'walnut', 0, .45, -d / 2 + .1);
  box(g, w - .3, .02, .02, 'metalBrass', 0, h - .085, d / 2 - .06);
  // pedestal drawers on the sitter side
  rbox(g, .5, .6, d - .25, .02, 'walnut', w / 2 - .5, .32, -.05);
  for (let i = 0; i < 3; i++) box(g, .16, .012, .01, 'metalBrass', w / 2 - .5, .17 + i * .19, -d / 2 + .065);
  monitor(g, 0, h, -.2, Math.PI, .62, .36, 'desk');
  box(g, .44, .015, .14, 'black', 0, h + .008, .12);
  box(g, .22, .006, .3, 'paper', -.6, h + .004, .05).rotation.y = .15;
  tableLamp(g, -w / 2 + .25, h, -.25, .9);
  cyl(g, .035, .035, .1, 'metalDark', w / 2 - .3, h + .05, -.25);
  return g;
}
export function workDesk(p, x, z, rot, { w = 1.7, d = .8, monitors = 2, kind = 'desk' } = {}) {
  const g = group(p, x, z, rot), h = .74;
  rbox(g, w, .045, d, .015, 'white', 0, h - .022, 0);
  for(const sx of [-1,1])cyl(g,.032,.032,.005,'metalSteel',sx*w*.32,h+.002,-d*.28,24);rbox(g,w*.52,.065,.18,.015,'metalSteel',0,h-.16,-d*.25);
  for (const s of [-1, 1]) { const leg=box(g, .035, h - .045, .055, 'metalSteel', s * (w / 2 - .09), (h - .045) / 2, 0);leg.rotation.z=s*.045;box(g,.05,.035,d-.12,'white',s*(w/2-.075),.035,0);} box(g,w-.18,.055,.04,'metalSteel',0,h-.09,-d*.22);
  box(g, w - .2, .3, .02, 'white', 0, .5, -d / 2 + .08);
  for (let i = 0; i < monitors; i++) monitor(g, (i - (monitors - 1) / 2) * .58, h, -.18, Math.PI + (i - (monitors - 1) / 2) * -.25, .54, .32, Array.isArray(kind) ? kind[i % kind.length] : kind);
  box(g, .42, .014, .13, 'metalDark', 0, h + .007, .12); box(g, .07, .01, .11, 'white', .32, h + .005, .14);
  cyl(g, .04, .035, .1, 'potWhite', -w / 2 + .15, h + .05, -.2);
  return g;
}

// Shared Apple-silhouette texture (engraved graphite on silver). One canvas, all sizes reuse it.
let _appleLogoTex = null;
function appleLogoTexture() {
  if (_appleLogoTex) return _appleLogoTex;
  const s = 256, c = document.createElement('canvas'); c.width = s; c.height = s;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = '#3a3c40';
  ctx.save();
  ctx.translate(s / 2, s * .54);
  const u = s * .34;
  ctx.beginPath();
  ctx.moveTo(0, -u * .18);
  ctx.bezierCurveTo(u * .18, -u * .62, u * .82, -u * .42, u * .78, u * .12);
  ctx.bezierCurveTo(u * .76, u * .48, u * .5, u * .58, u * .32, u * .72);
  ctx.bezierCurveTo(u * .16, u * .82, u * .06, u * .7, 0, u * .62);
  ctx.bezierCurveTo(-u * .06, u * .7, -u * .16, u * .82, -u * .32, u * .72);
  ctx.bezierCurveTo(-u * .5, u * .58, -u * .76, u * .48, -u * .78, u * .12);
  ctx.bezierCurveTo(-u * .82, -u * .42, -u * .18, -u * .62, 0, -u * .18);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(u * .7, -u * .02, u * .3, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.beginPath();
  ctx.moveTo(u * .02, -u * .22);
  ctx.bezierCurveTo(u * .12, -u * .62, u * .48, -u * .7, u * .28, -u * .28);
  ctx.bezierCurveTo(u * .12, -u * .2, u * .04, -u * .22, u * .02, -u * .22);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = s * .028;
  ctx.strokeStyle = '#3a3c40';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -u * .2);
  ctx.quadraticCurveTo(-u * .02, -u * .42, u * .1, -u * .62);
  ctx.stroke();
  ctx.restore();
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  _appleLogoTex = tex;
  return tex;
}
function appleLogoPlate(p, w, y, z, rotY = 0) {
  const m = new T.Mesh(geo('pl1', () => new T.PlaneGeometry(1, 1)), mat('appleLogo'));
  m.scale.set(w, w, 1); m.position.set(0, y, z); m.rotation.y = rotY;
  m.castShadow = false; m.receiveShadow = false; m.renderOrder = 4; p.add(m); return m;
}

export function monitor(p, x, y, z, rot, w = .6, h = .35, kind = 'desk') {
  const g = group(p, x, z, rot, y), cy = .2 + h / 2;
  box(g, .2, .012, .14, 'metalDark', 0, .006, 0); box(g, .03, .2, .03, 'metalDark', 0, .1, .02);
  rbox(g, w, h, .025, .008, 'black', 0, cy, 0);
  box(g, w - .01, h - .01, .02, 'monitorSilver', 0, cy, .02);
  appleLogoPlate(g, Math.min(w, h) * .28, cy, .031);
  const s = plane(g, w - .03, h - .03, 'screen:' + kind, 0, cy, -.0135); s.rotation.y = Math.PI;s.userData.deskDisplay=true;s.userData.departmentDisplay=true;
  return g;
}
export function officeChair(p,x,z,rot,opts={}) { return ergonomicChair(p,x,z,rot,opts,mat); }
export function meetingChair(p, x, z, rot) { return officeChair(p, x, z, rot, { exec: false, m: 'leatherBlack' }); }
export function sofa(p, x, z, rot, { w = 2.1, m = 'fabricBeige', cushion = 'cushionAmber', seats = 3 } = {}) {
  const g = group(p, x, z, rot), d = .9;
  for(const sx of [-1,1])for(const sz of [-1,1])cyl(g,.018,.025,.14,'oak',sx*(w/2-.18),.07,sz*.29,12);
  rbox(g, w, .22, d, .05, 'oak', 0, .15, 0).scale.y = .4;
  rbox(g, w - .1, .22, d - .05, .05, m, 0, .22, 0);
  for (let i = 0; i < seats; i++) { const sw = (w - .4) / seats; rbox(g, sw - .02, .14, d - .3, .06, m, -w / 2 + .2 + sw * (i + .5), .4, .08); rbox(g, sw - .04, .42, .2, .08, m, -w / 2 + .2 + sw * (i + .5), .62, -d / 2 + .2).rotation.x = -.12; }
  for (const s of [-1, 1]) rbox(g, .18, .52, d, .07, m, s * (w / 2 - .09), .36, 0);
  rbox(g, w, .62, .14, .06, m, 0, .52, -d / 2 + .07);
  if (cushion) { const c1 = rbox(g, .38, .36, .12, .06, cushion, -w / 2 + .45, .62, -d / 2 + .3); c1.rotation.set(-.25, .2, .08); const c2 = rbox(g, .38, .36, .12, .06, cushion, w / 2 - .45, .62, -d / 2 + .3); c2.rotation.set(-.25, -.2, -.08); }
  return g;
}
export function armchair(p, x, z, rot, { m = 'fabricBeige' } = {}) { return sofa(p, x, z, rot, { w: 1, m, seats: 1, cushion: null }); }
export function coffeeTable(p, x, z, { r = .45, round = true, w = 1.1, d = .6, top = 'stoneWhite' } = {}) {
  const g = group(p, x, z);
  if (round) { cyl(g, r, r, .05, top, 0, .4, 0, 40); cyl(g, .05, .14, .38, 'metalBrass', 0, .19, 0, 16); cyl(g, r * .55, r * .55, .02, 'metalBrass', 0, .01, 0, 32); }
  else { rbox(g, w, .05, d, .02, top, 0, .4, 0); for (const s of [-1, 1]) box(g, .03, .38, d - .06, 'metalBrass', s * (w / 2 - .06), .19, 0); }
  // decor: book stack + small vase
  box(g, .22, .03, .16, '#7a5a46', -.1, .44, 0); box(g, .2, .03, .15, '#e2dccd', -.1, .47, 0); cyl(g, .04, .05, .14, 'potWhite', .14, .5, .02, 12);
  return g;
}
export function meetingTable(p, x, z, rot, { w = 3.6, d = 1.2, chairsPerSide = 3 } = {}) {
  const g = group(p, x, z, rot), h = .75;
  rbox(g, w, .06, d, .03, 'walnut', 0, h - .03, 0);
  box(g, w - .3, .006, .1, 'black', 0, h + .003, 0);
  for (const s of [-1, 1]) rbox(g, .5, h - .06, d * .4, .03, 'metalDark', s * w * .3, (h - .06) / 2, 0);
  for (let i = 0; i < chairsPerSide; i++) { const cx = (i - (chairsPerSide - 1) / 2) * (w / chairsPerSide); meetingChair(g, cx, -d / 2 - .38, 0); meetingChair(g, cx, d / 2 + .38, Math.PI); }
  meetingChair(g, -w / 2 - .45, 0, Math.PI / 2); meetingChair(g, w / 2 + .45, 0, -Math.PI / 2);
  for (let i = 0; i < chairsPerSide; i++) { const cx = (i - (chairsPerSide - 1) / 2) * (w / chairsPerSide); box(g, .3, .012, .22, 'black', cx, h + .006, -d / 2 + .2); box(g, .3, .012, .22, 'black', cx, h + .006, d / 2 - .2); }
  flowers(g, 0, h, 0);
  return g;
}
export function flowers(p, x, y, z) {
  const g = group(p, x, z, 0, y); cyl(g, .07, .05, .16, 'potWhite', 0, .08, 0, 16);
  const sph = geo('fl', () => new T.IcosahedronGeometry(.05, 1));
  for (let i = 0; i < 14; i++) { const a = i * 2.4, r = .04 + (i % 4) * .025, m = new T.Mesh(sph, mat(i % 3 ? 'flower' : 'leaf2')); m.position.set(Math.cos(a) * r, .2 + (i % 5) * .02, Math.sin(a) * r); m.castShadow = true; g.add(m); }
  return g;
}
export function bookshelf(p, x, z, rot, { w = 1.6, h = 2.4, d = .38 } = {}) {
  const g = group(p, x, z, rot), rows = 5; g.userData.wallHang = true;
  rbox(g, w, h, .03, .01, 'walnut', 0, h / 2, -d / 2 + .015);
  for (const s of [-1, 1]) rbox(g, .05, h, d, .01, 'walnut', s * (w / 2 - .025), h / 2, 0);
  rbox(g, .04, h - .1, d - .02, .01, 'walnut', 0, h / 2, 0);
  for (let i = 0; i <= rows; i++) { const y = .05 + i * (h - .1) / rows; box(g, w - .06, .035, d - .02, 'walnut', 0, y, 0); if (i < rows) box(g, w - .1, .01, .012, 'ledWarm', 0, y + (h - .1) / rows - .03, d / 2 - .04, false); }
  for (let i = 0; i < rows; i++) for (const s of [-1, 1]) {
    const y = .07 + i * (h - .1) / rows, bh = (h - .1) / rows - .06, bw = w / 2 - .1;
    const pl = plane(g, bw, bh, 'books:' + (i * 2 + (s > 0 ? 1 : 0) + 1), s * (w / 4), y + bh / 2, -d / 2 + .12);
    if ((i + (s > 0 ? 1 : 0)) % 3 === 0) { pl.scale.x = .55; pl.position.x += s * -bw * .22; cyl(g, .05, .06, .2, i % 2 ? 'potWhite' : 'metalBrass', s * (w / 4) + s * bw * .28, y + .1, 0, 14); }
  }
  return g;
}
export function credenza(p, x, z, rot, { w = 2.2, d = .45, h = .62 } = {}) {
  const g = group(p, x, z, rot);
  rbox(g, w, h, d, .02, 'walnut', 0, h / 2 + .06, 0); rbox(g, w + .04, .04, d + .02, .01, 'stoneDark', 0, h + .08, 0);
  for (let i = 1; i < 4; i++) box(g, .006, h - .1, .005, 'black', -w / 2 + i * w / 4, h / 2 + .06, d / 2 + .001);
  for (const s of [-1, 1]) box(g, .04, .06, .04, 'metalDark', s * (w / 2 - .1), .03, 0);
  tableLamp(g, -w / 2 + .3, h + .1, 0, 1); cyl(g, .08, .06, .3, 'potWhite', w / 2 - .3, h + .25, 0, 16); box(g, .3, .05, .22, '#22282e', .2, h + .125, 0);
  return g;
}
export function tableLamp(p, x, y, z, s = 1) {
  const g = group(p, x, z, 0, y); g.scale.setScalar(s);
  cyl(g, .07, .08, .03, 'metalBrass', 0, .015, 0, 16); cyl(g, .012, .012, .32, 'metalBrass', 0, .18, 0, 8);
  const shade = cyl(g, .1, .14, .17, 'lampShade', 0, .38, 0, 24); shade.castShadow = false;
  return g;
}
export function floorLamp(p, x, z, light = true) {
  const g = group(p, x, z);
  cyl(g, .16, .18, .03, 'metalDark', 0, .015, 0, 20); cyl(g, .015, .015, 1.5, 'metalBrass', 0, .76, 0, 8);
  cyl(g, .2, .26, .3, 'lampShade', 0, 1.55, 0, 24).castShadow = false;
  if (light) { const l = new T.PointLight(0xffc98a, 2.2, 3.2, 2); l.position.set(0, 1.45, 0); g.add(l); }
  return g;
}
export function rugAt(p, x, z, w, d, m = 'rugDark', y = .006) {
  const g = new T.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); const r = new T.Mesh(g, mat(m)); r.position.set(x, y, z); r.receiveShadow = true; p.add(r); return r;
}

// Plant made of bent leaf blades (not cube clusters).
function leafGeo(len, width, bend) {
  return geo(`leaf${len},${width},${bend}`, () => {
    const g = new T.PlaneGeometry(1, 1, 2, 8), pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), t = pos.getY(i) + .5, w = width * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), .7);
      pos.setXYZ(i, x * w, t * len, bend * t * t * len + Math.abs(x) * w * .35);
    }
    g.computeVertexNormals(); return g;
  });
}
export function plant(p,x,z,opts={}) { return botanicalPlant(p,x,z,opts,mat); }

// ---- architecture --------------------------------------------------------
// Glass partition along local X from 0..len, with black mullions; gaps = [[from,to],...] door openings.
// v7: slim, light partition — near-clear pane, champagne-aluminium hairline rails, posts only at ends / door jambs,
// faint edge highlight and an optional soft frosted band; no dark outlines.
export function glassWall(p, ax, az, bx, bz, { h = 2.7, gaps = [], frost = true, frame = true, mullion = 0, glass = 'glassClear', backGlass = null, rail = 'metalLight' } = {}) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), rot = -Math.atan2(dz, dx), g = group(p, ax, az, rot);
  const midX = (ax + bx) / 2, midZ = (az + bz) / 2, outward = midX * Math.sin(rot) + midZ * Math.cos(rot) > 0 ? 1 : -1;
  const segs = []; let s = 0; for (const [a, b] of [...gaps].sort((u, v) => u[0] - v[0])) { if (a > s) segs.push([s, a]); s = b; } if (s < len) segs.push([s, len]);
  for (const [a, b] of segs) {
    const w = b - a, cx = (a + b) / 2;
    const gl = new T.Mesh(geo('p', () => new T.PlaneGeometry(1, 1)), mat(glass)); gl.scale.set(w, h - .03, 1); gl.position.set(cx, h / 2, 0); gl.renderOrder = 2; g.add(gl);
    if (backGlass) {
      gl.visible = false; // shared DoubleSide glassClear backfaces read as black boards; both sides get their own front-facing pane
      for (const sign of [1, -1]) {
        const bg = new T.Mesh(geo('p', () => new T.PlaneGeometry(1, 1)), mat(backGlass));
        bg.scale.set(w, h - .03, 1); bg.position.set(cx, h / 2, .001 * sign); bg.renderOrder = 2;
        if (sign < 0) bg.rotation.y = Math.PI;
        g.add(bg);
      }
    }
    const edge = (ww, hh, x, y) => { const m = new T.Mesh(geo('b', () => new T.BoxGeometry(1, 1, 1)), mat('glassEdge')); m.scale.set(ww, hh, .008); m.position.set(x, y, 0); m.renderOrder = 3; g.add(m); };
    edge(w, .006, cx, h - .02); // soft top-edge highlight
    if (frost) { const m = new T.Mesh(geo('p', () => new T.PlaneGeometry(1, 1)), mat('glassBand')); m.scale.set(w, .05, 1); m.position.set(cx, 1.05, 0); m.renderOrder = 3; g.add(m); }
    box(g, w, .012, .016, rail, cx, h - .006, 0, false); box(g, w, .022, .02, rail, cx, .011, 0, false);
    if (frame) for (const x of [a, b]) box(g, .012, h, .016, rail, x, h / 2, 0, false);
    if (mullion > 0) {
      for (let x = a + mullion; x < b - .04; x += mullion) box(g, .012, h, .016, rail, x, h / 2, 0, false);
    }
  }
  return g;
}
export function ledStrip(p, x, y, z, w, h, d, m = 'ledWarm') { return box(p, w, h, d, m, x, y, z, false); }
export function column(p, x, z, h = 3.1, s = .5) {
  const g = group(p, x, z);
  tbox(g, s, h, s, 'stoneWarm', 0, h / 2, 0);
  box(g, s + .04, .06, s + .04, 'ledCool', 0, h + .03, 0, false); box(g, s + .06, .04, s + .06, 'metalDark', 0, h + .08, 0);
  return g;
}
// Curved wall of data screens: centre (cx,cz), radius, angle range around -Z, bottom y, height.
export function screenArc(p, cx, cz, R, a0, a1, y0, h, kinds) {
  const g = group(p, cx, cz), n = kinds.length, step = (a1 - a0) / n;
  for (let i = 0; i < n; i++) {
    const a = a0 + step * (i + .5), chord = 2 * R * Math.sin(step / 2) - .04;
    const pg = group(g, Math.sin(a) * R, -Math.cos(a) * R, -a);
    rbox(pg, chord + .06, h + .08, .08, .01, 'black', 0, y0 + h / 2, -.05);
    const panel=plane(pg, chord, h, 'black', 0, y0 + h / 2, -.005);
    setDataScreen(panel,kinds[i]);panel.userData.commandDisplay=true;
  }
  // backing structure, header light strip & base plinth following the arc
  const arcGeo = (r, hh, th) => { const s = new T.Shape(); const N = 48; for (let i = 0; i <= N; i++) { const a = a0 + (a1 - a0) * i / N; s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * (r + th), -Math.cos(a) * (r + th)); } for (let i = N; i >= 0; i--) { const a = a0 + (a1 - a0) * i / N; s.lineTo(Math.sin(a) * r, -Math.cos(a) * r); } const eg = new T.ExtrudeGeometry(s, { depth: hh, bevelEnabled: false }); eg.rotateX(Math.PI / 2); return eg; };
  const header = new T.Mesh(arcGeo(R + .02, .1, .14), mat('metalDark')); header.position.y = y0 + h + .16; g.add(header);
  const strip = new T.Mesh(arcGeo(R - .03, .025, .04), mat('ledCyan')); strip.position.y = y0 + h + .07; g.add(strip);
  const base = new T.Mesh(arcGeo(R + .05, y0 - .1, .3), mat('black')); base.position.y = y0 - .1; base.castShadow = base.receiveShadow = true; g.add(base);
  const baseLed = new T.Mesh(arcGeo(R - .01, .02, .03), mat('ledCyan')); baseLed.position.y = .1; g.add(baseLed);
  return g;
}
// Horseshoe console: arc of desk around (cx,cz), radius R, operators sit at R-.6 facing the screens (-Z).
export function consoleArc(p, cx, cz, R, a0, a1, seats, { chairs = true } = {}) {
  const g = group(p, cx, cz), th = .75, h = .76;
  const ring = (r1, r2, y, hh, m) => { const s = new T.Shape(), N = 48; for (let i = 0; i <= N; i++) { const a = a0 + (a1 - a0) * i / N; s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r2, -Math.cos(a) * r2); } for (let i = N; i >= 0; i--) { const a = a0 + (a1 - a0) * i / N; s.lineTo(Math.sin(a) * r1, -Math.cos(a) * r1); } const eg = new T.ExtrudeGeometry(s, { depth: hh, bevelEnabled: true, bevelSize: .015, bevelThickness: .015, bevelSegments: 2 }); eg.rotateX(Math.PI / 2); const m2 = shadow(new T.Mesh(eg, mat(m))); m2.position.y = y; g.add(m2); return m2; };
  ring(R - th / 2, R + th / 2, h, .05, 'stoneWhite');
  ring(R - th / 2 + .12, R + th / 2 - .05, h - .05, h - .1, 'wallPanel');
  ring(R + th / 2 - .07, R + th / 2 - .05, .45, .02, 'ledCyan');
  for (let i = 0; i < seats; i++) {
    const a = a0 + (a1 - a0) * (i + .5) / seats, sg = group(g, Math.sin(a) * R, -Math.cos(a) * R, -a);
    monitor(sg, -.2, h, .05, Math.PI, .44, .27, i % 2 ? 'line' : 'kpi'); monitor(sg, .22, h, .05, Math.PI, .44, .27, i % 2 ? 'bars' : 'map');
    box(sg, .4, .014, .13, 'black', 0, h + .007, .3);
    if (chairs) officeChair(g, Math.sin(a) * (R - .78), -Math.cos(a) * (R - .78), -a + Math.PI, { m: 'leatherBlack' });
  }
  return g;
}
export function serverCabinet(p, x, z, rot) {
  const g = group(p, x, z, rot); rbox(g, .6, 2, .7, .02, 'black', 0, 1, 0);
  box(g, .5, 1.8, .01, 'glass', 0, 1, .351, false);
  for (let i = 0; i < 12; i++) { box(g, .46, .1, .02, 'metalDark', 0, .2 + i * .14, .33); box(g, .03, .02, .01, i % 3 ? 'ledCyan' : 'ledWarm', .17, .2 + i * .14, .345, false); }
  for (const side of [-1,1]) box(g,.017,1.77,.013,'metalSteel',side*.252,1,.36,false);
  // rear: vented door with a few status LEDs so racks read well from behind too
  box(g, .5, 1.8, .01, 'metalSteel', 0, 1, -.351, false); for (let i = 0; i < 6; i++) { box(g, .44, .012, .012, 'black', 0, .35 + i * .26, -.358, false); box(g, .025, .02, .01, i % 2 ? 'ledCyan' : 'ledWarm', -.19, .42 + i * .26, -.36, false); }
  return g;
}

export function wallScreen(p, x, z, rot, w = 2.2, h = 1.2, kind = 'kpi', y = 1.55) {
  const g = group(p, x, z, rot); g.userData.wallHang = true; rbox(g, w + .08, h + .08, .06, .01, 'black', 0, y, 0);
  rbox(g, w + .05, h + .05, .02, .006, 'screenBack', 0, y, -.04);
  appleLogoPlate(g, Math.min(w, h) * .16, y, -.051, Math.PI);
  box(g,w*.84,.022,.032,'ledWarm',0,y-h/2-.045,.018,false);
  plane(g, w, h, 'screen:' + kind, 0, y, .032).userData.departmentDisplay=true; return g;
}

// ---- 1F room kit (v6) ---------------------------------------------------
// Trading desk: long desk with a bank of 3–4 monitors (two tiers when 4+).
export function tradingDesk(p, x, z, rot, { w = 2, d = .85, screens = 4, kinds = ['candles', 'line2', 'bars', 'candles', 'kpi'] } = {}) {
  const g = group(p, x, z, rot), h = .74;
  rbox(g, w, .05, d, .015, 'white', 0, h - .025, 0);
  for (const s of [-1, 1]) box(g, .06, h - .05, d - .08, 'metalDark', s * (w / 2 - .05), (h - .05) / 2, 0);
  box(g, w - .16, .32, .02, 'walnut', 0, .52, -d / 2 + .06);
  const low = Math.min(3, screens), top = screens - low;
  for (let i = 0; i < low; i++) monitor(g, (i - (low - 1) / 2) * .56, h, -.2, Math.PI + (i - (low - 1) / 2) * -.3, .54, .32, kinds[i]);
  for (let i = 0; i < top; i++) { box(g, .03, .5, .03, 'metalDark', (i - (top - 1) / 2) * .56, h + .5, -.3); monitor(g, (i - (top - 1) / 2) * .56, h + .38, -.28, Math.PI, .54, .32, kinds[3 + i]); }
  box(g, .44, .014, .14, 'black', 0, h + .007, .14); box(g, .07, .01, .11, 'black', .32, h + .005, .15);
  box(g, w - .1, .012, .012, 'ledCyan', 0, h - .055, d / 2 - .01, false);
  return g;
}
export function whiteboard(p, x, z, rot, w = 2) {
  const g = group(p, x, z, rot); g.userData.wallHang = true; rbox(g, w + .06, 1.16, .04, .01, 'metalSteel', 0, 1.5, 0); box(g, w, 1.1, .01, 'white', 0, 1.5, .022);
  const ink = ['#3a6fd8', '#d84a3a', '#2f9e6a', '#222'];
  for (let i = 0; i < 9; i++) box(g, .25 + (i * 37 % 7) / 10, .02, .004, ink[i % 4], -w / 2 + .35 + (i % 3) * (w / 3.2), 1.85 - Math.floor(i / 3) * .25, .029, false);
  box(g, w * .6, .03, .06, 'metalSteel', 0, .93, .04);
  return g;
}
export function workbench(p, x, z, rot, w = 1.6) {
  const g = group(p, x, z, rot), h = .9;
  rbox(g, w, .05, .7, .01, 'oak', 0, h, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, .05, h, .05, 'metalDark', sx * (w / 2 - .06), h / 2, sz * .28);
  box(g, w - .1, .03, .6, 'metalDark', 0, .25, 0);
  box(g, w, .9, .03, 'metalDark', 0, h + .5, -.34);
  for (let i = 0; i < 6; i++) box(g, .03, .03, .03, i % 2 ? 'ledCyan' : 'ledWarm', -w / 2 + .2 + i * .25, h + .75, -.32, false);
  rbox(g, .32, .12, .24, .02, 'black', -.4, h + .085, 0); box(g, .04, .04, .01, 'ledCyan', -.32, h + .1, .121, false);
  rbox(g, .2, .2, .2, .02, 'metalSteel', .25, h + .125, -.05); monitor(g, .55, h, -.1, Math.PI, .4, .24, 'code');
  return g;
}
// Content studio: backdrop, ring light, camera tripod, acoustic panels
export function studioSet(p, x, z, rot, w = 2.4) {
  const g = group(p, x, z, rot); g.userData.wallHang = true;
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) rbox(g, w / 5 - .04, .5, .05, .015, j % 2 === i % 2 ? '#3d3a44' : '#4a3f52', -w / 2 + (i + .5) * w / 5, .9 + j * .55, 0);
  box(g, w, .03, .04, 'ledWarm', 0, 2.55, .03, false);
  const ring = new T.Mesh(new T.TorusGeometry(.26, .025, 10, 40), mat('lampShade')); ring.position.set(-w / 2 + .2, 1.45, .9); ring.rotation.y = .4; g.add(ring);
  cyl(g, .012, .012, 1.4, 'metalDark', -w / 2 + .2, .72, .9, 8); for (let i = 0; i < 3; i++) { const l = box(g, .02, .02, .35, 'metalDark', -w / 2 + .2 + Math.sin(i * 2.1) * .12, .07, .9 + Math.cos(i * 2.1) * .12); l.rotation.y = i * 2.1; }
  const cam = group(g, .5, 1.3, Math.PI); cam.position.y = 0; rbox(cam, .22, .14, .12, .02, 'black', 0, 1.32, 0); cyl(cam, .045, .05, .14, 'black', 0, 1.32, .12); cam.children.at(-1).rotation.x = Math.PI / 2;
  for (let i = 0; i < 3; i++) { const l = box(cam, .02, 1.25, .02, 'metalDark', Math.sin(i * 2.1) * .14, .62, Math.cos(i * 2.1) * .14); l.rotation.z = Math.sin(i * 2.1) * .12; l.rotation.x = -Math.cos(i * 2.1) * .12; }
  return g;
}
export function serverRow(p, x, z, rot, n = 4) {
  const g = group(p, x, z, rot);
  for (let i = 0; i < n; i++) serverCabinet(g, (i - (n - 1) / 2) * .64, 0, 0);
  box(g, n * .64 + .1, .06, .8, 'metalDark', 0, 2.06, 0); box(g, n * .64, .02, .02, 'ledCyan', 0, 2.1, .36, false);
  box(g, n * .64, .012, .05, 'ledCyan', 0, .012, .62, false);
  return g;
}
export function receptionDesk(p, x, z, rot, w = 2.4) {
  const g = group(p, x, z, rot);
  rbox(g, w, 1.05, .6, .04, 'walnut', 0, .525, 0); rbox(g, w + .1, .05, .72, .02, 'stoneWhite', 0, 1.07, .02);
  box(g, w - .2, .02, .02, 'ledWarm', 0, .08, .31, false);
  box(g, w * .7, .04, .42, 'stoneDark', 0, .74, -.15); monitor(g, -.4, .76, -.15, 0, .46, .28, 'desk');
  for (let i = 0; i < 7; i++) { const bx = -w / 2 + .25 + i * (w - .5) / 6; if (Math.abs(bx) > w * .27) box(g, .02, .9, .01, 'metalBrass', bx, .52, .305, false); }
  plane(g, w * .46, .3, 'screen:brand', 0, .62, .303);
  return g;
}
export function pantryCounter(p, x, z, rot, w = 3) {
  const g = group(p, x, z, rot), h = .92;
  rbox(g, w, h - .04, .6, .01, 'white', 0, (h - .04) / 2, 0); rbox(g, w + .04, .04, .64, .01, 'stoneWhite', 0, h - .02, .02);
  for (let i = 0; i < Math.floor(w / .6); i++) box(g, .012, h - .16, .01, 'metalSteel', -w / 2 + .3 + i * .6, (h - .04) / 2, .302, false);
  box(g, w, 1.0, .35, 'oak', 0, 2.0, -.12); box(g, w, .02, .3, 'ledWarm', 0, 1.49, -.1, false);
  box(g, w, .55, .02, 'stoneWarm', 0, 1.2, -.29);
  // coffee machine
  const cm = group(g, -w / 2 + .45, 0); rbox(cm, .38, .46, .38, .03, 'metalSteel', 0, h + .23, 0); rbox(cm, .3, .1, .05, .01, 'black', 0, h + .38, .18);
  box(cm, .04, .04, .01, 'ledCyan', .08, h + .38, .206, false); cyl(cm, .035, .03, .08, 'white', 0, h + .06, .1); box(cm, .22, .02, .16, 'black', 0, h + .01, .12);
  // kettle, cups, fruit bowl, sink
  cyl(g, .07, .08, .2, 'black', -w / 2 + .95, h + .1, 0); for (let i = 0; i < 3; i++) cyl(g, .035, .03, .08, i % 2 ? 'white' : 'potDark', -w / 2 + 1.2 + i * .1, h + .04, .12, 12);
  box(g, .5, .02, .36, 'metalSteel', w / 2 - .7, h + .002, 0); cyl(g, .012, .012, .28, 'metalSteel', w / 2 - .7, h + .14, -.15, 8);
  const bowl = new T.Mesh(new T.SphereGeometry(.13, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat('white')); bowl.position.set(w / 2 - .25, h + .13, .05); g.add(bowl);
  for (let i = 0; i < 4; i++) { const f = new T.Mesh(new T.SphereGeometry(.045, 10, 8), mat(['#d9462c', '#e8b23a', '#7ab648', '#d9462c'][i])); f.position.set(w / 2 - .3 + (i % 2) * .08, h + .07 + Math.floor(i / 2) * .05, .02 + (i % 3) * .03); g.add(f); }
  return g;
}
export function barStool(p, x, z) {
  const g = group(p, x, z); cyl(g, .19, .2, .02, 'metalDark', 0, .01, 0); cyl(g, .025, .025, .66, 'metalSteel', 0, .34, 0, 10);
  const ring = new T.Mesh(new T.TorusGeometry(.15, .01, 6, 24), mat('metalSteel')); ring.rotation.x = Math.PI / 2; ring.position.y = .28; g.add(ring);
  cyl(g, .18, .17, .07, 'leatherBrown', 0, .7, 0); return g;
}
export function barTable(p, x, z, rot, w = 1.6) {
  const g = group(p, x, z, rot); rbox(g, w, .05, .55, .02, 'oak', 0, 1.02, 0); box(g, .08, 1, .4, 'metalDark', -w / 2 + .25, .5, 0); box(g, .08, 1, .4, 'metalDark', w / 2 - .25, .5, 0);
  return g;
}
export function archiveCabinet(p, x, z, rot, w = 1.6) {
  const g = group(p, x, z, rot); g.userData.wallHang = true; rbox(g, w, 1.1, .45, .01, 'walnut', 0, .55, 0); rbox(g, w + .04, .04, .49, .01, 'stoneDark', 0, 1.12, 0);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) box(g, .1, .015, .01, 'metalBrass', -w / 2 + w / 8 + i * w / 4, .25 + j * .32, .226, false);
  return g;
}

const screenTitles={intel:'情报部',trade:'行情室',dev:'研发部',auto:'自动化研发部',infra:'基础设施',other:'其他部门'};
const dataScreens=new Map();
function drawDataScreen(key,item){
 const ctx=item.ctx,s=screenState();
 ctx.fillStyle='#142438';ctx.fillRect(0,0,512,320);
 ctx.fillStyle='#dbeaff';ctx.font='bold 34px sans-serif';ctx.fillText(item.title,24,56,464);
 const intel=key==='intel';
 const expired=intel&&s.readAt&&Date.now()-s.readAt>150000;
 const status=intel?(expired?'延迟 · 数据已过期':s.status):'未接入';
 ctx.fillStyle='#a5c7ec';ctx.font='25px sans-serif';ctx.fillText(status,24,102,464);
 ctx.fillStyle='#e8eff7';ctx.font='23px sans-serif';
 const lines=intel?(s.lines??[]):['暂无已授权的业务接口'];
 lines.slice(0,3).forEach((line,i)=>ctx.fillText(line,24,147+i*41,464));
 ctx.fillStyle='#a5bdd8';ctx.font='20px sans-serif';
 ctx.fillText(intel&&s.readAt?'读取于 '+new Date(s.readAt).toLocaleTimeString('zh-CN'):'更新时间 —',24,294,464);
 item.texture.needsUpdate=true;
}
let screenRefresh;
subscribeScreenState(()=>{
 // Coalesce updates. Department and command surfaces share a single texture.
 clearTimeout(screenRefresh);
 screenRefresh=setTimeout(()=>{const item=dataScreens.get('intel');if(item)drawDataScreen('intel',item);},matchMedia('(pointer:coarse)').matches?800:150);
});
export function setDataScreen(mesh,key,title=screenTitles[key]){
 const id=title===screenTitles[key]?key:key+':'+title;
 let item=dataScreens.get(id);
 if(!item){
  const canvas=document.createElement('canvas');canvas.width=512*screenScale;canvas.height=320*screenScale;
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=screenAnisotropy;
  item={title,ctx:canvas.getContext('2d'),texture,material:new T.MeshBasicMaterial({map:texture,toneMapped:false})};
  item.ctx.scale(screenScale,screenScale);dataScreens.set(id,item);drawDataScreen(key,item);
 }
 mesh.material=item.material;
}

const terminals=new Map();
let newsWall;
export const intelWallMesh=()=>newsWall;
// The detail dialog displays this same front surface, even while 3D rendering is paused.
export function terminalFront(terminal){
  const item=terminals.get(terminal.room+'/'+terminal.category);
  item.refresh();
  return item.material.map.image;
}

export function setTerminal(mesh,key,room,title,category){
  const id=room+'/'+category;
  let item=terminals.get(id);
  if(!item){
    const canvas=document.createElement('canvas');
    const intelWall=key==='intel'&&!category;
    const panel=mesh.geometry.parameters;
    canvas.width=intelWall?intelWallWidth:category?384:640;
    canvas.height=Math.round(canvas.width*(intelWall?panel.height/panel.width:.54));
    const ctx=canvas.getContext('2d'),texture=new T.CanvasTexture(canvas);
    texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=screenAnisotropy;
    item={material:new T.MeshBasicMaterial({map:texture,toneMapped:false}),last:null,expired:false};
    const ticker=intelWall?createIntelWall(ctx):null;
    item.refresh=()=>{
      const state=screenState(),expired=Boolean(state.readAt&&Date.now()-(state.checkedAt||state.readAt)>150000);
      if(ticker){if(ticker(state,expired))texture.needsUpdate=true;return;}
      if(state.snapshotVersion&&item.last?.snapshotVersion===state.snapshotVersion&&item.last.status===state.status&&expired===item.expired&&Math.floor(state.readAt/60000)===Math.floor(item.last.readAt/60000))return;
      if(item.last && (key!=='intel'||(state===item.last&&expired===item.expired)))return;
      item.last=state;item.expired=expired;
      const data=content(key,category,state),w=canvas.width,h=canvas.height;
      ctx.fillStyle='#142830';ctx.fillRect(0,0,w,h);
      const inset=Math.round(w*.04),width=w-2*inset;
      ctx.fillStyle='#a5d9ce';ctx.font='bold '+Math.round(w*.055)+'px sans-serif';
      ctx.fillText(category||title,inset,h*.15,width);
      ctx.fillStyle='#fff';ctx.font='bold '+Math.round(w*.046)+'px sans-serif';
      // Wrap the first headline/reason instead of truncating it at a single line.
      const chars=Array.from(data.lines[0]||'');
      let end=0;
      while(end<chars.length && ctx.measureText(chars.slice(0,end+1).join('')).width<=width)end++;
      ctx.fillText(chars.slice(0,end).join(''),inset,h*.34,width);
      ctx.fillText(chars.slice(end).join(''),inset,h*.46,width);
      ctx.font=Math.round(w*.038)+'px sans-serif';
      data.lines.slice(1,3).forEach((line,i)=>ctx.fillText(line,inset,h*(.60+i*.12),width));
      ctx.fillStyle='#b9d6cf';ctx.font=Math.round(w*.035)+'px sans-serif';
      ctx.fillText(data.status,inset,h*.86,width);
      if(data.readAt)ctx.fillText('成功同步 '+new Date(data.readAt).toLocaleTimeString('zh-CN'),inset,h*.96,width);
      texture.needsUpdate=true;
    };
    terminals.set(id,item);
  }
  mesh.material=item.material;mesh.userData.noBatch=true;
  const terminal={key,room,title,category};
  if(key==='intel'&&!category)newsWall=mesh;
  if(mesh.userData.deskDisplay){
    // monitor() owns only this device's foot, stand, bezel, back, logo and screen.
    for(const part of mesh.parent.children)part.userData.terminal=terminal;
  }else mesh.userData.terminal=terminal;
  mesh.onBeforeRender=item.refresh;
}
