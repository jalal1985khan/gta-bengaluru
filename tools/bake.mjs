// Turns raw OpenStreetMap data into game-ready city geometry (public/data/city.json).
import fs from 'fs';
import ClipperLib from 'clipper-lib';
import { ShapeUtils, Vector2 } from 'three';
const C = ClipperLib, S = 100;
const els = JSON.parse(fs.readFileSync('data-raw/osm.json')).elements;
const lon0 = 77.6085, lat0 = 12.9738, kx = 111320 * Math.cos(lat0 * Math.PI / 180), kz = 110574;
const P = g => [(g.lon - lon0) * kx, -(g.lat - lat0) * kz];
const B = { x0: -1300, x1: 1420, z0: -740, z1: 900 };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const r2 = v => Math.round(v * 100) / 100;

// ---------- clipper helpers
const toC = p => p.map(([x, z]) => ({ X: Math.round(x * S), Y: Math.round(z * S) }));
const fromC = p => p.map(q => [q.X / S, q.Y / S]);
const { ctUnion, ctDifference, ctIntersection } = C.ClipType, { ptSubject, ptClip } = C.PolyType, NZ = C.PolyFillType.pftNonZero;
function op(type, subj, clip = []) { const c = new C.Clipper(), out = new C.Paths(); c.AddPaths(subj, ptSubject, true); if (clip.length) c.AddPaths(clip, ptClip, true); c.Execute(type, out, NZ, NZ); return out; }
function opTree(type, subj, clip) { const c = new C.Clipper(), t = new C.PolyTree(); c.AddPaths(subj, ptSubject, true); c.AddPaths(clip, ptClip, true); c.Execute(type, t, NZ, NZ); return C.JS.PolyTreeToExPolygons(t); }
function offset(paths, d, end = C.EndType.etClosedPolygon) { const o = new C.ClipperOffset(2, 0.08 * S), out = new C.Paths(); o.AddPaths(paths, C.JoinType.jtRound, end); o.Execute(out, d * S); return out; }
const orient = p => { if (!C.Clipper.Orientation(p)) p.reverse(); return p; };
const rect = (x0, z0, x1, z1) => toC([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
const bounds = rect(B.x0, B.z0, B.x1, B.z1);
const inB = ([x, z], m = 0) => x > B.x0 - m && x < B.x1 + m && z > B.z0 - m && z < B.z1 + m;

// ---------- roads
const W = { primary: 10, secondary: 9, tertiary: 8, unclassified: 7, residential: 6.4, living_street: 5.4, primary_link: 7, secondary_link: 7, tertiary_link: 6.5 };
const RANK = { primary: 4, primary_link: 3, secondary: 4, secondary_link: 3, tertiary: 3, tertiary_link: 2, unclassified: 2, residential: 1, living_street: 1 };
const ways = els.filter(e => e.type === 'way' && W[e.tags?.highway] && !e.tags.tunnel && !e.tags.bridge && !(+e.tags.layer) && e.tags.area !== 'yes' && e.geometry.some(g => inB(P(g))));
const use = new Map();
ways.forEach(w => w.nodes.forEach((n, i) => use.set(n, (use.get(n) || 0) + (i === 0 || i === w.nodes.length - 1 ? 1 : 2))));
const nodeIx = new Map(), nodes = [], edges = [];
const signals = new Set(els.filter(e => e.type === 'node' && e.tags?.highway === 'traffic_signals').map(e => e.id));
const node = (id, p) => { if (!nodeIx.has(id)) { nodeIx.set(id, nodes.length); nodes.push({ p: p.map(r2), e: [], s: signals.has(id) ? 1 : 0 }); } return nodeIx.get(id); };
for (const w of ways) {
  const t = w.tags, hw = t.highway; let ow = t.oneway === 'yes' || t.oneway === '-1' || t.junction === 'roundabout' ? 1 : 0;
  let ids = w.nodes.slice(), g = w.geometry.map(P); if (t.oneway === '-1') { ids.reverse(); g.reverse(); }
  let lanes = +t.lanes || (RANK[hw] >= 4 ? (ow ? 3 : 4) : RANK[hw] >= 2 ? 2 : (ow ? 1 : 2));
  let width = Math.max(+t.lanes ? lanes * 3.25 + 0.8 : W[hw], RANK[hw] >= 4 ? 7.6 : 5.4);
  if (/Mahatma Gandhi/.test(t.name || '')) { lanes = Math.max(lanes, 3); width = Math.max(width, 11); }
  let s = 0;
  for (let i = 1; i < ids.length; i++) if (i === ids.length - 1 || use.get(ids[i]) > 2 || signals.has(ids[i])) {
    const pts = g.slice(s, i + 1);
    if (pts.every(p => inB(p, 40))) {
      const a = node(ids[s], pts[0]), b = node(ids[i], pts.at(-1));
      const e = { a, b, w: r2(width), n: t.name || '', kn: t['name:kn'] || '', o: ow, l: lanes, r: RANK[hw], p: pts.map(p => p.map(r2)) };
      nodes[a].e.push(edges.length); nodes[b].e.push(edges.length); edges.push(e);
    }
    s = i;
  }
}
let raw = []; for (const e of edges) raw.push(...offset([toC(e.p)], e.w / 2, C.EndType.etOpenRound));
let road = offset(offset(op(ctUnion, raw), 0.9), -0.9);
road = C.Clipper.CleanPolygons(road, 6).filter(p => p.length > 2);
road = road.filter(p => Math.abs(C.Clipper.Area(p)) / S / S > 7);      // drop sliver islands
// ---------- viaduct: average the two tracks
const tracks = els.filter(e => e.type === 'way' && e.tags?.railway === 'subway' && !e.tags.tunnel).map(e => e.geometry.map(P));
const segD = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); const q = [a[0] + dx * t, a[1] + dz * t]; return [Math.hypot(p[0] - q[0], p[1] - q[1]), q]; };
const ends = [[1975, -298], [923, 89], [-239, -202], [-754, -378], [-820, -555]]; let line = [];
for (let i = 0; i < 4; i++) { const t = tracks.find(t => Math.hypot(t[0][0] - ends[i][0], t[0][1] - ends[i][1]) < 3 && Math.hypot(t.at(-1)[0] - ends[i + 1][0], t.at(-1)[1] - ends[i + 1][1]) < 3); if (!t) throw 'track ' + i; line.push(...(i ? t.slice(1) : t)); }
line = line.map(p => { let best = [6, null]; for (const t of tracks) for (let i = 1; i < t.length; i++) { const d = segD(p, t[i - 1], t[i]); if (d[0] > 1.5 && d[0] < best[0]) best = d; } return best[1] ? [(p[0] + best[1][0]) / 2, (p[1] + best[1][1]) / 2] : [p[0] + .8, p[1] + 2]; });
const resample = (l, st) => { const o = [l[0]]; let acc = 0; for (let i = 1; i < l.length; i++) { const [a, b] = [l[i - 1], l[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); let d = st - acc; while (d <= L) { o.push([a[0] + (b[0] - a[0]) * d / L, a[1] + (b[1] - a[1]) * d / L]); d += st; } acc = L - (d - st); } return o; };
line = resample(line, 4).filter(p => inB(p, 60)).map(p => p.map(r2));
const viaBuf = offset([toC(line)], 6.5, C.EndType.etOpenButt);
const lineD = (x, z) => { let m = 1e9; for (const p of line) m = Math.min(m, Math.hypot(p[0] - x, p[1] - z)); return m; };

// median island under the viaduct, open at junctions
const MGE = edges.filter(e => /Mahatma Gandhi/.test(e.n)), cross = nodes.filter(n => n.e.some(i => !/Mahatma Gandhi/.test(edges[i].n) && edges[i].r >= 2) && n.e.some(i => /Mahatma Gandhi/.test(edges[i].n))).map(n => n.p);
{ let cur = [], runs = []; for (const p of line) { const okp = p[0] > -640 && p[0] < 1180 && cross.every(c => Math.hypot(c[0] - p[0], c[1] - p[1]) > 17); if (okp) cur.push(p); else { if (cur.length > 2) runs.push(cur); cur = []; } } if (cur.length > 2) runs.push(cur);
  const islands = []; runs.forEach(r => islands.push(...offset([toC(r)], 1.15, C.EndType.etOpenRound))); for (let i = 3; i < line.length - 1; i += 7) islands.push(...offset([toC([line[i], line[i + 1]])], 1.3, C.EndType.etOpenRound)); road = op(ctDifference, road, islands); }
const roadC = op(ctIntersection, road, [bounds]);

// ---------- raster lookup (0.5 m) : 1 road, 2 building
const RS = 2, RW = (B.x1 - B.x0) * RS, RH = (B.z1 - B.z0) * RS, ras = new Uint8Array(RW * RH);
function fill(paths, val) { // even-odd scanline over all paths
  const ev = Array.from({ length: RH }, () => null);
  for (const p of paths) for (let i = 0; i < p.length; i++) {
    let a = p[i], b = p[(i + 1) % p.length]; if (a.Y === b.Y) continue; if (a.Y > b.Y) [a, b] = [b, a];
    const y0 = Math.max(0, Math.ceil((a.Y / S - B.z0) * RS - .5)), y1 = Math.min(RH - 1, Math.ceil((b.Y / S - B.z0) * RS - .5) - 1);
    for (let y = y0; y <= y1; y++) { const z = (y + .5) / RS + B.z0, x = a.X / S + (z - a.Y / S) / (b.Y - a.Y) * (b.X - a.X); (ev[y] ??= []).push(x); }
  }
  ev.forEach((r, y) => { if (!r) return; r.sort((a, b) => a - b); for (let i = 0; i + 1 < r.length; i += 2) { const s = Math.max(0, Math.ceil((r[i] - B.x0) * RS - .5)), e = Math.min(RW, Math.ceil((r[i + 1] - B.x0) * RS - .5)); if (e > s) ras.fill(val, y * RW + s, y * RW + e); } });
}
const at = (x, z) => { const i = Math.floor((x - B.x0) * RS), j = Math.floor((z - B.z0) * RS); return i < 0 || j < 0 || i >= RW || j >= RH ? 0 : ras[j * RW + i]; };
const near = (x, z, r, v) => { for (let a = 0; a < 8; a++) if (at(x + Math.cos(a * .785) * r, z + Math.sin(a * .785) * r) === v) return true; return at(x, z) === v; };
fill(roadC, 1);

// ---------- footpaths, blocks
let fpRaw = []; for (const e of edges) fpRaw.push(...offset([toC(e.p)], e.w / 2 + (e.r >= 4 ? 3.6 : e.r === 3 ? 2.8 : e.r === 2 ? 2.4 : 1.4), C.EndType.etOpenRound));
const fpAll = C.Clipper.CleanPolygons(op(ctUnion, fpRaw), 6);
const green = [], water = [];
for (const e of els) { const t = e.tags || {}; if (e.type !== 'way' || !e.geometry || e.geometry.length < 4) continue; const k = t.leisure || t.landuse || t.natural; const g = orient(toC(e.geometry.map(P)));
  if (/^(park|garden|grass|recreation_ground|pitch|military|wood|forest|scrub|playground|cemetery|shrubbery)$/.test(k) && !(k === 'military' && C.Clipper.Area(g) / S / S > 3e5)) green.push(g); if (k === 'water' || k === 'swimming_pool') water.push(g); }
const greenU = op(ctUnion, green), waterU = op(ctUnion, water);
console.time('chunks');const CH = 200, chunks = [];
function tri(ex) { const v = [], ix = []; for (const p of ex) { const o = fromC(p.outer).map(q => new Vector2(...q)), h = p.holes.map(k => fromC(k).map(q => new Vector2(...q))); if (o.length < 3) continue; const base = v.length / 2, f = ShapeUtils.triangulateShape(o, h);[o, ...h].flat().forEach(q => v.push(r2(q.x), r2(q.y))); f.forEach(t => ix.push(base + t[0], base + t[1], base + t[2])); } return { v, i: ix }; }
const notRoad = op(ctUnion, [...roadC, ...fpAll]);
for (let x = B.x0; x < B.x1; x += CH) {
 // clip the full-size layers to one column first: clipping them again per tile is what made this slow
 const col = [rect(x - 1, B.z0 - 1, x + CH + 1, B.z1 + 1)], [cNot, cGreen, cWater, cRoad, cFoot, cRoadU] = [notRoad, greenU, waterU, roadC, fpAll, road].map(l => op(ctIntersection, l, col));
 for (let z = B.z0; z < B.z1; z += CH) {
  const sq = [rect(x, z, Math.min(x + CH, B.x1), Math.min(z + CH, B.z1))], tl = [rect(x - 1, z - 1, x + CH + 1, z + CH + 1)];
  const [tNot, tGreen, tWater, tRoadU] = [cNot, cGreen, cWater, cRoadU].map(l => op(ctIntersection, l, tl));
  const block = op(ctDifference, sq, tNot), g = op(ctDifference, op(ctIntersection, tGreen, block), tWater);
  chunks.push({ x, z, road: tri(opTree(ctIntersection, cRoad, sq)), foot: tri(opTree(ctDifference, op(ctIntersection, cFoot, sq), tRoadU)), green: tri(opTree(ctIntersection, g, sq)), water: tri(opTree(ctIntersection, op(ctIntersection, tWater, block), sq)), block: tri(opTree(ctDifference, op(ctDifference, block, g), tWater)) });
 }
}
const onB = p => Math.abs(p[0] - B.x0) < .1 || Math.abs(p[0] - B.x1) < .1 || Math.abs(p[1] - B.z0) < .1 || Math.abs(p[1] - B.z1) < .1;
const kerbs = []; for (const p of roadC) { const q = fromC(p); let cur = []; for (let i = 0; i <= q.length; i++) { const a = q[i % q.length], b = q[(i + 1) % q.length]; cur.push(a.map(r2)); if (onB(a) && onB(b)) { if (cur.length > 1) kerbs.push(cur); cur = []; } } if (cur.length > 1) kerbs.push(cur); }
const parks = greenU.filter(p => C.Clipper.Area(p) / S / S > 1500);

console.timeEnd('chunks');console.time('buildings');
// ---------- buildings
const roadPad = offset(roadC, 1.0), padT = new Map();
const padNear = (pts, via) => { const i = Math.floor((pts[0][0] - B.x0) / 200), j = Math.floor((pts[0][1] - B.z0) / 200), k = i + '_' + j + via; if (!padT.has(k)) padT.set(k, op(ctIntersection, via ? [...roadPad, ...viaBuf] : roadPad, [rect(B.x0 + i * 200 - 260, B.z0 + j * 200 - 260, B.x0 + i * 200 + 460, B.z0 + j * 200 + 460)])); return padT.get(k); }; const buildings = []; const skipB = /train_station|roof|kiosk|shed|guardhouse|construction/;
const H = { 'Public Utility Building': 96, 'Garuda Mall': 26, 'CSI Holy Trinity Church': 13, 'M Chinnaswamy Stadium': 0 };
for (const e of els) {
  const t = e.tags || {}; if (!t.building || skipB.test(t.building) || t.railway || t.public_transport || t.leisure === 'stadium' || t.building === 'stadium') continue;
  const rings = e.type === 'way' ? [e.geometry] : (e.members || []).filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry);
  for (const g of rings) {
    if (!g || g.length < 4) continue; const pts = g.map(P); if (!pts.every(p => inB(p, -2))) continue;
    let poly = [orient(toC(pts.slice(0, -1)))]; const area = C.Clipper.Area(poly[0]) / S / S; if (area < 14) continue;
    poly = op(ctDifference, poly, padNear(pts, true));
    poly = C.Clipper.CleanPolygons(poly, 12).filter(p => p.length > 2 && C.Clipper.Orientation(p) && C.Clipper.Area(p) / S / S > 14);
    for (const p of poly) {
      const a = C.Clipper.Area(p) / S / S, lv = +t['building:levels'] || 0;
      let h = H[t.name] ?? (+t.height || (lv ? lv * 3.4 + 1 : 0));
      if (!h) { const q = fromC(p); let best = 0; for (const [x, z] of q) if (near(x, z, 9, 1)) best = 1; const f = a > 900 ? 4 + rnd() * 5 : a > 350 ? 3 + rnd() * 4 : a > 110 ? 2 + rnd() * 2.6 : 1 + rnd() * 2; h = Math.round(f + (best && a > 250 ? 1 : 0)) * 3.4 + 1; }
      buildings.push({ p: fromC(p).map(q => q.map(r2)), h: r2(h), a: Math.round(a), n: t.name || '', kn: t['name:kn'] || '', k: t.building });
    }
  }
}
buildings.forEach(b => fill([toC(b.p)], 2));
fill([], 0);

