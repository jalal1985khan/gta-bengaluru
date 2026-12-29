// Shared rendering toolkit: global uniforms, procedural textures, the "kit" geometry builder and patched materials.
import * as THREE from 'three';

// Safety net: one bad pixel would be smeared across the screen by bloom, so no material may output NaN, infinity or negatives.
export const SAN = 'vec3 san(vec3 c){ uvec3 e=floatBitsToUint(c)&0x7f800000u; return any(equal(e,uvec3(0x7f800000u)))?vec3(0.):clamp(c,0.,400.); }\n';
if (!THREE.ShaderChunk.dithering_pars_fragment.includes('san(')) { THREE.ShaderChunk.dithering_pars_fragment += '\n' + SAN; THREE.ShaderChunk.dithering_fragment += '\ngl_FragColor.rgb=san(gl_FragColor.rgb);'; }

export const U = {
  uTime: { value: 0 }, uNight: { value: 0 }, uWet: { value: 0 }, uRain: { value: 0 },
  uLamp: { value: null }, uLampRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  uRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uReflOn: { value: 0 },
  uLive: { value: null }, uLiveOn: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunFog: { value: new THREE.Color(0, 0, 0) },
};

export function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: false })]; }
export function tex(c, srgb = true, rep = true) {
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = rep ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.anisotropy = 8; return t;
}
// tileable fractal value noise
export function noiseField(n, base, oct, seed) {
  const out = new Float32Array(n * n); let amp = 1, tot = 0;
  for (let o = 0, f = base; o < oct; o++, f *= 2, amp *= .5) {
    const r = rng(seed + o), g = Float32Array.from({ length: f * f }, r); tot += amp;
    for (let y = 0; y < n; y++) { const fy = y / n * f, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), a0 = y0 * f, a1 = ((y0 + 1) % f) * f;
      for (let x = 0; x < n; x++) { const fx = x / n * f, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % f;
        out[y * n + x] += amp * lerp(lerp(g[a0 + x0], g[a0 + x1], sx), lerp(g[a1 + x0], g[a1 + x1], sx), sy); } }
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot; return out;
}
export function normalMap(h, w, hh, k) { // height array -> normal canvas
  const [c, g] = canvas(w, hh), im = g.createImageData(w, hh), d = im.data;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const dx = (h[y * w + (x + w - 1) % w] - h[y * w + (x + 1) % w]) * k, dy = (h[((y + 1) % hh) * w + x] - h[((y + hh - 1) % hh) * w + x]) * k, l = 1 / Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    d[i] = (dx * l * .5 + .5) * 255; d[i + 1] = (dy * l * .5 + .5) * 255; d[i + 2] = (l * .5 + .5) * 255; d[i + 3] = 255;
  }
  g.putImageData(im, 0, 0); return tex(c, false);
}
export function heightOf(c) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, h = new Float32Array(c.width * c.height); for (let i = 0; i < h.length; i++) h[i] = d[i * 4] / 255; return h; }

