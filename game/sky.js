import * as THREE from 'three';
import { U, lerp, rng, damp } from './core.js';

const C = h => new THREE.Color(h);
// physically-motivated presets: sun elevation/azimuth (deg), light colours, sky gradient, exposure
export const TOD = {
  dawn: { el: 11, az: 82, sun: C('#ffd3a0'), si: 2.6, top: C('#5f86b8'), hor: C('#e8d3bd'), hemi: 1.6, night: .12, exp: 1.25, fog: .0011, sf: C('#ffc890'), sfi: .5 },
  day: { el: 56, az: 150, sun: C('#fff1dc'), si: 4.4, top: C('#2a63b5'), hor: C('#b9d2ea'), hemi: 1.9, night: 0, exp: 1.5, fog: .00055, sf: C('#fff0d0'), sfi: .12 },
  sunset: { el: 8.5, az: 281, sun: C('#ff9a4a'), si: 3.7, top: C('#33488c'), hor: C('#f7a467'), hemi: 2.3, night: .42, exp: 1.75, fog: .0010, sf: C('#ff8a3a'), sfi: .75 },
  night: { el: 48, az: 210, sun: C('#8fa8e0'), si: .2, top: C('#050814'), hor: C('#231f33'), hemi: .6, night: 1, exp: 1.5, fog: .0009, sf: C('#000000'), sfi: 0 },
};
export const WX = {
  clear: { cloud: .28, rain: 0, wet: 0, fog: 1, sun: 1, grey: 0 }, cloudy: { cloud: .85, rain: 0, wet: 0, fog: 1.5, sun: .22, grey: .6 },
  drizzle: { cloud: .8, rain: .35, wet: .75, fog: 1.9, sun: .2, grey: .65 }, storm: { cloud: 1, rain: 1, wet: 1, fog: 3.0, sun: .06, grey: .85 },
  fog: { cloud: .6, rain: 0, wet: .15, fog: 7.5, sun: .35, grey: .5 },
};
const DOME = { vs: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
  fs: `varying vec3 vD; uniform vec3 top,hor,sunC,sunD,gnd; uniform float cloud,night,t,flash,disc;
  float h(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);} float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
  float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.07+11.;a*=.5;}return s;}
  void main(){ vec3 d=normalize(vD); float y=max(d.y,0.); vec3 c=mix(hor,top,pow(smoothstep(0.,.75,y),.55)); float sd=max(dot(d,sunD),0.);
   c+=sunC*(pow(sd,8.)*.16+pow(sd,90.)*.5)*(1.-night*.85); c+=sunC*smoothstep(.99955,.9998,sd)*disc*(1.-cloud*.9);
   if(night>.5&&d.y>0.){ vec2 q=d.xz/(d.y+.35)*150.; float s=h(floor(q)); vec2 f=fract(q)-.5; c+=vec3(.8,.9,1.)*smoothstep(.994,1.,s)*smoothstep(.35,.0,length(f))*(1.-cloud)*smoothstep(.1,.5,d.y); c+=vec3(.9,.92,1.)*smoothstep(.9993,.9996,sd)*1.6; }
   if(d.y>.0){ vec2 q=d.xz/(d.y+.14)*1.25+t*.004; float a=fb(q), b=fb(q+sunD.xz*.16); float cov=smoothstep(.72-cloud*.42,.98-cloud*.34,a); float lit=clamp(.55+(a-b)*2.6,0.,1.4); vec3 cc=mix(mix(top,hor,.55)*.55,hor*.75+sunC*.55*(1.-cloud*.65),lit); cc=mix(cc,hor*.55,cloud*.5*night); c=mix(c,cc,cov*smoothstep(.0,.16,d.y)*.92); }
   c+=vec3(.6,.7,1.)*flash; if(d.y<0.) c=mix(hor*.8,gnd,smoothstep(0.,-.12,d.y)); gl_FragColor=vec4(c,1.); }` };

