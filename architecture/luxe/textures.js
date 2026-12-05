// Procedural, offline texture library for the 2F "精装" (luxe) scene.
// Everything is generated on <canvas> at runtime: no downloaded or third-party image assets.
import * as T from 'three';

const cache = new Map();
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function finish(c, { repeat = [1, 1], srgb = true, aniso = 8 } = {}) {
  const t = new T.CanvasTexture(c);
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(...repeat); t.anisotropy = aniso;
  return t;
}
function memo(key, fn) { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); }

// ---- value noise -------------------------------------------------------
function makeNoise(seed) {
  const r = rng(seed), p = new Uint8Array(512), g = new Float32Array(256);
  for (let i = 0; i < 256; i++) { p[i] = i; g[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  const s = t => t * t * (3 - 2 * t);
  const n = (x, y) => {
    const xi = Math.floor(x) & 255, yi = Math.floor(y) & 255, xf = x - Math.floor(x), yf = y - Math.floor(y);
    const a = g[p[p[xi] + yi]], b = g[p[p[xi + 1] + yi]], c = g[p[p[xi] + yi + 1]], d = g[p[p[xi + 1] + yi + 1]];
    const u = s(xf), v = s(yf); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  return (x, y, oct = 5) => { let v = 0, amp = .5, f = 1; for (let i = 0; i < oct; i++) { v += n(x * f, y * f) * amp; amp *= .5; f *= 2; } return v; };
}

// ---- wood planks -------------------------------------------------------
export function woodFloor(kind = 'oak') {
  return memo('wood-' + kind, () => {
    const S = matchMedia('(pointer:coarse)').matches ? 1024 : 2048, c = canvas(S, S), a = c.getContext('2d'), r = rng(kind === 'oak' ? 7 : 19);
    const palettes = {
      oak: [[180,148,110],[194,165,126],[187,156,119],[203,176,138]],
      light: [[202,178,146],[213,192,162],[197,175,143],[208,185,151]],
      walnut: [[143,108,77],[156,118,84],[150,112,80],[165,130,93]],
    };
    const palette = palettes[kind] || palettes.oak;
    // Work in board-relative coordinates so pores and growth rings retain their
    // physical scale on the smaller mobile texture. Clip grain at every joint.
    const boardWidth = S / 20;
    for (let lane = 0; lane < 20; lane++) {
      for (let y = -r() * S * .34; y < S;) {
        const length = S * (.26 + r() * .20);
        const color = palette[Math.floor(r() * palette.length)];
        a.save();
        a.translate(lane * boardWidth, y);
        a.scale(boardWidth, length);
        a.beginPath(); a.rect(0, 0, 1, 1); a.clip();
        a.fillStyle = 'rgb(' + color.join(',') + ')';
        a.fillRect(0, 0, 1, 1);
        const crown = .2 + .6 * r(), crest = .15 + r() * .7;
        for (let i = 0; i < 43; i++) {
          const u = i / 42, distance = u - crown;
          const drift = r() * .023, tone = r();
          a.fillStyle = tone < .56 ? 'rgba(78,48,23,.13)' : 'rgba(255,233,190,.20)';
          a.beginPath();
          const points = [];
          for (let j = 0; j <= 36; j++) {
            const v = j / 36;
            const bow = .26 * Math.exp(-Math.pow((v - crest) * 3.3, 2));
            const x = u + distance * bow + drift * Math.sin(6 * v + u * 2);
            points.push([x,v]);
            if (j === 0) a.moveTo(x,v); else a.lineTo(x,v);
          }
          const thickness = .003 + .008 * tone;
          for (let j = points.length - 1; j >= 0; j--) a.lineTo(points[j][0]+thickness, points[j][1]);
          a.fill();
        }
        a.fillStyle = 'rgba(81,60,40,.22)'; a.fillRect(0,0,.012,1); a.fillRect(0,0,1,.002);
        a.fillStyle = 'rgba(255,244,215,.34)'; a.fillRect(.012,0,.009,1);
        a.restore();
        y += length;
      }
    }
    return c;
  });
}

// Continuous natural veneer for joinery, separate from staggered flooring boards.
export function veneer(kind='oak'){return memo('veneer-'+kind,()=>{const S=1024,c=canvas(S,S),a=c.getContext('2d'),r=rng(73);a.fillStyle=kind==='walnut'?'#bca477':'#c7ae86';a.fillRect(0,0,S,S);for(let i=0;i<1200;i++){const x=r()*S,phase=r()*7;a.strokeStyle=r()<.5?'rgba(88,67,35,.05)':'rgba(255,244,212,.05)';a.lineWidth=.5+r();a.beginPath();for(let y=0;y<=S;y+=12){const px=x+Math.sin(y*.006+phase)*3+Math.sin(y*.03+phase)*.6;y?a.lineTo(px,y):a.moveTo(px,y);}a.stroke();}return c;});}

// ---- marble ------------------------------------------------------------
export function marble(kind='light') {
 return memo('marble-'+kind,()=>{
  const S=1024,c=canvas(S,S),ctx=c.getContext('2d'),image=ctx.createImageData(S,S),r=rng(503);
  const base=kind==='warm'?[219,214,201]:kind==='dark'?[173,175,169]:[226,225,216];
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){const cloud=Math.sin(x*.011+Math.sin(y*.007)*2)*1.6+Math.sin(y*.02+x*.003)*1.2,grain=(r()-.5)*5,i=(y*S+x)*4;
   for(let k=0;k<3;k++)image.data[i+k]=base[k]+cloud+grain;image.data[i+3]=255;
  }ctx.putImageData(image,0,0);ctx.strokeStyle='rgba(130,130,116,.14)';ctx.lineWidth=1;ctx.strokeRect(.5,.5,S-1,S-1);return c;
 });
}

export function fabric(hex = '#8a8478', seed = 5) {
  return memo('fabric-' + hex, () => {
    const S = 256, c = canvas(S, S), a = c.getContext('2d'), r = rng(seed); a.fillStyle = hex; a.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) { a.fillStyle = r() < .5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.07)'; a.fillRect(r() * S, r() * S, 1 + r() * 2, 1); }
    return c;
  });
}

export function rug(kind = 'charcoal') {
  return memo('rug-' + kind, () => {
    const S = 512, c = canvas(S, S), a = c.getContext('2d'), r = rng(23);
    const [bg, line] = kind === 'charcoal' ? ['#3a3c40', '#5a5650'] : ['#c9c0b2', '#a89c8a'];
    a.fillStyle = bg; a.fillRect(0, 0, S, S);
    for (let i = 0; i < 30000; i++) { a.fillStyle = r() < .5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.05)'; a.fillRect(r() * S, r() * S, 1, 1 + r() * 2); }
    a.strokeStyle = line; a.lineWidth = 6; a.strokeRect(22, 22, S - 44, S - 44); a.lineWidth = 2; a.strokeRect(40, 40, S - 80, S - 80);
    return c;
  });
}

// Mountain landscape painting for the CEO office (original procedural art).
export function painting() {
  return memo('painting', () => {
    const W = 768, H = 480, c = canvas(W, H), a = c.getContext('2d'), n = makeNoise(31);
    const sky = a.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#9fb4c4'); sky.addColorStop(.55, '#dfe3e2'); sky.addColorStop(1, '#c9cfd0');
    a.fillStyle = sky; a.fillRect(0, 0, W, H);
    const layers = [['#7d8d9a', .36, 160, 1], ['#56636f', .5, 120, 2], ['#38424c', .64, 90, 3], ['#232a31', .8, 60, 4]];
    for (const [col, base, amp, seed] of layers) {
      a.fillStyle = col; a.beginPath(); a.moveTo(0, H);
      for (let x = 0; x <= W; x += 4) { const y = H * base - (n(x / 260 + seed * 7, seed, 5) - .35) * amp * 2.2; a.lineTo(x, y); }
      a.lineTo(W, H); a.closePath(); a.fill();
      if (seed <= 2) { // snow caps
        a.save(); a.clip(); a.fillStyle = 'rgba(255,255,255,.75)';
        for (let x = 0; x <= W; x += 4) { const y = H * base - (n(x / 260 + seed * 7, seed, 5) - .35) * amp * 2.2; a.fillRect(x, y, 4, Math.max(0, (H * base - y) * .35)); }
        a.restore();
      }
    }
    const mist = a.createLinearGradient(0, H * .5, 0, H); mist.addColorStop(0, 'rgba(255,255,255,0)'); mist.addColorStop(1, 'rgba(230,235,238,.35)'); a.fillStyle = mist; a.fillRect(0, 0, W, H);
    return c;
  });
}

export function books(seed = 1) {
  return memo('books-' + seed, () => {
    const W = 512, H = 128, c = canvas(W, H), a = c.getContext('2d'), r = rng(seed * 97);
    a.fillStyle = '#2b1d14'; a.fillRect(0, 0, W, H);
    const cols = ['#6b2f2a', '#2e4a5c', '#c9b48a', '#3e5240', '#8a6a3c', '#e2dccd', '#22282e', '#7a5a46', '#4b3a5a'];
    let x = 4;
    while (x < W - 10) {
      if (r() < .1) { x += 20 + r() * 30; continue; }
      const w = 8 + r() * 16, h = H * (.62 + r() * .33), col = cols[Math.floor(r() * cols.length)];
      a.fillStyle = col; a.fillRect(x, H - h, w - 1, h);
      a.fillStyle = 'rgba(255,255,255,.12)'; a.fillRect(x + 1, H - h + 8, w - 3, 2); a.fillRect(x + 1, H - 14, w - 3, 2);
      a.fillStyle = 'rgba(0,0,0,.25)'; a.fillRect(x + w - 3, H - h, 2, h);
      x += w;
    }
    return c;
  });
}

export function nightCity() {
  return memo('city', () => {
    const W = 512, H = 512, c = canvas(W, H), a = c.getContext('2d'), r = rng(77);
    const g = a.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0d1a33'); g.addColorStop(.7, '#1d3358'); g.addColorStop(1, '#2a3f63');
    a.fillStyle = g; a.fillRect(0, 0, W, H);
    for (let i = 0; i < 26; i++) {
      const w = 30 + r() * 60, h = 120 + r() * 320, x = r() * W - 20;
      a.fillStyle = `rgb(${12 + r() * 14},${20 + r() * 18},${36 + r() * 22})`; a.fillRect(x, H - h, w, h);
      for (let yy = H - h + 8; yy < H - 6; yy += 10) for (let xx = x + 4; xx < x + w - 4; xx += 8) if (r() < .35) { a.fillStyle = r() < .7 ? 'rgba(255,214,150,.85)' : 'rgba(170,210,255,.8)'; a.fillRect(xx, yy, 4, 5); }
    }
    return c;
  });
}

// ---- data screens ------------------------------------------------------
const CONTINENTS = [
  [[-168, 66], [-140, 70], [-95, 72], [-80, 63], [-60, 55], [-53, 47], [-70, 42], [-80, 30], [-82, 25], [-97, 26], [-97, 20], [-88, 15], [-80, 8], [-83, 9], [-105, 20], [-115, 30], [-125, 40], [-125, 50], [-140, 58], [-165, 55]],
  [[-50, 82], [-25, 82], [-20, 70], [-45, 60], [-55, 70]],
  [[-80, 10], [-60, 10], [-35, -6], [-40, -22], [-55, -35], [-68, -55], [-75, -45], [-72, -20], [-81, -5]],
  [[-10, 36], [-10, 44], [-5, 48], [5, 51], [8, 58], [5, 62], [20, 70], [30, 70], [40, 66], [40, 45], [28, 41], [20, 40], [12, 44], [5, 43]],
  [[-17, 15], [-17, 21], [-10, 30], [-5, 36], [10, 37], [32, 31], [35, 28], [43, 12], [51, 12], [40, -5], [40, -15], [35, -25], [20, -35], [15, -28], [12, -15], [9, -1], [5, 5], [-8, 4]],
  [[40, 66], [60, 70], [80, 73], [110, 76], [140, 72], [170, 68], [178, 65], [160, 60], [142, 52], [135, 43], [122, 40], [122, 30], [110, 20], [106, 10], [100, 13], [98, 8], [92, 20], [80, 10], [73, 20], [66, 25], [57, 25], [50, 30], [44, 13], [35, 30], [28, 41], [40, 45]],
  [[114, -22], [122, -18], [131, -12], [137, -12], [142, -10], [146, -19], [153, -27], [150, -37], [140, -38], [132, -32], [115, -34]],
  [[95, 5], [105, -6], [115, -8], [120, -9], [125, -3], [110, 2]], [[130, 31], [136, 35], [141, 41], [142, 44], [139, 38], [132, 33]], [[-5, 50], [1, 51], [-2, 57], [-6, 58], [-5, 54]],
];
function screenBase(a, W, H, title) {
  const g = a.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#061632'); g.addColorStop(1, '#0a2350'); a.fillStyle = g; a.fillRect(0, 0, W, H);
  a.strokeStyle = 'rgba(80,160,255,.12)'; a.lineWidth = 1;
  for (let x = 0; x < W; x += 32) { a.beginPath(); a.moveTo(x, 0); a.lineTo(x, H); a.stroke(); }
  for (let y = 0; y < H; y += 32) { a.beginPath(); a.moveTo(0, y); a.lineTo(W, y); a.stroke(); }
  a.fillStyle = '#7fc4ff'; a.font = 'bold 22px sans-serif'; a.fillText(title, 22, 34);
  a.fillStyle = 'rgba(120,190,255,.5)'; a.fillRect(22, 44, 120, 2);
}
export function screen(kind = 'map') {
  return memo('screen-' + kind, () => {
    const W = 1024, H = 576, c = canvas(W, H), a = c.getContext('2d'), r = rng(kind.length * 13 + kind.charCodeAt(0));
    if (kind === 'map') {
      screenBase(a, W, H, '全球业务态势 · 演示');
      const px = lon => 40 + (lon + 180) / 360 * (W - 80), py = lat => 70 + (90 - lat) / 180 * (H - 100);
      const path = new Path2D(); for (const poly of CONTINENTS) { poly.forEach(([lo, la], i) => i ? path.lineTo(px(lo), py(la)) : path.moveTo(px(lo), py(la))); path.closePath(); }
      a.fillStyle = 'rgba(40,120,255,.18)'; a.fill(path);
      for (let y = 70; y < H - 20; y += 7) for (let x = 40; x < W - 40; x += 7) if (a.isPointInPath(path, x, y)) { a.fillStyle = r() < .06 ? '#bfe6ff' : 'rgba(90,170,255,.85)'; a.fillRect(x, y, 4, 4); }
      const hubs = [[-74, 40], [0, 51], [116, 40], [121, 31], [139, 35], [103, 1], [55, 25], [-46, -23], [151, -34]];
      a.lineWidth = 2;
      for (let i = 0; i < hubs.length; i++) for (let j = i + 1; j < hubs.length; j += 3) {
        const [x1, y1] = [px(hubs[i][0]), py(hubs[i][1])], [x2, y2] = [px(hubs[j][0]), py(hubs[j][1])];
        a.strokeStyle = 'rgba(120,220,255,.55)'; a.beginPath(); a.moveTo(x1, y1); a.quadraticCurveTo((x1 + x2) / 2, Math.min(y1, y2) - 60, x2, y2); a.stroke();
      }
      for (const [lo, la] of hubs) { a.fillStyle = '#ffffff'; a.beginPath(); a.arc(px(lo), py(la), 5, 0, 7); a.fill(); a.strokeStyle = 'rgba(140,220,255,.6)'; a.beginPath(); a.arc(px(lo), py(la), 12, 0, 7); a.stroke(); }
    } else if (kind === 'line' || kind === 'line2') {
      screenBase(a, W, H, kind === 'line' ? '核心指标趋势 · 演示' : '资金曲线 · 模拟');
      for (let s = 0; s < 3; s++) {
        a.strokeStyle = ['#4fd1ff', '#7f8cff', '#38f0c0'][s]; a.lineWidth = 3; a.beginPath();
        let v = 300 + s * 60;
        for (let x = 40; x < W - 30; x += 12) { v += (r() - .48 - s * .01) * 26; v = Math.max(120, Math.min(H - 60, v)); x === 40 ? a.moveTo(x, v) : a.lineTo(x, v); }
        a.stroke();
      }
      const g = a.createLinearGradient(0, 200, 0, H); g.addColorStop(0, 'rgba(79,209,255,.25)'); g.addColorStop(1, 'rgba(79,209,255,0)'); a.fillStyle = g; a.fillRect(40, H - 120, W - 70, 100);
      a.fillStyle = '#d6ecff'; a.font = 'bold 54px sans-serif'; a.fillText(kind === 'line' ? '98.6%' : '+12.4%', W - 260, 110);
    } else if (kind === 'bars') {
      screenBase(a, W, H, '部门产出 · 演示');
      for (let i = 0; i < 18; i++) { const h = 80 + r() * 320, x = 60 + i * 52; const g = a.createLinearGradient(0, H - 40 - h, 0, H - 40); g.addColorStop(0, '#6fd8ff'); g.addColorStop(1, '#1d5bd8'); a.fillStyle = g; a.fillRect(x, H - 40 - h, 30, h); }
      a.fillStyle = '#d6ecff'; a.font = 'bold 44px sans-serif'; a.fillText('1,284', W - 220, 100);
    } else if (kind === 'kpi') {
      screenBase(a, W, H, '总部运营看板 · 演示');
      const labels = ['在线成员', '执行任务', '系统健康', '告警'];
      for (let i = 0; i < 4; i++) {
        const x = 40 + (i % 2) * 490, y = 80 + Math.floor(i / 2) * 240;
        a.strokeStyle = 'rgba(100,180,255,.4)'; a.strokeRect(x, y, 450, 210);
        a.fillStyle = '#86b9e6'; a.font = '24px sans-serif'; a.fillText(labels[i], x + 20, y + 40);
        a.fillStyle = '#e6f4ff'; a.font = 'bold 72px sans-serif'; a.fillText(['10', '6', '99%', '0'][i], x + 20, y + 130);
        a.strokeStyle = '#3fc8ff'; a.lineWidth = 12; a.beginPath(); a.arc(x + 360, y + 110, 60, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (.4 + r() * .55)); a.stroke(); a.lineWidth = 1;
      }
    } else if (kind === 'candles') {
      screenBase(a, W, H, '市场行情 · 模拟');
      let v = 300;
      for (let i = 0; i < 40; i++) { const o = v, cl = v + (r() - .5) * 50, hi = Math.min(o, cl) - r() * 25, lo = Math.max(o, cl) + r() * 25, x = 40 + i * 24, up = cl < o; a.strokeStyle = a.fillStyle = up ? '#38f0c0' : '#ff6b8a'; a.beginPath(); a.moveTo(x + 7, hi); a.lineTo(x + 7, lo); a.stroke(); a.fillRect(x, Math.min(o, cl), 14, Math.max(3, Math.abs(cl - o))); v = Math.max(140, Math.min(H - 80, cl)); }
    } else if (kind === 'code') {
      a.fillStyle = '#0d1420'; a.fillRect(0, 0, W, H); a.fillStyle = '#16202e'; a.fillRect(0, 0, 180, H); a.fillStyle = '#1c2838'; a.fillRect(0, 0, W, 34);
      const cols = ['#7fd1ff', '#c792ea', '#c3e88d', '#ffcb6b', '#f78c6c', '#89ddff'];
      for (let i = 0; i < 18; i++) { a.fillStyle = 'rgba(255,255,255,.18)'; a.fillRect(196, 50 + i * 28, 22, 12); let x = 230 + (i % 5) * 26 * (r() < .5 ? 1 : 0); for (let k = 0; k < 2 + r() * 4; k++) { const w = 40 + r() * 160; a.fillStyle = cols[(i + k) % cols.length]; a.fillRect(x, 50 + i * 28, w, 12); x += w + 14; } }
      for (let i = 0; i < 12; i++) { a.fillStyle = 'rgba(160,190,220,.35)'; a.fillRect(20, 54 + i * 30, 60 + r() * 90, 10); }
    } else if (kind === 'news') {
      screenBase(a, W, H, '情报汇总 · 演示');
      for (let i = 0; i < 6; i++) { const y = 70 + i * 82; a.fillStyle = 'rgba(80,150,255,.14)'; a.fillRect(30, y, W - 60, 70); a.fillStyle = ['#ff6b8a', '#38f0c0', '#ffcb6b'][i % 3]; a.fillRect(30, y, 8, 70); a.fillStyle = '#d6ecff'; a.fillRect(56, y + 14, 260 + r() * 400, 16); a.fillStyle = 'rgba(160,200,255,.5)'; a.fillRect(56, y + 42, 400 + r() * 300, 10); }
    } else if (kind === 'video') {
      a.fillStyle = '#111317'; a.fillRect(0, 0, W, H); const g = a.createLinearGradient(0, 0, W, 0); g.addColorStop(0, '#f0a35e'); g.addColorStop(1, '#7a5cff'); a.fillStyle = g; a.fillRect(40, 30, W * .62, H * .55);
      a.fillStyle = 'rgba(255,255,255,.85)'; a.beginPath(); a.moveTo(W * .3, H * .2); a.lineTo(W * .3, H * .44); a.lineTo(W * .38, H * .32); a.fill();
      for (let t = 0; t < 4; t++) for (let i = 0; i < 26; i++) { a.fillStyle = ['#5fb6ff', '#ff8fb1', '#7ee0a8', '#ffd36b'][t]; a.fillRect(40 + i * 36 + (r() * 10), H * .64 + t * 44, 20 + r() * 30, 30); }
      a.fillStyle = '#ff4d5e'; a.fillRect(W * .45, H * .6, 3, H * .38);
      a.fillStyle = '#20242b'; a.fillRect(W * .68, 30, W * .29, H * .55); for (let i = 0; i < 6; i++) { a.fillStyle = 'rgba(255,255,255,.25)'; a.fillRect(W * .7, 50 + i * 46, W * .25 * (.4 + r() * .6), 18); }
    } else if (kind === 'ops') {
      screenBase(a, W, H, '机房监控 · 演示');
      for (let i = 0; i < 8; i++) { const x = 40 + (i % 4) * 240, y = 80 + Math.floor(i / 4) * 230; a.strokeStyle = 'rgba(100,180,255,.4)'; a.strokeRect(x, y, 210, 200); a.fillStyle = '#86b9e6'; a.font = '20px sans-serif'; a.fillText('节点 ' + (i + 1), x + 14, y + 32); const v = .3 + r() * .65; a.fillStyle = v > .85 ? '#ff6b8a' : '#38f0c0'; a.fillRect(x + 14, y + 150, 180 * v, 18); a.fillStyle = '#e6f4ff'; a.font = 'bold 46px sans-serif'; a.fillText(Math.round(v * 100) + '%', x + 14, y + 110); }
    } else if (kind === 'vps') {
      a.fillStyle = '#10151c'; a.fillRect(0, 0, W, H); a.fillStyle = '#1b2430'; a.fillRect(0, 0, W, 70);
      a.fillStyle = '#c9d6e2'; a.font = 'bold 40px sans-serif'; a.fillText('矿工部 · 存储节点 VPS', 36, 50);
      a.fillStyle = '#e0a040'; a.beginPath(); a.arc(70, 190, 26, 0, Math.PI * 2); a.fill();
      a.fillStyle = '#f2c27a'; a.font = 'bold 92px sans-serif'; a.fillText('未连接', 120, 222);
      a.fillStyle = '#7f8b98'; a.font = '30px sans-serif'; a.fillText('尚未配置真实 VPS', 40, 320); a.fillText('主机 —   端口 —   延迟 —', 40, 372);
      for (let i = 0; i < 4; i++) { a.fillStyle = 'rgba(140,160,180,.18)'; a.fillRect(40 + i * 240, 420, 210, 60); }
    } else if (kind === 'archive') {
      a.fillStyle = '#17130f'; a.fillRect(0, 0, W, H); a.fillStyle = '#c9a56a'; a.font = 'bold 54px sans-serif'; a.fillText('档案目录', 40, 80);
      const items = ['2F 精装版验收', '房间编辑与扩建', '人物模型与寻路', '实时状态接口', '1F 精装版', '玻璃隔断优化', '历史布局备份', '02 商务样板'];
      a.font = '30px sans-serif'; items.forEach((t, i) => { a.fillStyle = i % 2 ? 'rgba(201,165,106,.10)' : 'rgba(201,165,106,.18)'; a.fillRect(30, 120 + i * 62, W - 60, 54); a.fillStyle = '#e8dcc6'; a.fillText('▤  ' + t, 50, 157 + i * 62); });
    } else if (kind === 'brand') {
      a.fillStyle = '#16181c'; a.fillRect(0, 0, W, H); a.fillStyle = '#c9a56a'; a.font = 'bold 120px sans-serif'; a.textAlign = 'center'; a.fillText('LASERPEN', W / 2, H / 2 + 10); a.font = '40px sans-serif'; a.fillStyle = '#e8dcc6'; a.fillText('AI 总部 · 欢迎光临', W / 2, H / 2 + 90); a.textAlign = 'left';
    } else { // small desk monitor UI
      const g = a.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0c2a5a'); g.addColorStop(1, '#123e7a'); a.fillStyle = g; a.fillRect(0, 0, W, H);
      a.fillStyle = 'rgba(255,255,255,.85)'; a.fillRect(0, 0, W, 40);
      for (let i = 0; i < 6; i++) { a.fillStyle = `rgba(140,200,255,${.25 + r() * .4})`; a.fillRect(40, 80 + i * 70, 300 + r() * 500, 26); }
      a.strokeStyle = '#5fe0ff'; a.lineWidth = 5; a.beginPath(); for (let x = 600; x < W - 40; x += 20) a.lineTo(x, 400 - Math.sin(x / 50) * 60 - r() * 30); a.stroke();
    }
    return c;
  });
}

export function tex(kind, arg, opts) {
  const key = 'tex:' + kind + ':' + arg + ':' + JSON.stringify(opts || {});
  return memo(key, () => {
    const src = { veneer, wood: woodFloor, marble, fabric, rug, painting, books, city: nightCity, screen }[kind](arg);
    return finish(src, opts);
  });
}

// Shared, linear-data microsurfaces. Small textures provide relief without another render pass.
export function microSurface(kind){return memo('micro-'+kind,()=>{const S=256,c=canvas(S,S),a=c.getContext('2d'),im=a.createImageData(S,S),r=rng(317);for(let y=0;y<S;y++)for(let x=0;x<S;x++){let n=185+(r()-.5)*28;if(kind==='fabric')n=180+((x%4<2) !== (y%4<2)?24:-24)+(r()-.5)*8;if(kind==='wood')n=195+Math.sin(x*.3+Math.sin(y*.02))*12+(r()-.5)*16;if(kind==='leaf')n=170+Math.cos((x-S/2)*.09)*22+(r()-.5)*6;const i=(y*S+x)*4;im.data[i]=im.data[i+1]=im.data[i+2]=n;im.data[i+3]=255;}a.putImageData(im,0,0);return finish(c,{srgb:false,repeat:kind==='fabric'?[4,4]:[1,1]});});}