// ---------------------------------------------------------------- shader patches
export const GLSL_WORLD = /* glsl */`
uniform float uTime,uNight,uWet,uRain; uniform vec3 uSunDir,uSunFog; uniform sampler2D uLamp; uniform vec4 uLampRect; varying vec3 vWP; varying vec3 vWN;
float h21(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return vn(p)*.55+vn(p*2.13+7.)*.28+vn(p*4.7+3.)*.17;}
vec3 lampLight(){ vec2 uv=(vWP.xz-uLampRect.xy)/uLampRect.zw; vec3 l=texture2D(uLamp,uv).rgb; float h=vWP.y; float f=exp(-max(h-4.5,0.)*max(h-4.5,0.)*.035); return l*l*f*uNight*2.6*(vWN.y<0.?mix(.5,.1,min(1.,-vWN.y*1.6)):mix(.5,1.,vWN.y)); }
`;
const VERT_DECL = 'varying vec3 vWP; varying vec3 vWN;\n';
const VERT_WP = `
{ vec4 wp_=vec4(transformed,1.); vec3 wn_=objectNormal;
#ifdef USE_INSTANCING
wp_=instanceMatrix*wp_; wn_=mat3(instanceMatrix)*wn_;
#endif
vWP=(modelMatrix*wp_).xyz; vWN=normalize(mat3(modelMatrix)*wn_); }
`;
export function patch(mat, o = {}) {
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, o.uniforms || {});
    s.vertexShader = VERT_DECL + 'uniform float uTime,uWet;\n' + (o.vdecl || '') + '\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (o.vbegin || '')).replace('#include <project_vertex>', VERT_WP + '#include <project_vertex>').replace('#include <color_vertex>', '#include <color_vertex>\n' + (o.vcolor || ''));
    s.fragmentShader = GLSL_WORLD + (o.fdecl || '') + '\n' + s.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (o.color || ''))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (o.rough || ''))
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + (o.metal || ''))
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (o.normal || ''))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (o.emissive || '') + '\ntotalEmissiveRadiance+=diffuseColor.rgb*lampLight()*(1.-.7*metalnessFactor);\n')
      .replace('#include <opaque_fragment>', (o.out || '') + '\n#include <opaque_fragment>' + (o.hero ? '\ngl_FragColor.a=0.;' : ''))
      // aerial perspective: fog glows toward the sun and thins with height
      .replace('#include <fog_fragment>', `#ifdef USE_FOG
        float fd_=vFogDepth*fogDensity; float ff_=1.-exp(-fd_*fd_-fd_*.35); ff_*=mix(1.,.55,smoothstep(8.,70.,vWP.y)); float sd_=pow(max(dot(normalize(vWP-cameraPosition),uSunDir),0.),6.);
        gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor+uSunFog*sd_,ff_);
      #endif`);
  };
  mat.customProgramCacheKey = () => o.key || 'w'; return mat;
}

// kit: every prop, building trim and traffic vehicle shares this one material (vertex colour + surf = paint, glow, rough, metal)
export function kitMaterial(tint, extra = {}) {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }), {
    key: 'kit' + (tint ? 1 : 0) + (extra.key || ''), uniforms: extra.uniforms,
    vdecl: 'attribute vec4 surf; varying vec4 vSurf;' + (tint ? 'attribute vec3 aTint; attribute vec2 aFx; varying vec2 vFx;' : '') + (extra.vdecl || ''),
    vbegin: 'vSurf=surf;' + (tint ? 'vFx=aFx;' : '') + (extra.vbegin || ''),
    vcolor: tint ? 'vColor.rgb*=mix(vec3(1.),aTint,step(.5,surf.x));' : '',
    fdecl: 'varying vec4 vSurf;' + (tint ? 'varying vec2 vFx;' : ''),
    rough: 'roughnessFactor=mix(vSurf.z,vSurf.z*.45,uWet*step(.2,vWN.y));', metal: 'metalnessFactor=vSurf.w;', hero: extra.hero,
    // glow: >0 night only, <0 always; 5..6 = brake lamp, 7..8 = flashing beacon (both driven per instance)
    emissive: `{ float g=vSurf.y; float e=g>=0.?g*uNight:-g; ${tint ? 'if(g>8.5){ bool on=vFx.y>3.5||(g<9.5?abs(vFx.y-2.)<.5:abs(vFx.y-3.)<.5); e=on?5.*step(.5,fract(uTime*1.5)):0.; } else if(g>6.5) e=abs(vFx.y-1.)<.5?7.*step(.5,fract(uTime*2.6+(g-7.))):0.; else if(g>4.5) e=mix(uNight*1.2,5.,vFx.x);' : ''} totalEmissiveRadiance+=vColor.rgb*e; }`,
  });
}