export class Atmosphere {
  constructor(scene, renderer, city) {
    this.scene = scene; this.renderer = renderer; this.city = city; this.pm = new THREE.PMREMGenerator(renderer);
    this.u = { top: { value: C(0) }, hor: { value: C(0) }, sunC: { value: C(0) }, sunD: { value: new THREE.Vector3() }, gnd: { value: C('#4a463e') }, cloud: { value: 0 }, night: { value: 0 }, t: { value: 0 }, flash: { value: 0 }, disc: { value: 14 } };
    const mat = new THREE.ShaderMaterial({ vertexShader: DOME.vs, fragmentShader: DOME.fs, uniforms: this.u, side: THREE.BackSide, depthWrite: false, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat); this.dome.frustumCulled = false; this.dome.renderOrder = -10; scene.add(this.dome);
    this.envScene = new THREE.Scene(); this.envScene.add(new THREE.Mesh(this.dome.geometry, new THREE.ShaderMaterial({ vertexShader: DOME.vs, fragmentShader: DOME.fs, uniforms: { ...this.u, disc: { value: 0 }, top: (this.envTop = { value: C(0) }), hor: (this.envHor = { value: C(0) }) }, side: THREE.BackSide, depthWrite: false })));
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; const s = this.sun.shadow; s.mapSize.set(4096, 4096); s.bias = -.0004; s.normalBias = .05; this.setShadowSize(80); scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x6b6252, 1); scene.add(this.hemi); scene.fog = new THREE.FogExp2(0xffffff, .001);
    this.v = { ...WX.clear, night: 0, el: 40, az: 150, si: 3, hemi: 1, exp: 1, fogD: .001, sfi: 0 }; this.col = { sun: C(0), top: C(0), hor: C(0), sf: C(0) }; this.first = true; this.dirty = 1; this.envT = 0; this.flash = 0; this.nextBolt = 6; this.onThunder = null;
    this.rain = this.makeRain(); scene.add(this.rain); this.exposure = 1;
  }
  setShadowSize(r) { const c = this.sun.shadow.camera; c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = 420; c.updateProjectionMatrix(); this.sr = r; }
  makeRain() {
    const N = 9000, g = new THREE.InstancedBufferGeometry(), r = rng(4), a = new Float32Array(N * 4).map(r); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('sd', new THREE.InstancedBufferAttribute(a, 4));
    this.ru = { cam: { value: new THREE.Vector3() }, vel: { value: new THREE.Vector3() }, t: U.uTime, op: { value: 0 }, col: { value: C('#aab6c8') } };
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.ru, vertexShader: `attribute vec4 sd; uniform vec3 cam,vel; uniform float t; varying float vA; void main(){ vec3 box=vec3(34.,22.,34.); vec3 fall=vec3(1.2,-13.-sd.w*4.,.6); vec3 p=sd.xyz*box+fall*t; p=mod(p-cam+box*.5,box)-box*.5+cam; vec3 rel=fall-vel; vec3 ax=normalize(rel); vec3 vd=normalize(p-cameraPosition); vec3 sidev=normalize(cross(ax,vd)); p+=sidev*position.x*.0065-ax*position.y*(.35+length(rel)*.022); vA=(1.-position.y)*smoothstep(.6,3.,distance(p,cameraPosition)); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`, fragmentShader: 'uniform float op; uniform vec3 col; varying float vA; void main(){ gl_FragColor=vec4(col,vA*op); }' });
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.visible = false; return o;
  }
  set(tod, wx, snap) { this.tod = tod; this.wx = wx; this.goal = { t: TOD[tod], w: WX[wx] }; if (snap) this.first = true; this.dirty = 1; }
  update(dt, focus, cam, camVel) {
    const { t, w } = this.goal, v = this.v, k = this.first ? 1 : 1 - Math.exp(-dt * .45); const L = (a, b) => lerp(a, b, k);
    for (const q of ['cloud', 'rain', 'fog', 'sun', 'grey']) v[q] = L(v[q], w[q]); const kw = this.first ? 1 : 1 - Math.exp(-dt * (w.wet > v.wet ? .25 : .06)); v.wet = lerp(v.wet, w.wet, kw);
    v.night = L(v.night, Math.max(t.night, Math.min(1, t.night + w.grey * (t.night < .3 ? .35 : .2)))); v.el = L(v.el, t.el); v.az = L(v.az, t.az); v.si = L(v.si, t.si * w.sun); v.hemi = L(v.hemi, t.hemi * (1 - w.grey * .25)); v.exp = L(v.exp, t.exp * (1 + w.grey * .12)); v.fogD = L(v.fogD, t.fog * w.fog); v.sfi = L(v.sfi, t.sfi * w.sun);
    const g = t.night > .9 ? C('#15161d') : t.el < 15 ? C('#8b8587') : C('#a5adb5'); for (const q of ['sun', 'sf']) this.col[q].lerp(t[q], k); this.col.top.lerp(t.top.clone().lerp(g.clone().multiplyScalar(.62), w.grey), k); this.col.hor.lerp(t.hor.clone().lerp(g, w.grey), k);
    const el = v.el * Math.PI / 180, az = v.az * Math.PI / 180, d = this.u.sunD.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    // lightning
    if (v.rain > .8) { this.nextBolt -= dt; if (this.nextBolt < 0) { this.flash = 1; this.nextBolt = 7 + Math.random() * 14; this.onThunder?.(.4 + Math.random() * 2); } } this.flash = Math.max(0, this.flash - dt * 2.4); const fl = this.flash * (.5 + .5 * Math.sin(this.flash * 40));
    this.u.flash.value = fl * .5; this.u.top.value.copy(this.col.top); this.u.hor.value.copy(this.col.hor); { const gr = c => { const l = c.r * .3 + c.g * .59 + c.b * .11; return new THREE.Color(l * 1.04, l, l * .97); }; this.envTop.value.copy(this.col.top).lerp(gr(this.col.top), .6); this.envHor.value.copy(this.col.hor).lerp(gr(this.col.hor), .35); } this.u.sunC.value.copy(this.col.sun).multiplyScalar(Math.min(1.4, .3 + v.si * .35)); this.u.cloud.value = v.cloud; this.u.night.value = this.tod === 'night' ? v.night : 0; this.u.t.value += dt;
    this.u.gnd.value.set('#4a463e').multiplyScalar(lerp(1, .12, this.u.night.value));
    this.sun.color.copy(this.col.sun); this.sun.intensity = v.si + fl * 3; const tx = this.sr * 2 / this.sun.shadow.mapSize.x, f = focus.clone(); f.x = Math.round(f.x / tx / 8) * tx * 8; f.z = Math.round(f.z / tx / 8) * tx * 8; f.y = 0; this.sun.target.position.copy(f); this.sun.position.copy(f).addScaledVector(d, 210); this.sun.target.updateMatrixWorld();
    this.hemi.color.copy(this.col.hor).lerp(new THREE.Color(1, .97, .93).multiplyScalar(.8), .55 * (1 - v.night)).lerp(this.col.top, .12); this.hemi.groundColor.set('#8a7a66').multiplyScalar(lerp(.75, .25, v.night)); this.hemi.intensity = v.hemi * .55 + fl * 2;
    this.scene.fog.color.copy(this.col.hor).multiplyScalar(lerp(.92, .8, v.night)); this.scene.fog.density = v.fogD; this.dome.position.copy(cam);
    U.uNight.value = v.night; U.uWet.value = v.wet; U.uRain.value = v.rain; U.uSunDir.value.copy(d); U.uSunFog.value.copy(this.col.sf).multiplyScalar(v.sfi); this.city.M.skyR.value.copy(this.col.hor);
    this.exposure = v.exp; this.rain.visible = v.rain > .02; this.ru.op.value = v.rain * lerp(.42, .2, v.night); this.ru.cam.value.copy(cam); this.ru.vel.value.copy(camVel || new THREE.Vector3());
    this.envT -= dt; const sig = v.el + v.cloud * 40 + v.night * 60 + v.grey * 40; if (this.envT < 0 && Math.abs(sig - (this.sig ?? 1e9)) > .8) { this.envT = 1.2; this.sig = sig; const old = this.rt; this.rt = this.pm.fromScene(this.envScene, 0, .1, 10); this.scene.environment = this.rt.texture; this.scene.environmentIntensity = 1; old?.dispose(); }
    this.first = false;
  }
}
