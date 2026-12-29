import * as THREE from 'three';
import { canvas, tex, noiseField, normalMap, heightOf, rng, patch } from './core.js';

const N = 1024, BAY = N / 8;
// Each facade is drawn into 4 layers: albedo, height (-> normal), rough/metal, night-lit windows.
function facade(kind, seed) {
  const r = rng(seed), [cA, a] = canvas(N, N), [cH, h] = canvas(N, N), [cR, o] = canvas(N / 2, N / 2), [cE, e] = canvas(N / 2, N / 2); o.scale(.5, .5); e.scale(.5, .5);
  const F = (x, y, w, hh, col, ht, rough, metal = 0) => { a.fillStyle = col; a.fillRect(x, y, w, hh); if (ht != null) { h.fillStyle = `rgb(${ht},${ht},${ht})`; h.fillRect(x, y, w, hh); } if (rough != null) { o.fillStyle = `rgb(0,${rough * 255 | 0},${metal * 255 | 0})`; o.fillRect(x, y, w, hh); } };
  const wallC = ['#c9ccd0', '#8b8f94', '#ddd6c8', '#e3d9c8', '#cdbfa8', '#c3c6c9'][kind]; F(0, 0, N, N, wallC, 150, .85); e.fillStyle = '#000'; e.fillRect(0, 0, N, N);
  const lit = (x, y, w, hh, p) => { if (r() > p) return; const c = ['#ffd9a0', '#ffe9c9', '#dbe9ff', '#ffc77a', '#f3f7ff'][r() * 5 | 0]; e.globalAlpha = .22 + r() * .4; e.fillStyle = c; e.fillRect(x, y, w, hh); e.globalAlpha = 1; e.fillStyle = 'rgba(0,0,0,.45)'; if (r() < .5) e.fillRect(x, y, w, hh * (.2 + r() * .4)); if (r() < .4) e.fillRect(x + r() * w * .6, y + hh * .5, w * .3, hh * .5); };
  const glass = (x, y, w, hh, tint, p = .4) => { const g = a.createLinearGradient(x, y, x + w * .5, y + hh); g.addColorStop(0, tint[0]); g.addColorStop(1, tint[1]); a.fillStyle = g; a.fillRect(x, y, w, hh); h.fillStyle = 'rgb(70,70,70)'; h.fillRect(x, y, w, hh); o.fillStyle = 'rgb(0,20,120)'; o.fillRect(x, y, w, hh); lit(x, y, w, hh, p); };
  for (let f = 0; f < 8; f++) for (let b = 0; b < 8; b++) {
    const x = b * BAY, y = f * BAY;
    if (kind === 0 || kind === 1) { // curtain wall
      const t = kind ? ['#4a4338', '#22201c'] : ['#5d7f98', '#1d3547']; for (let k = 0; k < 2; k++) glass(x + k * 64 + 2, y + 34, 60, 92, r() < .15 ? [t[0], t[0]] : t, .42);
      F(x, y, BAY, 32, kind ? '#3c3a37' : '#5f7484', 110, .25, .4); F(x, y + 31, BAY, 3, '#b9bec2', 220, .35, .7); for (let k = 0; k < 2; k++) F(x + k * 64 - 2, y, 4, BAY, '#aeb4b9', 230, .35, .7);
    } else if (kind === 2) { // office slab with chajja sunshade
      F(x, y + 116, BAY, 12, '#b7b0a2', 210, .9); glass(x + 14, y + 36, 100, 68, ['#53636b', '#20292e'], .45); F(x + 62, y + 36, 4, 68, '#8a8c8c', 170, .5, .4); F(x + 14, y + 68, 100, 3, '#8a8c8c', 170, .5, .4); F(x + 6, y + 24, 116, 9, '#efe9db', 255, .85); a.fillStyle = 'rgba(0,0,0,.3)'; a.fillRect(x + 8, y + 33, 112, 8);
      if (r() < .35) { F(x + 82, y + 84, 30, 22, '#d9dad8', 250, .6); a.fillStyle = '#666'; a.beginPath(); a.arc(x + 94, y + 95, 8, 0, 7); a.fill(); }
    } else if (kind === 3) { // apartments: balconies and grilles
      if ((b + 1) % 4 < 2) { F(x + 4, y + 20, 120, 98, '#a59c8c', 40, .9); glass(x + 30, y + 30, 60, 86, ['#3e4a50', '#1c2226'], .5); F(x, y + 84, BAY, 40, '#ece3d2', 235, .85); for (let k = 0; k < 9; k++) F(x + 6 + k * 14, y + 60, 3, 26, '#4c4a47', 200, .5, .5); F(x, y + 58, BAY, 4, '#4c4a47', 220, .5, .5); if (r() < .4) { a.fillStyle = ['#b5443c', '#3f6fa8', '#d6b04a', '#5a8a55'][r() * 4 | 0]; a.fillRect(x + 20 + r() * 50, y + 62, 22, 30); } }
      else { glass(x + 34, y + 40, 60, 56, ['#4a565c', '#1e2529'], .5); for (let k = 0; k < 5; k++) F(x + 38 + k * 12, y + 40, 2, 56, '#d8d2c4', 140, .6); F(x + 26, y + 26, 76, 8, '#d0c6b4', 255, .85); F(x + 28, y + 97, 72, 6, '#d0c6b4', 230, .85); }
    } else if (kind === 4) { // older bungalow / stone arcade
      F(x, y, BAY, 10, '#e9dfcb', 235, .85); F(x, y + 10, BAY, 4, '#a5977f', 120, .9); F(x + 2, y + 14, 14, 114, '#e6dac3', 230, .85); a.fillStyle = '#efe7d6'; a.beginPath(); a.arc(x + 70, y + 56, 40, Math.PI, 0); a.fill(); F(x + 30, y + 56, 80, 62, '#efe7d6', 200, .85);
      glass(x + 38, y + 56, 64, 58, ['#4d4034', '#211a14'], .5); a.fillStyle = '#3a3027'; a.beginPath(); a.arc(x + 70, y + 56, 32, Math.PI, 0); a.fill(); F(x + 68, y + 28, 4, 88, '#6b4a30', 170, .7); F(x + 38, y + 80, 64, 3, '#6b4a30', 170, .7);
    } else { // ACP panels with ribbon glazing
      F(x + 1, y + 1, BAY - 2, 50, r() < .5 ? '#c7cbd0' : '#bfc3c8', 190, .35, .5); F(x, y + 51, BAY, 77, '#333', 60, .5); glass(x + 2, y + 54, 60, 70, ['#6b8390', '#1f2f38'], .4); glass(x + 66, y + 54, 60, 70, ['#6b8390', '#1f2f38'], .4);
    }
  }
  if (kind >= 2) { const n = noiseField(256, 4, 4, seed), [cn, gn] = canvas(256, 256), im = gn.createImageData(256, 256); n.forEach((v, i) => { im.data[i * 4 + 3] = Math.max(0, v - .42) * 190; }); gn.putImageData(im, 0, 0); a.drawImage(cn, 0, 0, N, N); for (let i = 0; i < 90; i++) { const x = r() * N, y = r() * N, g = a.createLinearGradient(0, y, 0, y + 110); g.addColorStop(0, 'rgba(40,34,26,.22)'); g.addColorStop(1, 'rgba(40,34,26,0)'); a.fillStyle = g; a.fillRect(x, y, 3 + r() * 9, 110); } }
  const [hs, hg] = canvas(512, 512); hg.drawImage(cH, 0, 0, 512, 512);
  return { map: tex(cA), normalMap: normalMap(heightOf(hs), 512, 512, 2.4), orm: tex(cR, false), emissiveMap: tex(cE) };
}