console.timeEnd('buildings');console.time('front');
// ---------- frontage + signs
const rankAt = (x, z) => { let b = [1e9, null]; for (const e of edges) { if (Math.abs(e.p[0][0] - x) > 260 || Math.abs(e.p[0][1] - z) > 260) continue; for (let i = 1; i < e.p.length; i++) { const d = segD([x, z], e.p[i - 1], e.p[i])[0] - e.w / 2; if (d < b[0]) b = [d, e]; } } return b; };
const walls = [];
buildings.forEach((b, bi) => { b.f = []; for (let i = 0; i < b.p.length; i++) { const a = b.p[i], c = b.p[(i + 1) % b.p.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]), nx = (c[1] - a[1]) / L, nz = -(c[0] - a[0]) / L, mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2; let front = 0; if (L > 3) for (let d = 1; d < 15; d++) { const v = at(mx + nx * d, mz + nz * d); if (v === 2 && d > 1) break; if (v === 1) { front = 1; break; } } if (front) { const [d, e] = rankAt(mx, mz); front = d < 20 && e ? (e.r >= 2 ? 2 : 1) : 0; } b.f.push(front); walls.push({ bi, i, a, c, L, nx, nz, front, used: [] }); } });
const signs = []; const KIND = { restaurant: 0, cafe: 0, fast_food: 0, bar: 1, pub: 1, bank: 2, atm: 2, clothes: 3, shoes: 3, jewelry: 3 };
const names = els.filter(e => e.tags?.name && (e.tags.shop || /restaurant|cafe|fast_food|bar|pub|bank|cinema|pharmacy|ice_cream/.test(e.tags.amenity || '') || /hotel/.test(e.tags.tourism || '')) && (e.lat || e.bounds)).map(e => ({ n: e.tags.name, kn: e.tags['name:kn'] || '', k: KIND[e.tags.amenity || e.tags.shop] ?? 4, p: P(e.lat ? e : { lat: (e.bounds.minlat + e.bounds.maxlat) / 2, lon: (e.bounds.minlon + e.bounds.maxlon) / 2 }) })).filter(s => inB(s.p) && s.n.length < 34 && /^[\x20-\x7e’é&]+$/.test(s.n));
let real = 0;
const put = (w, t, wid, s) => { for (const u of w.used) if (Math.abs(u[0] - t) < (u[1] + wid) / 2 + .3) return false; if (t - wid / 2 < .2 || t + wid / 2 > w.L - .2) return false; w.used.push([t, wid]); signs.push({ x: r2(w.a[0] + (w.c[0] - w.a[0]) * t / w.L), z: r2(w.a[1] + (w.c[1] - w.a[1]) * t / w.L), nx: r2(w.nx), nz: r2(w.nz), w: r2(wid), ...s }); return true; };
for (const s of names) { let c = walls.filter(w => w.front).map(w => { const [d, q] = segD(s.p, w.a, w.c); return { w, d, q }; }).filter(o => o.d < 28).sort((a, b) => a.d - b.d).slice(0, 4); for (const o of c) { const wid = Math.min(o.w.L - .5, 3 + s.n.length * .22); let t = Math.hypot(o.q[0] - o.w.a[0], o.q[1] - o.w.a[1]); t = Math.max(wid / 2 + .25, Math.min(o.w.L - wid / 2 - .25, t)); if (wid > 2.4 && (put(o.w, t, wid, s) || put(o.w, t + wid + .4, wid, s) || put(o.w, t - wid - .4, wid, s))) { real++; break; } } }
const A = ['Sri Lakshmi', 'Namma', 'Cauvery', 'Nandi', 'Vidyarthi', 'Garden City', 'Mysore', 'Royal', 'New Bharat', 'Ganesh', 'Malnad', 'Coorg', 'Kaveri', 'Silicon', 'Deccan', 'Shanti', 'Majestic', 'Star', 'Karnataka', 'Udupi'], Z = ['Silks', 'Opticals', 'Bakery', 'Electronics', 'Mobiles', 'Tiffin Room', 'Books', 'Jewellers', 'Tailors', 'Medicals', 'Travels', 'Stores', 'Watch Co.', 'Sports', 'Coffee', 'Stationery', 'Footwear', 'Juice Centre'];
for (const w of walls) if (w.front === 2 && buildings[w.bi].k !== 'church' && buildings[w.bi].k !== 'house') for (let t = 3; t < w.L - 2; t += 5.5 + rnd() * 2) if (rnd() < .62) put(w, t, 3.4 + rnd() * 1.6, { n: A[rnd() * A.length | 0] + ' ' + Z[rnd() * Z.length | 0], kn: '', k: rnd() * 5 | 0 });
signs.forEach(s => delete s.p);