const _m = new THREE.Matrix4(), _n = new THREE.Matrix3(), _v = new THREE.Vector3(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _c = new THREE.Color();
const cache = {};
const G = {
  box: () => (cache.box ??= new THREE.BoxGeometry(1, 1, 1)),
  cyl: (n, t = 1) => (cache['c' + n + '_' + t] ??= new THREE.CylinderGeometry(t, 1, 1, n)),
  sph: (a, b) => (cache['s' + a + b] ??= new THREE.SphereGeometry(1, a, b)),
};
export class Kit {
  constructor() { this.p = []; this.n = []; this.c = []; this.s = []; this.i = []; this.x = []; }
  add(geo, m, o = {}) {
    const P = geo.attributes.position, N = geo.attributes.normal, b = this.p.length / 3; _n.getNormalMatrix(m); _c.set(o.c ?? 0x888888);
    const neg = m.determinant() < 0;
    for (let i = 0; i < P.count; i++) { _v.fromBufferAttribute(P, i).applyMatrix4(m); this.p.push(_v.x, _v.y, _v.z); _v.fromBufferAttribute(N, i).applyMatrix3(_n).normalize(); this.n.push(_v.x, _v.y, _v.z); this.c.push(_c.r, _c.g, _c.b); this.s.push(+o.paint || 0, o.glow || 0, o.r ?? .7, o.m ?? 0); this.x.push(o.limb || 0); }
    const I = geo.index; const cnt = I ? I.count : P.count; for (let i = 0; i < cnt; i += 3) { const a = I ? I.getX(i) : i, d = I ? I.getX(i + 1) : i + 1, e = I ? I.getX(i + 2) : i + 2; neg ? this.i.push(b + a, b + e, b + d) : this.i.push(b + a, b + d, b + e); }
    return this;
  }
  at(x, y, z, sx, sy, sz, r) { _e.set(...(r || [0, 0, 0]), 'YXZ'); return _m.compose(_v.set(x, y, z), _q.setFromEuler(_e), new THREE.Vector3(sx, sy, sz)); }
  box(w, h, d, x, y, z, o, r) { return this.add(G.box(), this.at(x, y, z, w, h, d, r), o); }
  cyl(rad, h, x, y, z, o, r, n = 10, top = 1) { return this.add(G.cyl(n, top), this.at(x, y, z, rad, h, rad, r), o); }
  sph(rx, ry, rz, x, y, z, o, r) { return this.add(G.sph(12, 8), this.at(x, y, z, rx, ry, rz, r), o); }
  // extruded side profile: points [z,y], width w centred on x, optional narrowing at the top
  prof(pts, w, o, x = 0, taper = 0, ymid = 0) {
    const h = w / 2, cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, top = Math.max(...pts.map(p => p[1])), wd = y => h - (y > ymid ? taper * (y - ymid) / (top - ymid || 1) : 0);
    const sh = THREE.ShapeUtils, v2 = pts.map(p => new THREE.Vector2(p[0], p[1])); if (sh.isClockWise(v2)) { pts = pts.slice().reverse(); v2.reverse(); }
    const f = sh.triangulateShape(v2, []), pos = [], ix = [];
    for (const sd of [1, -1]) { const b = pos.length / 3; pts.forEach(p => pos.push(x + sd * wd(p[1]), p[1], p[0])); f.forEach(t => sd > 0 ? ix.push(b + t[0], b + t[2], b + t[1]) : ix.push(b + t[0], b + t[1], b + t[2])); }
    for (let i = 0; i < pts.length; i++) { const a = pts[i], c = pts[(i + 1) % pts.length], b = pos.length / 3; pos.push(x + wd(a[1]), a[1], a[0], x - wd(a[1]), a[1], a[0], x + wd(c[1]), c[1], c[0], x - wd(c[1]), c[1], c[0]); ix.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals();
    return this.add(g, _m.identity(), o);
  }
  build(limb) { const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.Float32BufferAttribute(a, n); g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('color', f(this.c, 3)); g.setAttribute('surf', f(this.s, 4)); if (limb) g.setAttribute('limb', f(this.x, 1)); g.setIndex(this.i); g.computeBoundingSphere(); return g; }
  get empty() { return !this.i.length; }
}
