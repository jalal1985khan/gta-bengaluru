// HDR pipeline: MSAA scene -> ambient occlusion -> bloom -> camera motion blur, sun shafts, lens rain, grade, ACES.
import * as THREE from 'three';
import { SAN } from './core.js';
const VS = 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }';
const M = (fs, u, o = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 v;\n' + fs, uniforms: u, depthTest: false, depthWrite: false, toneMapped: false, ...o });
const T = (v = null) => ({ value: v });
export class Post {
  constructor(r) {
    this.r = r; this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null); this.quad.frustumCulled = false; this.scene.add(this.quad); this.levels = 6; this.opt = { ao: true, blur: true, shafts: true, samples: 4 };
    this.ao = M(`uniform sampler2D d; uniform mat4 ip; uniform mat4 pr; uniform vec2 px; uniform float seed;
      vec3 vp(vec2 u){ vec4 q=ip*vec4(vec3(u,texture2D(d,u).r)*2.-1.,1.); return q.xyz/q.w; }
      void main(){ vec3 p=vp(v); if(-p.z>140.){ gl_FragColor=vec4(1.); return; } vec3 a=vp(v+vec2(px.x,0.))-p,a2=p-vp(v-vec2(px.x,0.)); vec3 b=vp(v+vec2(0.,px.y))-p,b2=p-vp(v-vec2(0.,px.y)); a=abs(a.z)<abs(a2.z)?a:a2; b=abs(b.z)<abs(b2.z)?b:b2; vec3 n=normalize(cross(a,b));
       float R=1.1, o=0.; float rot=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.283; float sr=min(R*pr[1][1]/-p.z*.5,.16); 
       for(int i=0;i<14;i++){ float f=(float(i)+.5)/14.; float g=float(i)*2.4+rot; vec2 q=v+vec2(cos(g)*px.x/px.y,sin(g))*sr*sqrt(f); vec3 s=vp(q)-p; float l=length(s); o+=max(dot(s/l,n)-.12,0.)*smoothstep(R*1.6,R*.3,l); }
       gl_FragColor=vec4(vec3(clamp(1.-o/14.*2.3,0.,1.)),1.); }`, { d: T(), ip: T(new THREE.Matrix4()), pr: T(new THREE.Matrix4()), px: T(new THREE.Vector2()), seed: T(0) });
    this.aob = M('uniform sampler2D t,d; uniform vec2 px; void main(){ float c=texture2D(d,v).r,w=0.,s=0.; for(int x=-2;x<2;x++)for(int y=-2;y<2;y++){ vec2 u=v+(vec2(x,y)+.5)*px; float k=exp(-abs(texture2D(d,u).r-c)*4000.*(1.-c+.02)*8.)+.001; s+=texture2D(t,u).r*k; w+=k; } gl_FragColor=vec4(vec3(s/w),1.); }', { t: T(), d: T(), px: T(new THREE.Vector2()) });
    this.down = M(SAN + 'uniform sampler2D t; uniform vec2 px; uniform float first; vec3 S(vec2 o){ vec3 c=min(san(texture2D(t,v+o*px).rgb),vec3(40.)); if(first>.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.9,2.2,l); c/=1.+l*.06; } return c; } void main(){ gl_FragColor=vec4(S(vec2(0.))*.25+(S(vec2(1,1))+S(vec2(-1,1))+S(vec2(1,-1))+S(vec2(-1,-1)))*.125+(S(vec2(2,0))+S(vec2(-2,0))+S(vec2(0,2))+S(vec2(0,-2)))*.0625,1.); }', { t: T(), px: T(new THREE.Vector2()), first: T(0) });
    this.up = M('uniform sampler2D t; uniform vec2 px; uniform float k; void main(){ vec3 c=texture2D(t,v).rgb*4.; c+=(texture2D(t,v+px*vec2(1,0)).rgb+texture2D(t,v-px*vec2(1,0)).rgb+texture2D(t,v+px*vec2(0,1)).rgb+texture2D(t,v-px*vec2(0,1)).rgb)*2.; c+=texture2D(t,v+px).rgb+texture2D(t,v-px).rgb+texture2D(t,v+px*vec2(1,-1)).rgb+texture2D(t,v+px*vec2(-1,1)).rgb; gl_FragColor=vec4(c/16.*k,1.); }', { t: T(), px: T(new THREE.Vector2()), k: T(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.fin = M(`uniform sampler2D t,b,a,d; uniform mat4 ipv,pv; uniform vec2 sunP; uniform vec3 sunC; uniform vec2 px; uniform float exposure,boost,time,rain,ar,aoOn,mb,shaft,bloomK,fade,hurt;
      float h(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
      vec3 aces(vec3 x){ x=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*x; vec3 a=x*(x+.0245786)-.000090537,b=x*(.983729*x+.4329510)+.238081; return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b),0.,1.); }
      vec2 drops(vec2 u,float sc,float sp){ u.x*=ar; vec2 g=u*sc; g.y+=time*sp; vec2 id=floor(g),f=fract(g)-.5; float r=h(id); float life=fract(time*(.12+r*.2)+r*9.); vec2 c=(vec2(h(id+2.),h(id+5.))-.5)*.6; f-=c; f.y*=.8; float m=smoothstep(.2*r+.05,.0,length(f))*step(1.-rain*.34,h(id+7.))*smoothstep(1.,.6,life); return f*m; }
      // Catmull-Rom upscale (5 bilinear taps) followed by a clamped sharpen, so a reduced render size still looks crisp
      vec3 cub(vec2 u){ vec2 s=u/px,tc=floor(s-.5)+.5,f=s-tc,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2,t0=(tc-1.)*px,t3=(tc+2.)*px,t12=(tc+w2/w12)*px; float a=w12.x*w0.y,b_=w0.x*w12.y,e=w12.x*w12.y,g=w3.x*w12.y,k=w12.x*w3.y;
       return max((texture2D(t,vec2(t12.x,t0.y)).rgb*a+texture2D(t,vec2(t0.x,t12.y)).rgb*b_+texture2D(t,t12).rgb*e+texture2D(t,vec2(t3.x,t12.y)).rgb*g+texture2D(t,vec2(t12.x,t3.y)).rgb*k)/(a+b_+e+g+k),vec3(0.)); }
      vec3 tm(vec3 x){ return x/(1.+max(x.r,max(x.g,x.b))); }
      vec3 crisp(vec2 u){ vec3 e=tm(cub(u)),n=tm(texture2D(t,u+vec2(0.,px.y)).rgb),s=tm(texture2D(t,u-vec2(0.,px.y)).rgb),r=tm(texture2D(t,u+vec2(px.x,0.)).rgb),l=tm(texture2D(t,u-vec2(px.x,0.)).rgb); vec3 lo=min(e,min(min(n,s),min(r,l))),hi=max(e,max(max(n,s),max(r,l))); e=clamp(e+(e*4.-n-s-r-l)*.22,lo,hi); return e/max(1.-max(e.r,max(e.g,e.b)),.02); }
      void main(){ vec2 uv=v; vec2 c=uv-.5; if(rain>.02){ uv+=(drops(uv,9.,.05)+drops(uv+.37,16.,.02)*.8)*.15; }
       float dz=texture2D(d,uv).r; vec4 wp=ipv*vec4(vec3(uv,dz)*2.-1.,1.); wp/=wp.w; vec4 pp=pv*wp; vec2 vel=uv-(pp.xy/pp.w*.5+.5); float vl=length(vel); vel*=min(1.,.03/max(vl,1e-5))*mb; vec4 base=texture2D(t,uv); if(base.a<.5) vel*=0.; vel+=c*dot(c,c)*boost*.05*step(.5,base.a); float bl=smoothstep(1.,3.5,length(vel/px));
       vec3 col=vec3(0.); if(bl>.001){ float w=0.; float j=h(gl_FragCoord.xy+time)-.5; for(int i=0;i<10;i++){ float k=(float(i)+j)/9.-.5; vec4 s=texture2D(t,uv+vel*k); float q=mix(.02,1.,s.a); if(base.a<.5)q=1.; col+=min(s.rgb,vec3(30.))*q; w+=q; } col/=w; } if(bl<.999) col=mix(crisp(uv),col,bl);
       float ca=(.0004+boost*.0025)*dot(c,c)*4.; col.r=mix(col.r,texture2D(t,uv+c*ca).r,.8*step(bl,.01)); col.b=mix(col.b,texture2D(t,uv-c*ca).b,.8*step(bl,.01));
       if(aoOn>.5) col*=mix(1.,texture2D(a,uv).r,.8);
       col+=texture2D(b,uv).rgb*bloomK;
       if(shaft>.01){ vec2 st=(sunP-uv)/20.; vec2 q=uv+st*h(gl_FragCoord.xy); float s=0.,dec=1.; for(int i=0;i<18;i++){ s+=step(.99999,texture2D(d,q).r)*dec; dec*=.95; q+=st; } col+=sunC*s/18.*shaft*exp(-dot((sunP-uv)*vec2(ar,1.),(sunP-uv)*vec2(ar,1.))*2.2); }
       col*=exposure; col=aces(col*1.12); col=pow(col,vec3(1./2.2)); float l=dot(col,vec3(.3,.59,.11)); col=mix(vec3(l),col,1.1); col=mix(col,col*col*(3.-2.*col),.28); col=mix(col*vec3(.96,1.,1.05),col*vec3(1.04,1.,.95),smoothstep(.1,.7,l));
       col*=1.-dot(c,c)*(.38+boost*.4); col.r+=hurt*dot(c,c)*.7; col+=(h(gl_FragCoord.xy+fract(time)*91.)-.5)*.012; gl_FragColor=vec4(col*fade,1.); }`,
      { t: T(), b: T(), a: T(), d: T(), ipv: T(new THREE.Matrix4()), pv: T(new THREE.Matrix4()), sunP: T(new THREE.Vector2()), sunC: T(new THREE.Color()), exposure: T(1), boost: T(0), time: T(0), rain: T(0), ar: T(1.7), px: T(new THREE.Vector2()), aoOn: T(1), mb: T(1), shaft: T(0), bloomK: T(.07), fade: T(1), hurt: T(0) });
  }
  size(w, h) {
    this.w = w; this.h = h; for (const k of ['main', 'aoA', 'aoB']) this[k]?.dispose(); this.mips?.forEach(m => m.dispose()); const HF = THREE.HalfFloatType, L = THREE.LinearFilter;
    this.main = new THREE.WebGLRenderTarget(w, h, { type: HF, samples: this.opt.samples }); this.main.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); const hw = w >> 1, hh = h >> 1; this.aoA = new THREE.WebGLRenderTarget(hw, hh, { depthBuffer: false }); this.aoB = this.aoA.clone();
    this.mips = []; for (let i = 0, a = hw, b = hh; i < this.levels; i++, a >>= 1, b >>= 1) this.mips.push(new THREE.WebGLRenderTarget(Math.max(2, a), Math.max(2, b), { type: HF, depthBuffer: false, minFilter: L, magFilter: L })); this.fin.uniforms.ar.value = w / h; this.fin.uniforms.px.value.set(1 / w, 1 / h);
  }
  pass(m, rt, clear = true) { this.quad.material = m; this.r.setRenderTarget(rt); const ac = this.r.autoClear; this.r.autoClear = clear; this.r.render(this.scene, this.cam); this.r.autoClear = ac; }
  render(scene, cam, o) {
    const r = this.r, { ao, aob, down, up, fin, main } = this; r.setRenderTarget(main); r.render(scene, cam); const F = fin.uniforms, pv = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    if (this.opt.ao) { ao.uniforms.d.value = main.depthTexture; ao.uniforms.ip.value.copy(cam.projectionMatrixInverse); ao.uniforms.pr.value.copy(cam.projectionMatrix); ao.uniforms.px.value.set(1 / this.aoA.width, 1 / this.aoA.height); this.pass(ao, this.aoA); aob.uniforms.t.value = this.aoA.texture; aob.uniforms.d.value = main.depthTexture; aob.uniforms.px.value.copy(ao.uniforms.px.value); this.pass(aob, this.aoB); }
    let src = main; this.mips.forEach((m, i) => { down.uniforms.t.value = src.texture; down.uniforms.first.value = i ? 0 : 1; down.uniforms.px.value.set(1 / src.width, 1 / src.height); this.pass(down, m); src = m; });
    for (let i = this.levels - 1; i > 0; i--) { up.uniforms.t.value = this.mips[i].texture; up.uniforms.px.value.set(1 / this.mips[i].width, 1 / this.mips[i].height); up.uniforms.k.value = .95; this.pass(up, this.mips[i - 1], false); }
    F.t.value = main.texture; F.d.value = main.depthTexture; F.a.value = this.aoB.texture; F.b.value = this.mips[0].texture; F.ipv.value.copy(pv).invert(); F.pv.value.copy(this.prev || pv); this.prev = o.cut ? pv : pv.clone(); if (o.cut) F.pv.value.copy(pv); F.aoOn.value = this.opt.ao ? 1 : 0; F.mb.value = this.opt.blur ? .42 * Math.min(1.2, .0167 / Math.max(o.dt || .0167, .004)) : 0; F.exposure.value = o.exposure; F.boost.value = o.boost || 0; F.time.value = o.time % 100; F.rain.value = o.lensRain || 0; F.hurt.value = o.hurt || 0; F.fade.value = o.fade ?? 1;
    const s = o.sunDir.clone().multiplyScalar(500).add(cam.position).project(cam), vis = this.opt.shafts && s.z < 1 && Math.abs(s.x) < 1.4 && Math.abs(s.y) < 1.4; F.sunP.value.set(s.x * .5 + .5, s.y * .5 + .5); F.sunC.value.copy(o.sunCol); F.shaft.value = vis ? o.shaft : 0; this.pass(fin, null); }
}