console.timeEnd('front');console.time('props');
// ---------- markings, lamps, trees, piers, signals
const deg = nodes.map(n => new Set(n.e).size), maxW = nodes.map((n, i) => deg[i] > 2 ? Math.max(...n.e.map(e => edges[e].w)) : 0);
edges.forEach(e => { e.L = 0; for (let i = 1; i < e.p.length; i++) e.L += Math.hypot(e.p[i][0] - e.p[i - 1][0], e.p[i][1] - e.p[i - 1][1]); e.L = r2(e.L); e.ta = maxW[e.a] ? r2(maxW[e.a] * .62 + 1.5) : 0; e.tb = maxW[e.b] ? r2(maxW[e.b] * .62 + 1.5) : 0; });
const along = (e, step, off, fn) => { let acc = -e.ta - 3, prev = null; for (let i = 1; i < e.p.length; i++) { const [a, b] = [e.p[i - 1], e.p[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!L) continue; const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L; let d = -acc; if (d < 0) d = step - (acc % step); while (d < L) { fn(a[0] + dx * d + dz * off, a[1] + dz * d - dx * off, dx, dz); d += step; } acc += L; if (acc > 0) acc %= step; } };
// left of travel (dx,dz) with x east, z south = (dz,-dx)
const lamps = [], trees = [], ok = (arr, x, z, r) => arr.every(o => (o[0] - x) ** 2 + (o[1] - z) ** 2 > r * r);
for (const e of edges) if (e.r >= 2) for (const s of e.o ? [1] : [1, -1]) along(e, e.r >= 4 ? 27 : 32, s * (e.w / 2 + .7), (x, z, dx, dz) => { if (inB([x, z], -6) && !near(x, z, .55, 1) && at(x, z) === 0 && ok(lamps, x, z, 15)) lamps.push([r2(x), r2(z), r2(Math.atan2(-dz * s, dx * s)), e.r >= 4 ? 1 : 0]); });
const addTree = (x, z, k, gap) => { if (inB([x, z], -3) && !near(x, z, 1, 1) && !near(x, z, 2.6, 2) && ok(trees, x, z, gap) && ok(lamps, x, z, 2.5) && lineD(x, z) > 11) trees.push([r2(x), r2(z), k, r2(.75 + rnd() * .6)]); };
els.filter(e => e.tags?.natural === 'tree').forEach(e => addTree(...P(e), rnd() * 3 | 0, 3));
els.filter(e => e.tags?.natural === 'tree_row' && e.geometry).forEach(e => resample(e.geometry.map(P), 9).forEach(p => addTree(...p, 0, 5)));
for (const e of edges) if (e.r >= 2) for (const s of [1, -1]) along(e, 13, s * (e.w / 2 + 1.9), (x, z) => { if (rnd() < .6) addTree(x + rnd() - .5, z + rnd() - .5, rnd() < .12 ? 1 : rnd() < .12 ? 2 : 0, 8); });
for (const p of parks) { const a = C.Clipper.Area(p) / S / S, b = fromC(p), xs = b.map(q => q[0]), zs = b.map(q => q[1]), [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]; const parade = x0 > -760 && x1 < 40 && z0 > -640 && z1 < -100; for (let i = 0; i < Math.min(a / 110, 2600); i++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (!C.Clipper.PointInPolygon({ X: x * S, Y: z * S }, p)) continue; const edge = !C.Clipper.PointInPolygon({ X: (x + 14) * S, Y: z * S }, p) || !C.Clipper.PointInPolygon({ X: (x - 14) * S, Y: z * S }, p) || !C.Clipper.PointInPolygon({ X: x * S, Y: (z + 14) * S }, p) || !C.Clipper.PointInPolygon({ X: x * S, Y: (z - 14) * S }, p); if (parade && !edge) continue; addTree(x, z, rnd() < .1 ? 1 : 0, 8.5); } }
const piers = []; let inroad = 0; for (let i = 3; i < line.length - 1; i += 7) { const j = i; const p = line[j]; if (!inB(p)) continue; const r = near(...p, 1.1, 1) ? 1 : 0; inroad += r; piers.push([...p, j, r]); }
const sig = []; edges.forEach((e, ei) => { for (const end of [0, 1]) { const n = nodes[end ? e.b : e.a]; if (!n.s && !(deg[end ? e.b : e.a] > 2 && nodes[end ? e.b : e.a].e.some(k => nodes[edges[k].a].s || nodes[edges[k].b].s) && 0)) continue; if (e.o && !end) continue; if (e.L < 14 || e.r < 2) continue; sig.push([ei, end]); } });
const stops = []; els.filter(e => e.type === 'node' && e.tags?.highway === 'bus_stop').forEach(e => { const p = P(e); if (!inB(p, -10)) return; let b = [1e9]; for (const ed of edges) if (ed.r >= 3) for (let i = 1; i < ed.p.length; i++) { const [d, q] = segD(p, ed.p[i - 1], ed.p[i]); if (d < b[0]) b = [d, q, ed.p[i - 1], ed.p[i], ed]; } if (b[0] > 25) return; const L = Math.hypot(b[3][0] - b[2][0], b[3][1] - b[2][1]), dx = (b[3][0] - b[2][0]) / L, dz = (b[3][1] - b[2][1]) / L, o = b[4].w / 2 + 2, x = b[1][0] + dz * o, z = b[1][1] - dx * o; if (at(x, z) === 0 && !near(x, z, 1, 1) && stops.every(s => Math.hypot(s[0] - x, s[1] - z) > 25)) stops.push([r2(x), r2(z), r2(Math.atan2(dx, dz)), e.tags.name || 'Bus Stop', e.tags['name:kn'] || '']); });
const st = els.find(e => e.tags?.name === 'M Chinnaswamy Stadium' && e.geometry), stadium = st.geometry.map(P).map(p => p.map(r2));
const lm = {}; for (const [k, re] of Object.entries({ garuda: /^Garuda Mall$/, utility: /Public Utility/, church: /Holy Trinity Church/ })) { const i = buildings.findIndex(b => re.test(b.n)); lm[k] = i; }
console.timeEnd('props');
const out = { B, nodes: nodes.map(n => ({ p: n.p, e: n.e, s: n.s })), edges, chunks, kerbs, buildings, signs, lamps, trees, line, piers, sig, stadium, stops, lm };
fs.mkdirSync('public/data', { recursive: true }); fs.writeFileSync('public/data/city.json', JSON.stringify(out));
console.log({ mb: (fs.statSync('public/data/city.json').size / 1e6).toFixed(2), nodes: nodes.length, edges: edges.length, km: (edges.reduce((s, e) => s + e.L, 0) / 1000).toFixed(1), buildings: buildings.length, signs: signs.length, real, lamps: lamps.length, trees: trees.length, piers: piers.length, inroad, sig: sig.length, stops: stops.length, lm, tris: chunks.reduce((s, c) => s + (c.road.i.length + c.foot.i.length + c.block.i.length) / 3, 0) | 0 });
// debug svg
const poly = (p, c) => `<path d="${p.map(q => 'M' + q.map(v => v.map(n => n.toFixed(1)).join(',')).join('L') + 'Z').join('')}" fill="${c}" fill-rule="evenodd"/>`;
fs.writeFileSync('data-raw/map.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="2000" viewBox="${B.x0} ${B.z0} ${B.x1 - B.x0} ${B.z1 - B.z0}"><rect x="-2000" y="-2000" width="5000" height="5000" fill="#ddd"/>${poly(greenU.map(fromC), '#9c9')}${poly(op(ctDifference, fpAll, road).map(fromC), '#bbb')}${poly(roadC.map(fromC), '#444')}${poly(buildings.map(b => b.p), '#c96')}<path d="M${line.join('L')}" stroke="purple" stroke-width="7" fill="none" opacity=".6"/>${piers.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="${p[3] ? 'red' : 'blue'}"/>`).join('')}${trees.map(t => `<circle cx="${t[0]}" cy="${t[1]}" r="2" fill="green"/>`).join('')}${lamps.map(t => `<circle cx="${t[0]}" cy="${t[1]}" r="1.4" fill="gold"/>`).join('')}</svg>`);
