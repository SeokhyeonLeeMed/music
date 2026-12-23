// 3D 풍경 도구: 모든 야외 풍경이 함께 쓰는 빛·안개·하늘·물·나무·날씨. 그림 파일 없이 코드로 만든다.
// 단위는 m. +X 동쪽, −Z 북쪽. 색은 선형(THREE.Color가 sRGB를 바꿔 준다).
import * as T from './three.js';
import { View } from './flat-land.js';
import { clouds } from './flat-cloud.js';

export const V3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export const C = (hex) => new T.Color(hex);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const DEG = Math.PI / 180;
/** 방위(북 0, 동 90)·고도(도) → 방향 */
export const dirOf = (az, alt = 0) => { const a = az * Math.PI / 180, h = alt * Math.PI / 180; return V3(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)); };
export function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** 부드러운 2차원 잡음(0~1)과 겹친 잡음 */
const H = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x, y) { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return lerp(lerp(H(i, j), H(i + 1, j), u), lerp(H(i, j + 1), H(i + 1, j + 1), u), v); }
export function fbm(x, y, o = 5) { let a = 0.5, s = 0; for (let k = 0; k < o; k++) { s += a * noise(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; a *= 0.5; } return s; }

// ═════════ 셰이더 공통 ═════════
export const GLSL = `
uniform vec3 uSun, uSunCol, uSky, uGnd, uFog, uGlow; uniform float uFogK, uTime, uWet, uSnow, uFlash;
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int k=0;k<5;k++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; a*=.5; } return s; }
float fbm3(vec2 p){ float a=.5,s=0.; for(int k=0;k<3;k++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; a*=.5; } return s; }
vec3 light(vec3 n,float sh){ return uSunCol*max(dot(n,uSun),0.)*sh + mix(uGnd,uSky,n.y*.5+.5) + vec3(.55,.62,.8)*uFlash; }
vec3 haze(vec3 c,vec3 wp){ vec3 d=wp-cameraPosition; float L=length(d); d/=L; float k=1.-exp(-L*uFogK*exp(-max(wp.y,0.)*.0012));
  vec3 f=uFog+uGlow*pow(max(dot(d,normalize(uSun+vec3(0,.02,0))),0.),6.); return mix(c,f,k); }
`;
export function makeEnv() {
  return { uSun: { value: V3(0, 1, 0) }, uSunCol: { value: C('#fff') }, uSky: { value: C('#89a') }, uGnd: { value: C('#333') }, uFog: { value: C('#9ab') }, uGlow: { value: C('#000') },
    uFogK: { value: 0.0002 }, uTime: { value: 0 }, uWet: { value: 0 }, uSnow: { value: 0 }, uFlash: { value: 0 } };
}
/** 공통 빛·안개를 쓰는 셰이더 재료. vert는 `vec3 p`(물체 좌표)와 `vec3 n`을 고칠 수 있고, frag는 `vec3 col`과 `float a`를 정한다 */
export function mat(env, { u = {}, decl = '', vdecl = '', vert = '', frag = 'col=vec3(.5);', fog = true, ...opt } = {}) {
  return new T.ShaderMaterial({ uniforms: { ...env, ...u }, ...opt,
    vertexShader: `${GLSL}${decl}${vdecl} varying vec3 vP,vN,vL; varying vec2 vU;
      void main(){ vec3 p=position, n=normal; vU=uv; vL=p; mat4 M=modelMatrix;
      #ifdef USE_INSTANCING
        M=modelMatrix*instanceMatrix;
      #endif
      ${vert}
      vec4 w=M*vec4(p,1.); vP=w.xyz; vN=normalize(mat3(M)*(n/vec3(dot(M[0].xyz,M[0].xyz),dot(M[1].xyz,M[1].xyz),dot(M[2].xyz,M[2].xyz)))); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `${GLSL}${decl} varying vec3 vP,vN,vL; varying vec2 vU;
      void main(){ vec3 n=normalize(vN); if(!gl_FrontFacing) n=-n; vec3 col=vec3(0.); float alpha=1.;
      { ${frag} }
      ${fog ? 'col=haze(col,vP);' : ''}
      gl_FragColor=vec4(col,alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }` });
}

// ═════════ 하늘 ═════════
// 해 고도(도)마다 색: 천정, 지평선, 해 둘레 빛, 햇빛, 하늘빛(그늘), 땅빛
const SKY = [
  [-18, '#02040b', '#0a1020', '#000000', '#000000', '#0a1020', '#04060b'],
  [-9, '#060d22', '#1b2440', '#1a0f18', '#000000', '#141d36', '#070a12'],
  [-4, '#13254f', '#6b5570', '#8a3c22', '#000000', '#2a3558', '#0e1018'],
  [0, '#294a82', '#d08a66', '#d8662c', '#5a1f08', '#46567c', '#1a1716'],
  [4, '#3565a6', '#e0b28a', '#d07a3a', '#ff9a4c', '#5b7299', '#2a2420'],
  [12, '#2f6fbd', '#c3d0d8', '#6a5030', '#ffd6a0', '#7c90a8', '#3a362f'],
  [40, '#1f62b8', '#a9c6e0', '#302a20', '#fff1dc', '#8ba2ba', '#4a463e'],
].map(([a, ...c]) => [a, ...c.map(C)]);
export function skyAt(alt) {
  let i = 0;
  while (i < SKY.length - 2 && alt > SKY[i + 1][0]) i++;
  const t = clamp((alt - SKY[i][0]) / (SKY[i + 1][0] - SKY[i][0]));
  const [zen, hor, glow, sun, sky, gnd] = SKY[i].slice(1).map((c, k) => c.clone().lerp(SKY[i + 1][k + 1], t));
  return { zen, hor, glow, sun, sky, gnd, night: 1 - smooth(-9, 1, alt) };
}
export class Sky {
  constructor(env) {
    this.u = { zen: { value: C('#124') }, hor: { value: C('#89a') }, glow: { value: C('#000') }, disc: { value: C('#fff') }, cover: { value: 0.3 }, cloudLit: { value: C('#fff') }, cloudDark: { value: C('#778') },
      stars: { value: 0 }, milky: { value: 0 }, moon: { value: V3(0, -1, 0) }, moonLit: { value: V3(1, 0, 0) }, moonOn: { value: 0 }, wind: { value: 1 }, moonR: { value: 0.0145 }, sunD: { value: V3(0, -1, 0) }, tC: { value: null }, cOn: { value: 0 }, cF: { value: V3(0, 0, -1) }, cR: { value: V3(1, 0, 0) } };
    this.env = env;
    const m = mat(env, { u: this.u, side: T.BackSide, depthWrite: false, fog: false,
      decl: 'uniform vec3 zen,hor,glow,disc,cloudLit,cloudDark,moon,moonLit,sunD; uniform float cover,stars,milky,moonOn,wind,moonR,cOn; uniform sampler2D tC; uniform vec3 cF,cR;',
      frag: `vec3 d=normalize(vP-cameraPosition); float y=max(d.y,0.);
      float sd=dot(d,sunD);
      col=mix(hor,zen,1.-exp(-y*5.4)); col=mix(col,hor*1.06,exp(-y*16.)*.5);
      col+=glow*(pow(max(sd,0.),5.)*exp(-y*3.5)+.55*pow(max(sd,0.),60.));
      // 별·은하수
      if(stars>.001){ vec3 q=d; float s=0.; for(int k=0;k<2;k++){ vec2 g=vec2(atan(q.x,-q.z)*(k==0?70.:150.),asin(clamp(q.y,-1.,1.))*(k==0?70.:150.)); vec2 id=floor(g); vec2 r=h22(id+float(k)*41.); vec2 o=fract(g)-.2-.6*r; float b=pow(h21(id*1.7+3.),k==0?9.:14.); s+=b*smoothstep(.13,.0,length(o))*(1.2+.5*sin(uTime*(1.+r.x*2.)+r.y*40.)); }
        vec3 ax=normalize(vec3(.86,.42,.22)); float b=dot(d,ax); vec2 mp=vec2(dot(d,normalize(cross(ax,vec3(0,1,0)))),dot(d,cross(ax,normalize(cross(ax,vec3(0,1,0))))))*3.;
        float band=exp(-b*b*22.); float n1=fbm(mp*2.+4.), n2=fbm(mp*4.6+vec2(b*6.,2.));
        float mw=band*(.25+1.3*n1)*smoothstep(.25,.62,n2+.18*(1.-band)); vec3 mc=mix(vec3(.28,.34,.55),vec3(.66,.60,.66),smoothstep(.3,.9,band*n1*1.6));
        col+=(vec3(.8,.88,1.)*s*(1.+2.*band*milky)+mc*mw*.24*milky+vec3(.7,.8,1.)*step(.9965,h21(floor(vec2(atan(d.x,-d.z),asin(d.y))*420.)))*band*milky*.35)*stars*smoothstep(0.,.18,y); }
      // 해
      float sun=smoothstep(.99986,.99993,sd); col+=disc*(sun*18.+.35*pow(max(sd,0.),900.)+.08*pow(max(sd,0.),120.));
      // 달(위상대로)
      if(moonOn>.001){ float md=dot(d,moon); vec3 r=normalize(cross(vec3(0,1,0),moon)),up=cross(moon,r); vec2 m=vec2(dot(d,r),dot(d,up))/moonR; float mr=length(m);
        if(md>0.){ if(mr<1.){ vec3 mn=normalize(vec3(m,sqrt(1.-mr*mr))); vec3 wn=r*mn.x+up*mn.y-moon*mn.z; float l=smoothstep(-.06,.25,dot(wn,moonLit)); float tex=.72+.28*smoothstep(.35,.62,fbm(m*2.1+3.)); float e=smoothstep(1.,.93,mr); col=mix(col,vec3(1.,.97,.9)*tex*(l*1.5+.015)*mix(.5,1.,moonOn)+col*(1.-l),e*moonOn); }
          col+=vec3(.5,.6,.8)*moonOn*(.10*exp(-mr*.16)+.05*exp(-mr*.035)); } }
      // 구름: 높은 엷은 층은 여기서 흐르고, 뭉게구름은 미리 구운 그림(tC: r 밝기, g 멀어서 흐린 정도, a 가림)을 하늘에 편다
      if(d.y>.004){ vec2 cp=d.xz/(d.y+.09); float t=uTime*.004*wind;
        float hi=fbm(cp*vec2(.55,1.5)+t*.6+9.); col=mix(col,cloudLit*.9+glow*pow(max(sd,0.),3.)*.7,smoothstep(.5,.95,hi)*.35*smoothstep(0.,.2,d.y)*(1.-cover*.6));
        float cz=dot(d,cF); if(cOn>.001&&cz>.1){ vec2 uv=vec2(.5+dot(d,cR)/cz*.5,d.y/cz/.62); vec4 c=texture2D(tC,uv); float a=c.a*cOn*smoothstep(0.,.06,uv.x)*smoothstep(1.,.94,uv.x)*smoothstep(1.,.9,uv.y);
          if(a>.002){ c.rgb/=max(c.a,.02); float hz=min(c.g,.9), s=clamp((c.r-.5*hz)/(1.-hz),0.,1.); vec3 cc=mix(cloudDark,cloudLit,s)+glow*pow(max(sd,0.),4.)*.9*(.4+.6*s); col=mix(col,mix(cc,hor*1.04,hz),a*.97); } } }
      col+=vec3(.5,.55,.75)*uFlash*(.25+.75*vn(d.xz*4.+uTime));` });
    this.mesh = new T.Mesh(new T.SphereGeometry(1, 48, 32), m);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -10;
    this.mesh.onBeforeRender = (r, s, cam) => { this.mesh.position.setFromMatrixPosition(cam.matrixWorld); this.mesh.scale.setScalar(cam.far * 0.9); this.mesh.updateMatrixWorld(); this.mesh.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse, this.mesh.matrixWorld); };
  }
  /** 구름 그림을 프레임마다 조금씩 굽는다. 해가 5도쯤 움직이거나 구름 양이 바뀌면 새로 굽고 서서히 갈아 끼운다. 굽는 중이면 true */
  step(cam, dt) {
    const u = this.u, d = u.sunD.value, sun = d.y > -0.1, alt = Math.asin(clamp(d.y, -1, 1)) / DEG, saz = Math.atan2(d.x, -d.z) / DEG, key = `${Math.round(this.cl * 7)}|${Math.round(this.gloom * 4)}|${sun ? `${Math.round(alt / 5)},${Math.round(saz / 6)}` : 'n'}`;
    if (key !== this.cKey && !this.job) {
      this.cKey = key; if (this.cAz === undefined) { const f = cam.getWorldDirection(V3()); this.cAz = Math.atan2(f.x, -f.z) / DEG; u.cF.value.copy(dirOf(this.cAz)); u.cR.value.copy(dirOf(this.cAz + 90)); }
      const F = 640, V = new View(F * 2, 700, { az: this.cAz, hz: F * 0.62, fov: 2 * Math.atan(350 / F) / DEG }), c = document.createElement('canvas'), m = u.moon.value; c.width = F * 2; c.height = Math.round(F * 0.62);
      const at = sun ? V.sky(saz, alt) : u.moonOn.value > 0.1 ? V.sky(Math.atan2(m.x, -m.z) / DEG, Math.asin(m.y) / DEG) : null, cl = this.cl;
      this.job = { c, it: clouds(c.getContext('2d'), V, { cover: 0.12 + cl * 0.86, heap: clamp((cl - 0.1) * 1.5) * (1 - this.gloom * 0.8) * (sun ? 1 : 0.6), sun: at, lit: [255, 0, 0], mid: [128, 0, 0], dark: [0, 0, 0], haze: [128, 255, 0], seed: this.seed ?? Math.floor(Date.now() / 7.2e6) % 90 + 2, res: F * 2 }) };
    }
    const J = this.job; if (J && !J.done) { const t = performance.now(); while (performance.now() - t < 7) if (J.it.next().done) { J.done = true; break; } }
    if (J?.done) { u.cOn.value -= dt * 1.2; if (u.cOn.value <= 0) { u.tC.value?.dispose(); const x = u.tC.value = new T.CanvasTexture(J.c); x.premultiplyAlpha = true; x.generateMipmaps = false; x.minFilter = T.LinearFilter; u.cOn.value = 0; this.job = null; } } else if (u.tC.value && u.cOn.value < 1) u.cOn.value = Math.min(1, u.cOn.value + dt * 0.8); else return !!J;
    return true;
  }
  /** 해 고도·방위, 구름(0~1), 비·눈으로 흐린 정도(0~1)로 하늘과 빛을 한꺼번에 정한다 */
  set({ alt, az, cover = 0.2, gloom = 0, tint = null, moon = null, stars = 1, milky = 0, fogK = 0.00012 }) {
    const s = skyAt(alt), e = this.env, u = this.u, day = 1 - s.night;
    const grey = C('#8d99a6').multiplyScalar(0.12 + 0.75 * day);
    const g = clamp(Math.max(gloom, (cover - 0.75) * 2.2));
    if (tint) for (const k of ['zen', 'hor', 'glow', 'sun', 'sky']) if (tint[k]) s[k].copy(tint[k]);
    u.zen.value.copy(s.zen).lerp(grey.clone().multiplyScalar(0.7), g * 0.9);
    u.hor.value.copy(s.hor).lerp(grey, g * 0.85);
    u.glow.value.copy(s.glow).multiplyScalar(1 - g * 0.92);
    u.disc.value.copy(s.sun).multiplyScalar((1 - g) * (alt > -1.5 ? 1 : 0));
    u.cover.value = cover; this.cl = clamp(cover); this.gloom = clamp(gloom);
    u.cloudLit.value.copy(s.sun).multiplyScalar(0.55).add(s.sky.clone().multiplyScalar(0.95 + 0.75 * day)).add(s.glow.clone().multiplyScalar(0.25)).lerp(grey.clone().multiplyScalar(1.1), g * 0.8);
    u.cloudDark.value.copy(s.sky).multiplyScalar(0.62).lerp(grey.clone().multiplyScalar(0.55), g * 0.8);
    u.stars.value = stars * smooth(-4, -12, alt) * (1 - cover * 0.85) * (1 - g);
    u.milky.value = milky;
    const sunUp = alt > -1;
    e.uSun.value.copy(sunUp ? dirOf(az, Math.max(alt, 0.5)) : moon?.alt > 3 ? dirOf(moon.az, moon.alt) : dirOf(az, 6));
    u.sunD.value.copy(dirOf(az, alt)); // 원반은 실제 고도대로 진다(빛 방향만 0.5도에서 멈춤)
    e.uSunCol.value.copy(sunUp ? s.sun.clone().multiplyScalar(2.3 * (1 - g * 0.9)) : C('#8fb0e8').multiplyScalar(moon?.alt > 3 ? 0.22 * (0.25 + 0.75 * (moon.frac ?? 1)) * (1 - g) : 0));
    if (moon && moon.alt > -1) { u.moon.value.copy(dirOf(moon.az, moon.alt)); u.moonLit.value.copy(moon.lit || dirOf(az, alt)); u.moonOn.value = lerp(1, 0.4, day) * (1 - g); } else u.moonOn.value = 0;
    e.uSky.value.copy(s.sky).multiplyScalar(0.85).lerp(grey.clone().multiplyScalar(0.8), g * 0.8);
    e.uGnd.value.copy(s.gnd).multiplyScalar(0.8);
    e.uFog.value.copy(u.hor.value).multiplyScalar(0.94);
    e.uGlow.value.copy(u.glow.value).multiplyScalar(0.8);
    e.uFogK.value = fogK;
    this.night = s.night; this.day = day;
    return s;
  }
}

// ═════════ 물(거울에 비친 풍경 + 잔물결) ═════════
export class Water {
  constructor(env, geo, { level = 0, rough = 1, scale = 1, deep = '#0b2230', clarity = 0, ice = 0, res = 0.5, streak = 1, decl = '', body = '', u = {}, transparent = false } = {}) {
    this.level = level; this.res = res;
    this.rt = new T.WebGLRenderTarget(16, 16, { type: T.HalfFloatType, samples: 0 });
    this.cam = new T.PerspectiveCamera();
    this.u = { tR: { value: this.rt.texture }, mR: { value: new T.Matrix4() }, deep: { value: C(deep) }, rough: { value: rough }, sc: { value: scale }, ice: { value: ice }, stk: { value: streak }, drops: { value: 0 }, ...u };
    const m = mat(env, { u: this.u, transparent, decl: `uniform sampler2D tR; uniform mat4 mR; uniform vec3 deep; uniform float rough,sc,ice,drops,stk; varying vec4 vR; ${decl}
      vec2 rip(vec2 p,float t){ vec2 s=vec2(0.); float a=1.; for(int k=0;k<4;k++){ float e=.12; float c=vn(p+vec2(t,t*.7)); s+=a*vec2(vn(p+vec2(e,0.)+vec2(t,t*.7))-c,vn(p+vec2(0.,e)+vec2(t,t*.7))-c)/e; p=mat2(1.5,1.1,-1.1,1.5)*p; t*=-1.25; a*=.52; } return s; }
      vec2 rings(vec2 p){ vec2 s=vec2(0.); for(int k=0;k<2;k++){ vec2 q=p*(k==0?1.3:2.1)+float(k)*7.7; vec2 id=floor(q); vec2 r=h22(id); float t=fract(uTime*(.8+.5*r.x)+r.y); vec2 o=fract(q)-.3-.4*r; float L=length(o); float w=sin((L-t*.42)*46.)*smoothstep(.07,.0,abs(L-t*.42))*(1.-t); s+=o/max(L,.01)*w; } return s; }`,
      vert: 'vec4 wp0=M*vec4(p,1.); vR=mR*wp0;',
      frag: `vec3 V=cameraPosition-vP; float L=length(V); V/=L; vec2 w=vP.xz*sc; float far=1./(1.+L*.0035*sc);
        vec2 r=rip(w*.35+uTime*.02,uTime*.35)*rough*(1.-ice)*far; if(drops>.01) r+=rings(vP.xz)*drops*1.3*smoothstep(60.,8.,L);
        vec3 nn=normalize(vec3(-r.x*.16,1.,-r.y*.16)); float cosv=max(dot(nn,V),0.); float F=.025+.975*pow(1.-cosv,5.);
        vec2 uv=vR.xy/vR.w; vec2 o=r*vec2(.014,.045)*rough; vec3 R=vec3(0.); float W=0.; float j=h21(gl_FragCoord.xy)*.5;
        for(int k=0;k<5;k++){ float t=(float(k)+j-2.)*.5; float q=1.-abs(t)*.55; vec2 st=vec2(.0015*sin(float(k)*9.),t*stk*(.012+.03*rough*(1.-far*.5)))*(1.-ice*.4); R+=min(texture2D(tR,clamp(uv+o*(1.+.5*t)+st,.001,.999)).rgb,vec3(9.))*q; W+=q; } R/=W;
        vec3 base=deep*(uSky*1.4+uSunCol*.10); col=mix(base,R,clamp(F*1.05+.05,0.,1.));
        if(ice>.5){ float cr=fbm(vP.xz*.05); float sn=smoothstep(.42,.72,fbm(vP.xz*vec2(.035,.10)+3.)); vec3 il=light(vec3(0,1,0),1.)*mix(vec3(.55,.68,.78),vec3(.92,.95,1.),sn)*.62; float ln=smoothstep(.012,.0,abs(fbm(vP.xz*.045+9.)-.5))*.5; col=mix(il,R,(1.-sn)*(.18+F*.6)); col=mix(col,vec3(.9)*light(vec3(0,1,0),1.)*.6,ln*(1.-sn)); }
        ${body}` });
    this.mesh = new T.Mesh(geo, m);
    this.mesh.position.y = level;
    this.mesh.frustumCulled = false;
  }
  /** 거울 카메라로 풍경을 한 번 더 그린다(본 그림 직전) */
  reflect(renderer, scene, cam, w, h) {
    const rw = Math.max(16, Math.round(w * this.res)), rh = Math.max(16, Math.round(h * this.res));
    if (rw !== this.rt.width || rh !== this.rt.height) this.rt.setSize(rw, rh);
    const c = this.cam, L = this.level;
    c.projectionMatrix.copy(cam.projectionMatrix); c.far = cam.far; c.near = cam.near;
    const S = new T.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * L, 0, 0, 1, 0, 0, 0, 0, 1);
    // 위아래를 뒤집은 카메라: 세계를 뒤집고(S) 화면도 위아래를 뒤집어 앞면이 그대로 앞면이 되게 한다
    const F = new T.Matrix4().makeScale(1, -1, 1);
    c.matrixWorld.multiplyMatrices(S, cam.matrixWorld).multiply(F);
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    c.position.setFromMatrixPosition(c.matrixWorld);
    c.matrixAutoUpdate = false; c.matrixWorldAutoUpdate = false;
    // 물 아래가 비치지 않게 가까운 면을 수면에 맞춘다(비스듬한 가까운 면)
    const pl = new T.Plane(V3(0, 1, 0), -L + 0.02).applyMatrix4(c.matrixWorldInverse), P = c.projectionMatrix.elements;
    const q = new T.Vector4((Math.sign(pl.normal.x) + P[8]) / P[0], (Math.sign(pl.normal.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    const cp = new T.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant); cp.multiplyScalar(2 / cp.dot(q));
    P[2] = cp.x; P[6] = cp.y; P[10] = cp.z + 1; P[14] = cp.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    this.u.mR.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const hid = scene.userData.noReflect || [];
    const was = hid.map((o) => o.visible); hid.forEach((o) => { o.visible = false; });
    this.mesh.visible = false;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(scene, c); renderer.setRenderTarget(prev);
    this.mesh.visible = true; hid.forEach((o, i) => { o.visible = was[i]; });
  }
  dispose() { this.rt.dispose(); }
}

// ═════════ 나무·풀 ═════════
const texCache = new Map();
function canvasTex(key, w, h, draw) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}
/** 잎 뭉치 한 장(빨강 = 밝기, 투명 = 모양). 색은 재료가 정한다 */
function leafTex(kind) {
  return canvasTex(`leaf-${kind}`, 256, 256, (g, W) => {
    const R = rng(kind.length * 77 + 5);
    const n = { blossom: 95, broad: 80, maple: 70, ginkgo: 80, needle: 0, bush: 90 }[kind] ?? 80;
    if (kind === 'bare') { // 잎 진 나무 한 그루
      g.lineCap = 'round'; const go = (x, y, a, L, w, k) => { const X = x + Math.cos(a) * L, Y = y + Math.sin(a) * L, v = 90 + R() * 130 | 0; g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = Math.max(0.9, w); g.beginPath(); g.moveTo(x, y); g.lineTo(X, Y); g.stroke(); if (k < 8) { const m = k < 2 ? 3 : 2; for (let i = 0; i < m; i++) go(X, Y, a + (i - (m - 1) / 2) * (0.5 + R() * 0.35) + (R() - 0.5) * 0.25, L * (0.72 + R() * 0.14), w * 0.62, k + 1); } };
      go(128, 254, -1.57, 48, 7, 0); return;
    }
    if (kind === 'needle') { // 가문비 가지 한 장: 가운데 줄기에서 양옆으로 처진 잔가지
      for (let i = 0; i < 40; i++) { const y = 14 + (i / 40) * 228, L = (y / 256) * 96 + 12; for (const s of [-1, 1]) { const v = 110 + R() * 120 | 0; g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1.8; g.beginPath(); g.moveTo(128, y - 12); g.quadraticCurveTo(128 + s * L * 0.5, y - 6, 128 + s * L * (0.8 + R() * 0.3), y + 12 + R() * 10); g.stroke();
        for (let k = 0; k < 7; k++) { const t = 0.2 + k / 8, x0 = 128 + s * L * t, y0 = y - 8 + 16 * t; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + s * 6, y0 + 9 + R() * 5); g.stroke(); } } }
      return;
    }
    for (let i = 0; i < n; i++) {
      const a = R() * 6.283, r = Math.sqrt(R()) * 104, x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r, s = kind === 'blossom' ? 9 + R() * 7 : 12 + R() * 9, v = 95 + R() * 160 | 0;
      g.save(); g.translate(x, y); g.rotate(R() * 6.283); g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath();
      if (kind === 'blossom') { for (let k = 0; k < 5; k++) { const b = k * 1.2566; g.ellipse(Math.cos(b) * s * 0.55, Math.sin(b) * s * 0.55, s * 0.55, s * 0.4, b, 0, 6.3); } }
      else if (kind === 'maple') { for (let k = 0; k <= 14; k++) { const b = -2.5 + k * 5 / 14, rr = s * (k % 2 ? 0.45 : 1.15); g.lineTo(Math.cos(b) * rr, Math.sin(b) * rr); } }
      else if (kind === 'ginkgo') { g.moveTo(0, s * 0.8); g.quadraticCurveTo(-s, 0, -s * 0.8, -s * 0.5); g.quadraticCurveTo(0, -s, s * 0.8, -s * 0.5); g.quadraticCurveTo(s, 0, 0, s * 0.8); }
      else { g.moveTo(-s, 0); g.quadraticCurveTo(0, -s * 0.62, s, 0); g.quadraticCurveTo(0, s * 0.62, -s, 0); }
      g.fill(); g.restore();
    }
  });
}
const _m = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler();
/** 가지치기: 가지(이어진 점과 굵기) 목록과 잎 자리. 갈래 가운데 가장 곧게 뻗은 것은 어미 가지를 그대로 잇는다(main) */
function grow(seed, { h = 9, spread = 0.62, levels = 6, r0 = 0.32, trunk = 0.26, droop = 0, up = 0.12 }) {
  const R = rng(seed), limbs = [], tips = [];
  const go = (p, d, L, r, k, from) => {
    const n = k === 0 ? 3 : 2, me = { p: [p.clone()], r: [r], from, d: d.clone(), last: k >= levels }; let q = p.clone(), dir = d.clone(); limbs.push(me);
    for (let i = 0; i < n; i++) { const e = q.clone().addScaledVector(dir, L / n); me.p.push(e.clone()); me.r.push(r * (1 - 0.28 * (i + 1) / n)); q = e; dir.add(V3((R() - 0.5) * 0.3, up * 0.4 - droop * k * 0.05, (R() - 0.5) * 0.3)).normalize(); if (k >= levels - 3) tips.push([q.clone(), k]); }
    if (k >= levels) return me;
    const m = k === 0 ? 4 : R() < 0.45 ? 3 : 2, a0 = R() * 6.283, kids = [];
    for (let i = 0; i < m; i++) { const a = a0 + i * 6.283 / m + R() * 0.7, s = spread * (0.65 + R() * 0.6), ax = Math.abs(dir.y) < 0.9 ? V3(0, 1, 0) : V3(1, 0, 0); const u = ax.cross(dir).normalize(), v = dir.clone().cross(u); kids.push(go(q, dir.clone().addScaledVector(u, Math.cos(a) * s).addScaledVector(v, Math.sin(a) * s).add(V3(0, up - droop * k * 0.08, 0)).normalize(), L * (0.7 + R() * 0.14), r * 0.62, k + 1, me)); }
    kids.reduce((a, b) => (b.d.dot(dir) > a.d.dot(dir) ? b : a)).main = true;
    return me;
  };
  go(V3(0, 0, 0), V3((R() - 0.5) * 0.16, 1, (R() - 0.5) * 0.16).normalize(), h * trunk, r0, 0, null);
  return { limbs, tips };
}
/**
 * 가지마다 휘어지는 관 하나. 마디에서 끊기지 않게 고리를 이웃과 함께 쓰고, 갈래는 이렇게 잇는다:
 * main은 어미 끝의 고리(방향·굵기·결)를 그대로 물려받고, 곁가지는 어미 속에서 굵게 시작해 제 굵기로 가늘어진다.
 */
function branchGeo(limbs, minR = 0) {
  const pos = [], nor = [], idx = [], uv = [], H = V3(), N = V3();
  for (const b of limbs) {
    if (b.r[0] < minR) continue;
    const f = b.from, P = b.p.map((x) => x.clone()), rr = [...b.r], m = P.length; let u = null, t0 = P[1].clone().sub(P[0]).normalize();
    if (f?.end) { t0 = f.end.t.clone(); if (b.main) { rr[0] = f.end.r; u = f.end.u.clone(); } else { P[0].addScaledVector(t0, -f.end.r * 0.7); t0.lerp(b.d, 0.55).normalize(); rr[0] = Math.min(f.end.r * 0.92, b.r[0] * 1.3); } }
    if (b.last) rr[m - 1] *= 0.4;
    const tan = P.map((x, i) => (i === 0 ? t0 : i === m - 1 ? x.clone().sub(P[i - 1]).normalize() : P[i + 1].clone().sub(P[i - 1]).normalize()));
    const n = b.main && f.n && b.r[0] > 0.03 ? f.n : b.r[0] > 0.12 ? 12 : b.r[0] > 0.04 ? 7 : b.r[0] > 0.012 ? 5 : 3, sub = b.r[0] > 0.12 ? 6 : b.r[0] > 0.03 ? 4 : 2; b.n = n;
    if (!u) u = (Math.abs(t0.y) < 0.9 ? V3(0, 1, 0) : V3(1, 0, 0)).cross(t0).normalize();
    const o = pos.length / 3; let rows = 0, T1 = t0, rad = rr[0];
    for (let i = 0; i < m - 1; i++) for (let s = i ? 1 : 0; s <= sub; s++) {
      const x = s / sub, x2 = x * x, x3 = x2 * x, L = P[i].distanceTo(P[i + 1]), a = P[i], c = P[i + 1], ta = tan[i], tc = tan[i + 1];
      H.copy(a).multiplyScalar(2 * x3 - 3 * x2 + 1).addScaledVector(ta, (x3 - 2 * x2 + x) * L).addScaledVector(c, 3 * x2 - 2 * x3).addScaledVector(tc, (x3 - x2) * L);
      T1 = a.clone().multiplyScalar(6 * x2 - 6 * x).addScaledVector(ta, (3 * x2 - 4 * x + 1) * L).addScaledVector(c, 6 * x - 6 * x2).addScaledVector(tc, (3 * x2 - 2 * x) * L).normalize();
      u.addScaledVector(T1, -u.dot(T1)).normalize(); const v = T1.clone().cross(u);
      rad = lerp(rr[i], rr[i + 1], i ? x : f ? 1 - (1 - x) * (1 - x) : x); const q = !f && i === 0 ? rad * (1 + 0.45 * (1 - x) * (1 - x)) : rad; // 밑동은 땅에서 조금 벌어진다
      for (let k = 0; k <= n; k++) { const w = k / n * 6.28319; N.copy(u).multiplyScalar(Math.cos(w)).addScaledVector(v, Math.sin(w)); pos.push(H.x + N.x * q, H.y + N.y * q, H.z + N.z * q); nor.push(N.x, N.y, N.z); uv.push(k / n, x); }
      rows++;
    }
    b.end = { t: T1.clone(), u: u.clone(), r: rad };
    for (let i = 0; i < rows - 1; i++) for (let k = 0; k < n; k++) { const e = o + i * (n + 1) + k, g = e + n + 1; idx.push(e, g, e + 1, e + 1, g, g + 1); }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
export function barkMat(env, color = '#4a3a30', frost = 0) {
  return mat(env, { side: T.DoubleSide, u: { bark: { value: C(color) }, frost: { value: frost } }, decl: 'uniform vec3 bark; uniform float frost;',
    frag: 'float bu=abs(vU.x*2.-1.); float t=fbm3(vec2(bu*4.5,vP.y*3.))*.65+vn(vec2(bu*17.,vP.y*2.6+bu*3.))*.35; vec3 b=bark*(.55+.9*t); b=mix(b,vec3(.86,.9,.96),smoothstep(.25,.8,n.y+t*.3)*max(frost,uSnow)); col=b*light(n,1.);' });
}
export function leafMat(env, kind, { sway = 1, cut = 0.42 } = {}) {
  return mat(env, { side: T.DoubleSide, u: { tL: { value: leafTex(kind) }, sway: { value: sway }, uWind: { value: 1 } }, decl: `#define AO ${kind === 'needle' ? 'mix(1.15,.34,vU.y)' : '1.'}\n#define SNOW ${kind === 'needle' ? 'smoothstep(.50,.78,cl*.7+t.r*.22+cn.y*.24)*(1.-.75*vU.y)*.95' : kind === 'bare' ? 't.r*.42' : 'smoothstep(.0,.7,cn.y+t.r*.3)*.9'}\n uniform sampler2D tL; uniform float sway,uWind; varying vec3 vC,vCN;`, vdecl: 'attribute vec3 iCol,iNor;',
    vert: `vC=iCol; vCN=normalize(mat3(modelMatrix)*iNor); vec4 c0=M*vec4(0.,0.,0.,1.); float ph=dot(c0.xyz,vec3(.7,.3,.9)); M[3].xyz+=vec3(sin(uTime*1.3+ph),.4*sin(uTime*1.9+ph*1.7),cos(uTime*1.1+ph))*.05*sway*uWind;`,
    frag: `vec4 t=texture2D(tL,vU); t.rgb/=max(t.a,.3); if(t.a<${cut.toFixed(2)}) discard; vec3 cn=normalize(vCN+n*.35); float d=max(dot(cn,uSun)*.6+.4,0.); vec3 V=normalize(cameraPosition-vP); float tr=pow(max(dot(-V,uSun),0.),3.)*.8;
      float cl=fbm3(vP.xz*.9+vP.y*vec2(.7,1.1)); vec3 alb=vC*(.35+.95*t.r)*(.42+1.1*cl)*AO; alb=mix(alb,vec3(.86,.90,.98),uSnow*SNOW); col=alb*(uSunCol*(d*d*.85+tr)+mix(uGnd,uSky,cn.y*.5+.5)*(.55+.45*smoothstep(-.8,.6,cn.y))+vec3(.5,.6,.8)*uFlash);` });
}
/** 잎 넣기: list = [{m: Matrix4, col: Color, nor: Vector3}] */
export function leafMesh(list, material) {
  const g = new T.PlaneGeometry(1, 1), n = list.length, col = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  const mesh = new T.InstancedMesh(g, material, n);
  list.forEach((l, i) => { mesh.setMatrixAt(i, l.m); l.col.toArray(col, i * 3); l.nor.toArray(nor, i * 3); });
  g.setAttribute('iCol', new T.InstancedBufferAttribute(col, 3)); g.setAttribute('iNor', new T.InstancedBufferAttribute(nor, 3));
  mesh.frustumCulled = false;
  return mesh;
}
/** 활엽수 한 그루: 가지 + 잎(cols 중에서). leaves=0이면 잎 진 나무 */
export function tree(env, { seed = 1, kind = 'broad', cols = ['#4c7a34'], leaves = 1, size = 1.3, bark = '#4a3a30', frost = 0, minR = 0, material = null, ...o }) {
  const { limbs, tips } = grow(seed, o), R = rng(seed + 9), G = new T.Group();
  G.add(new T.Mesh(branchGeo(limbs, minR), barkMat(env, bark, frost)));
  if (leaves > 0) {
    const cs = cols.map(C), ctr = V3(); tips.forEach(([p]) => ctr.add(p)); ctr.multiplyScalar(1 / tips.length); ctr.y -= (o.h || 9) * 0.12;
    const list = [];
    for (const [p, k] of tips) { const n = Math.max(1, Math.round(leaves * (k >= (o.levels || 6) ? 2 : 1))); for (let i = 0; i < n; i++) { if (R() > leaves) continue; if (noise(p.x * 0.8 + seed, p.z * 0.8 + p.y * 0.7) < 0.3) continue; const q = p.clone().add(V3((R() - 0.5), (R() - 0.5) * 0.8, (R() - 0.5)).multiplyScalar(size * 1.5)), s = size * (0.7 + R() * 0.7);
      _m.compose(q, _q.setFromEuler(_e.set((R() - 0.5) * 1.6, R() * 6.283, R() * 6.283)), V3(s, s, s));
      const c = cs[R() * cs.length | 0].clone().multiplyScalar(0.8 + R() * 0.4); list.push({ m: _m.clone(), col: c, nor: q.clone().sub(ctr).normalize() }); } }
    G.add(leafMesh(list, material || leafMat(env, kind)));
  }
  return G;
}
/** 가문비 숲: 자리마다 한 그루([x, y, z, 높이]). 가지 장을 층층이 돌려 붙인다 */
export function spruces(env, spots, { seed = 3, col = ['#1f3d2c', '#2a4a33'], layers = 15, per = 7 } = {}) {
  const R = rng(seed), list = [], cs = col.map(C), trunks = [];
  for (const [x, y, z, h] of spots) {
    const tint = 0.8 + R() * 0.4, lay = Math.round(layers * clamp(h / 12, 0.6, 1.3));
    trunks.push(new T.Matrix4().compose(V3(x, y + h * 0.45, z), new T.Quaternion(), V3(h * 0.014, h * 0.9, h * 0.014)));
    for (let l = 0; l < lay; l++) { const t = (l + 0.4) / lay, yy = h * (0.1 + 0.9 * t), rad = h * 0.2 * Math.pow(1 - t, 0.85) + 0.08 * h * (1 - t) * R() + h * 0.012; for (let i = 0; i < per; i++) { const a = i / per * 6.283 + l * 1.1 + R() * 0.5, L = rad * (0.8 + R() * 0.45);
      const d = V3(Math.cos(a), 0, Math.sin(a)), tilt = 0.45 + 0.35 * (1 - t);
      // 가지 장: 세로축이 줄기에서 바깥·아래로
      const Y = V3(-d.x, tilt, -d.z).normalize(), X = V3(-d.z, 0, d.x), Z = X.clone().cross(Y);
      const m = new T.Matrix4().makeBasis(X.multiplyScalar(L * 1.05), Y.multiplyScalar(L * 1.25), Z).setPosition(x + d.x * L * 0.5, y + yy - L * tilt * 0.42, z + d.z * L * 0.5);
      list.push({ m, col: cs[R() * cs.length | 0].clone().multiplyScalar(tint * (0.7 + 0.5 * t)), nor: V3(d.x, 0.55 + t * 0.5, d.z).normalize() }); } }
  }
  const G = new T.Group(), tm = new T.InstancedMesh(new T.CylinderGeometry(0.35, 1, 1, 6), barkMat(env, '#3a2e26'), trunks.length);
  trunks.forEach((m, i) => tm.setMatrixAt(i, m)); tm.frustumCulled = false;
  G.add(tm, leafMesh(list, leafMat(env, 'needle', { sway: 0.35, cut: 0.3 })));
  return G;
}
/** 풀밭: spots [x,y,z,크기]. 칼날 몇 장씩 */
export function grass(env, spots, { seed = 5, cols = ['#4f7a35', '#6b8f45'], tip = '#a7b86a', wind = 1 } = {}) {
  const R = rng(seed), pos = [], uv = [], idx = [];
  for (let b = 0; b < 7; b++) { const a = b * 0.9, x = Math.cos(a * 3) * 0.12 * (b % 3), z = Math.sin(a * 2.3) * 0.12 * (b % 3), w = 0.022, hh = 0.6 + 0.4 * ((b * 37 % 10) / 10), lx = Math.cos(a) * 0.28, lz = Math.sin(a) * 0.28, o = pos.length / 3;
    for (let k = 0; k <= 3; k++) { const t = k / 3, ww = w * (1 - t * 0.9); for (const s of [-1, 1]) { pos.push(x + lx * t * t + Math.sin(a) * ww * s, hh * t * (1 - 0.12 * t), z + lz * t * t - Math.cos(a) * ww * s); uv.push((s + 1) / 2, t); } }
    for (let k = 0; k < 3; k++) { const i = o + k * 2; idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const cs = cols.map(C), col = new Float32Array(spots.length * 3);
  const m = mat(env, { side: T.DoubleSide, u: { tipC: { value: C(tip) }, uWind: { value: wind } }, decl: 'uniform vec3 tipC; uniform float uWind; varying vec3 vC;', vdecl: 'attribute vec3 iCol;',
    vert: 'vC=iCol; vec3 c0=(M*vec4(0.,0.,0.,1.)).xyz; float gu=vn(c0.xz*.13-vec2(uTime*.5,uTime*.2)); float b=(.2+gu*.75+.09*sin(uTime*1.6+c0.x*2.+c0.z*1.4))*uWind*.36*uv.y*uv.y; p.x+=b; p.y-=b*b*.5;',
    frag: 'vec3 al=mix(vC*.38,mix(vC,tipC,vU.y*.7),vU.y); al=mix(al,vec3(.9,.93,1.),uSnow*smoothstep(.3,1.,vU.y)*.7); vec3 V=normalize(cameraPosition-vP); col=al*(light(vec3(0,1,0),1.)*(.35+.65*vU.y)+uSunCol*pow(max(dot(-V,uSun),0.),4.)*.6*vU.y);' });
  const mesh = new T.InstancedMesh(g, m, spots.length);
  spots.forEach(([x, y, z, s], i) => { mesh.setMatrixAt(i, _m.compose(V3(x, y, z), _q.setFromEuler(_e.set(0, R() * 6.283, 0)), V3(s, s * (0.75 + R() * 0.5), s))); cs[R() * cs.length | 0].clone().multiplyScalar(0.75 + R() * 0.5).toArray(col, i * 3); });
  g.setAttribute('iCol', new T.InstancedBufferAttribute(col, 3)); mesh.frustumCulled = false;
  return mesh;
}
/** 바위 하나(씨앗마다 다른 모양) */
export function rockGeo(seed, detail = 14) {
  const g = new T.SphereGeometry(1, detail * 2, detail), p = g.attributes.position, R = rng(seed), o = R() * 50;
  for (let i = 0; i < p.count; i++) { const v = V3().fromBufferAttribute(p, i); const k = 0.72 + 0.5 * fbm(v.x * 1.4 + v.y * 0.9 + o, v.z * 1.4 - v.y * 1.1 + o, 4); v.multiplyScalar(k); v.y *= 0.72; p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}
export function rockMat(env, color = '#6d6a66') {
  return mat(env, { u: { rc: { value: C(color) } }, decl: 'uniform vec3 rc;', frag: 'float t=fbm(vP.xz*2.2+vP.y*3.1); float m=smoothstep(.5,.75,fbm3(vP.xz*1.1+9.))*smoothstep(.2,.8,n.y); vec3 b=rc*(.45+1.*t); b=mix(b,vec3(.18,.24,.10),m*.55*(1.-uSnow)); b*=mix(1.,.55,uWet); b=mix(b,vec3(.9,.94,1.),uSnow*smoothstep(.35,.7,n.y+t*.2)); col=b*light(n,1.);' });
}
/** 땅: h(x,z)로 높이를 정한 네모 격자. paint = 셰이더에서 alb를 정하는 조각 */
export function terrain(env, h, { x0, x1, z0, z1, nx = 160, nz = 160, warpZ = (t) => t, paint = 'alb=vec3(.3,.4,.2);', decl = '', u = {} }) {
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3), idx = [];
  for (let j = 0, o = 0; j <= nz; j++) for (let i = 0; i <= nx; i++, o += 3) { const x = lerp(x0, x1, i / nx), z = lerp(z0, z1, warpZ(j / nz)); pos[o] = x; pos[o + 1] = h(x, z); pos[o + 2] = z; }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1; idx.push(a, c, b, b, c, c + 1); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array((nx + 1) * (nz + 1) * 2), 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new T.Mesh(g, mat(env, { decl, u, side: T.DoubleSide, frag: `vec3 alb=vec3(.3); float sh=1.; ${paint} float nd=smoothstep(40.,3.,length(vP-cameraPosition)); alb*=mix(1.,(.55+.9*vn(vP.xz*21.))*(.75+.5*vn(vP.xz*53.)),nd); col=alb*light(n,sh);` }));
  m.frustumCulled = false;
  return m;
}
/** 먼 산 겹: 카메라 둘레 띠. layers = [거리, 높이, 거칠기, 색] */
export function ridges(env, layers, { az0 = -180, az1 = 180, seed = 0, snow = 0 } = {}) {
  const G = new T.Group();
  layers.forEach(([D, Hh, f, col, bump], k) => {
    const n = 420, pos = [], idx = [], uv = [], nor = [];
    for (let i = 0; i <= n; i++) { const az = lerp(az0, az1, i / n), d = dirOf(az), t = fbm((az + 400) * f + k * 31 + seed, k * 7.7, 6), r = 1 - Math.abs(2 * fbm((az + 90) * f * 2.1 + seed, k * 3 + 2, 4) - 1); const h = Hh * (0.25 + 1.1 * t * t * 1.5 + 0.35 * r * t) + (bump ? bump(az) : 0); const a = D * 0.72; for (const [q, y] of [[a, -20], [D, h]]) { pos.push(d.x * q, y, d.z * q); uv.push(i / n * 60, y / Hh); nor.push(-d.x, 0.6, -d.z); } }
    for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    G.add(new T.Mesh(g, mat(env, { side: T.DoubleSide, u: { mc: { value: C(col) }, sn: { value: snow } }, decl: 'uniform vec3 mc; uniform float sn;',
      frag: `float r=1.-abs(2.*fbm(vec2(vU.x*1.5+vU.y*1.2,vU.y*5.))-1.); float rr=1.-abs(2.*fbm(vec2(vU.x*1.5+vU.y*1.2+.07,vU.y*5.+.05))-1.); r*=.75; rr*=.75; vec3 nn=normalize(n+vec3((r-rr)*7.,0.,(r-rr)*4.)); vec3 b=mc*(.6+.8*r); b=mix(b,vec3(.88,.92,1.),max(sn,uSnow)*smoothstep(.25,.6,vU.y*.5+r*.65)); col=b*light(nn,1.);` })));
  });
  G.children.forEach((m) => { m.frustumCulled = false; });
  return G;
}

// ═════════ 날리는 것들 ═════════
/** 비·눈·꽃잎·낙엽·반딧불·불티: 카메라 앞 상자 안에서 도는 입자. kind마다 모양이 다르다 */
export class Drift {
  constructor(env, kind, n, { box = [40, 24, 40], col = '#fff', size = 1, center = null } = {}) {
    this.u = { box: { value: V3(...box) }, ctr: { value: center || V3() }, pc: { value: C(col) }, amt: { value: 1 }, wind: { value: V3(1, 0, 0.3) }, ps: { value: size }, res: { value: 800 } };
    this.follow = !center;
    const streak = kind === 'rain', g = new T.PlaneGeometry(1, 1), R = rng(n + kind.length), a = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) a[i] = R();
    g.setAttribute('iR', new T.InstancedBufferAttribute(a, 4));
    const move = { rain: 'float sp=17.+5.*iR.w; c.y-=uTime*sp; c.xz+=wind.xz*uTime*2.2;', snow: 'float sp=.7+.9*iR.w; c.y-=uTime*sp; c.xz+=wind.xz*uTime*.5+vec2(sin(uTime*.7+iR.w*40.),cos(uTime*.6+iR.x*40.))*.5;',
      petal: 'c.y-=uTime*(.45+.4*iR.w); c.xz+=wind.xz*uTime*.8+vec2(sin(uTime*.9+iR.w*40.),cos(uTime*.8+iR.x*40.))*.6;', fly: 'c+=vec3(sin(uTime*.31+iR.w*50.)*1.6,sin(uTime*.43+iR.x*50.)*.6,cos(uTime*.27+iR.y*50.)*1.6);', dust: 'c+=vec3(uTime*.06,sin(uTime*.2+iR.w*40.)*.3,uTime*.04);' }[kind];
    this.mesh = new T.InstancedMesh(g, new T.ShaderMaterial({ uniforms: { ...env, ...this.u }, transparent: true, depthWrite: false, side: T.DoubleSide, blending: kind === 'fly' || kind === 'dust' ? T.AdditiveBlending : T.NormalBlending,
      vertexShader: `${GLSL} uniform vec3 box,ctr,wind; uniform float amt,ps; attribute vec4 iR; varying vec2 vU; varying float vA; varying vec4 vI;
        void main(){ vU=uv; vI=iR; vec3 c=iR.xyz*box; ${move} vec3 o=ctr-box*.5; c=mod(c-o,box)+o; vec3 V=c-cameraPosition; float L=length(V); vA=step(iR.w*.999,amt)*smoothstep(.5,2.5,L);
        vec3 X=normalize(cross(V,vec3(0,1,0))),Y=vec3(0,1,0); vec2 s;
        ${streak ? 'Y=normalize(vec3(-wind.x*2.2,18.,-wind.z*2.2)); X=normalize(cross(V,Y)); s=vec2(.006+L*.00055,.5+.5*iR.w)*ps; vA*=smoothstep(26.,4.,L);' : kind === 'petal' ? 'float t=uTime*(1.+iR.x*2.)+iR.y*40.; X=vec3(cos(t),sin(t*.7)*.6,sin(t)); Y=normalize(vec3(sin(t*.6),cos(t*.9),.4)); s=vec2(ps);' : 'Y=normalize(cross(X,V)); s=vec2(ps*(.5+iR.x)*(1.+smoothstep(6.,1.5,L)*1.5));'}
        ${kind === 'fly' ? 'vA*=pow(max(sin(uTime*(.5+iR.x*.5)+iR.y*60.),0.),3.);' : ''}
        gl_Position=projectionMatrix*viewMatrix*vec4(c+X*position.x*s.x+Y*position.y*s.y,1.); }`,
      fragmentShader: `${GLSL} uniform vec3 pc; varying vec2 vU; varying float vA; varying vec4 vI; void main(){ vec2 q=vU*2.-1.; float r=length(q); vec3 col=pc; float a=vA;
        ${streak ? 'a*=(1.-abs(q.x))*(1.-q.y*q.y)*.34; col=uSky*1.5+uFog*.8+.10+uFlash; a*=1.5;' : kind === 'snow' ? 'a*=smoothstep(1.,.15,r)*.9; col=pc*(uSky*1.7+uSunCol*.35+uFog*.4);' : kind === 'petal' ? 'float e=abs(q.x)-(1.-q.y*q.y)*.75*(1.-.35*smoothstep(.3,1.,q.y)); if(e>0.) discard; col=pc*(.8+.4*vI.x)*(uSky*1.3+uSunCol*.5);' : kind === 'dust' ? 'a*=smoothstep(1.,.0,r)*.35; col=pc*(uSunCol*.4+.1);' : 'a*=exp(-r*r*5.)*1.2+.35*exp(-r*2.2); a*=smoothstep(1.,.7,r); col=mix(pc,vec3(1.,1.,.8),exp(-r*r*14.))*1.1;'}
        gl_FragColor=vec4(col,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }` }), n);
    const I = new T.Matrix4(); for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, I);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 20;
  }
  update(cam, dirv, d = 14) { if (this.follow) this.u.ctr.value.copy(cam.position).addScaledVector(dirv, d); this.mesh.visible = this.u.amt.value > 0.004; }
}
/** 빛점(가로등·차·창): [x,y,z,크기] + 색. 거리에 따라 작아지되 최소 크기를 지킨다 */
export class Lights {
  constructor(env, n, { min = 1.2, soft = 1 } = {}) {
    this.n = n; this.p = new Float32Array(n * 4); this.c = new Float32Array(n * 3);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3));
    this.ap = new T.BufferAttribute(this.p, 4).setUsage(T.DynamicDrawUsage); this.ac = new T.BufferAttribute(this.c, 3).setUsage(T.DynamicDrawUsage);
    g.setAttribute('pt', this.ap); g.setAttribute('pc', this.ac);
    this.u = { on: { value: 1 }, vh: { value: 800 }, mn: { value: min } };
    this.mesh = new T.Points(g, new T.ShaderMaterial({ uniforms: { ...env, ...this.u }, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: `${GLSL} attribute vec4 pt; attribute vec3 pc; uniform float on,vh,mn; varying vec3 vC; void main(){ vec4 v=viewMatrix*vec4(pt.xyz,1.); gl_Position=projectionMatrix*v; float L=-v.z; float s=pt.w*vh*projectionMatrix[1][1]/L; float k=min(1.,s/mn); gl_PointSize=clamp(s,mn,60.)*${soft.toFixed(1)}; vC=pc*on*k*exp(-L*uFogK*.8); }`,
      fragmentShader: `varying vec3 vC; void main(){ float r=length(gl_PointCoord*2.-1.); float a=exp(-r*r*6.)*1.4+.22*exp(-r*2.5); a*=smoothstep(1.,.6,r); gl_FragColor=vec4(vC*a,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10;
  }
  set(i, x, y, z, s, c, k = 1) { const o = i * 4; this.p[o] = x; this.p[o + 1] = y; this.p[o + 2] = z; this.p[o + 3] = s; this.c[i * 3] = c.r * k; this.c[i * 3 + 1] = c.g * k; this.c[i * 3 + 2] = c.b * k; }
  flush() { this.ap.needsUpdate = true; this.ac.needsUpdate = true; }
}
export function disposeTree(root) {
  root.traverse((o) => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { for (const k of ['map', 'emissiveMap', 'roughnessMap', 'normalMap', 'bumpMap']) if (m[k] && !m[k].userData?.keep) m[k].dispose(); m.dispose(); } if (o.isInstancedMesh) o.dispose(); });
}