// eight ground-floor shopfronts in one strip
function shops() {
  const W = 2048, H = 256, r = rng(77), [cA, a] = canvas(W, H), [cE, e] = canvas(W, H), [cR, o] = canvas(W, H); e.fillStyle = '#000'; e.fillRect(0, 0, W, H); o.fillStyle = 'rgb(0,200,0)'; o.fillRect(0, 0, W, H);
  for (let i = 0; i < 8; i++) {
    const x = i * 256, wall = ['#b9ab95', '#8e8a85', '#d8cfbd', '#6e5a49', '#c9c4ba', '#4b4f55', '#cdb48f', '#a7a39c'][i]; a.fillStyle = wall; a.fillRect(x, 0, 256, H);
    if (i === 3 || i === 7) { a.fillStyle = i === 3 ? '#5b7b94' : '#8b9297'; a.fillRect(x + 14, 60, 228, 190); for (let y = 60; y < 250; y += 7) { a.fillStyle = 'rgba(0,0,0,.22)'; a.fillRect(x + 14, y, 228, 2); a.fillStyle = 'rgba(255,255,255,.12)'; a.fillRect(x + 14, y + 3, 228, 2); } a.fillStyle = 'rgba(255,255,255,.75)'; a.font = 'bold 20px sans-serif'; a.fillText('ಬಾಡಿಗೆಗೆ TO LET', x + 46, 160); continue; }
    const warm = ['#ffdca8', '#fff1d8', '#e9f2ff'][i % 3], g = a.createLinearGradient(0, 60, 0, 250); g.addColorStop(0, '#6d604c'); g.addColorStop(1, '#2b2620'); a.fillStyle = g; a.fillRect(x + 12, 58, 232, 192); e.fillStyle = warm; e.globalAlpha = .75; e.fillRect(x + 12, 58, 232, 192); e.globalAlpha = 1; o.fillStyle = 'rgb(0,25,60)'; o.fillRect(x + 12, 58, 232, 192);
    for (let s = 0; s < 3; s++) for (let k = 0; k < 13; k++) { const c = `hsl(${r() < .6 ? 15 + r() * 40 : r() * 360},${12 + r() * 32}%,${24 + r() * 34}%)`, w = 8 + r() * 9, hh = 18 + r() * 24, px = x + 18 + k * 17, py = 122 + s * 44 - hh; for (const q of [a, e]) { q.globalAlpha = q === e ? .4 : 1; q.fillStyle = c; q.fillRect(px, py, w, hh); q.globalAlpha = 1; } }
    if (i % 2) for (let k = 0; k < 2; k++) for (const q of [a, e]) { q.fillStyle = q === a ? '#2a211b' : '#30261d'; q.beginPath(); q.arc(x + 70 + k * 60, 140, 11, 0, 7); q.fill(); q.fillStyle = `hsl(${r() * 360},50%,${q === a ? 40 : 30}%)`; q.fillRect(x + 52 + k * 60, 152, 36, 96); }
    for (const q of [a, e]) { q.fillStyle = q === a ? '#8f9498' : '#0a0a0a'; for (const px of [12, 88, 164, 240]) q.fillRect(x + px, 58, 5, 192); q.fillRect(x + 12, 58, 232, 5); q.fillRect(x + 168, 66, 70, 3); }
    a.fillStyle = 'rgba(0,0,0,.35)'; a.fillRect(x, 246, 256, 10);
  }
  return { map: tex(cA), emissiveMap: tex(cE), orm: tex(cR, false) };
}

export function facadeMaterials() {
  const mk = (t, key, night) => patch(new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap || null, roughnessMap: t.orm, metalnessMap: t.orm, roughness: 1, metalness: 1, emissiveMap: t.emissiveMap, emissive: 0xffffff, vertexColors: true, envMapIntensity: 1 }), {
    key: 'fac' + key,
    // vary which windows are lit per building and darken the base of walls (contact shading)
    color: 'diffuseColor.rgb*=mix(.55,1.,smoothstep(-.5,5.,vWP.y));',
    emissive: `totalEmissiveRadiance*=uNight*${night.toFixed(1)}*(.35+.9*h21(floor(vWP.xz/9.)+floor(vWP.y/3.4)));`,
  });
  const out = [0, 1, 2, 3, 4, 5].map(k => mk(facade(k, 40 + k), k, 1.7)); out.push(mk(shops(), 'shop', 1.9)); return out;
}
