// 3D 무대: WebGL 그리기 하나를 모든 무대가 돌려 쓴다. 무대마다 build/update/frameCam만 다르다.
import * as T from './three.js';
import { disposeTree, clamp } from './world-kit.js';

let R = null, failed = false;
/** 이 기기에서 3D를 쓸 수 있는가(안 되면 앨범 표지 무대로) */
export function canRender() { if (R) return true; if (failed) return false; try { R = make(); return true; } catch { failed = true; return false; } }
function make() {
  const r = new T.WebGLRenderer({ antialias: true, powerPreference: 'default', alpha: false });
  r.outputColorSpace = T.SRGBColorSpace; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.12; r.shadowMap.type = T.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
  r.domElement.className = 'world-canvas';
  return r;
}
const POST_V = 'varying vec2 vU; void main(){ vU=uv; gl_Position=vec4(position.xy,0.,1.); }';
/** 유리창의 빗방울: 물방울이 렌즈처럼 뒤 풍경을 뒤집어 보이고, 흘러내린 자리는 맑다 */
const POST_F = `uniform sampler2D tD,tB; uniform float t,amt,asp; varying vec2 vU;
vec3 h3(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787)); q+=dot(q,q.yzx+19.19); return fract(vec3((q.x+q.y)*q.z,(q.x+q.z)*q.y,(q.y+q.z)*q.x)); }
vec3 slide(vec2 uv,float tt,float cells){ vec2 g=vec2(cells,cells*.28); vec2 p=uv*g; float cx=floor(p.x); p.y+=tt*.55+h3(vec2(cx,3.)).x*7.; vec2 id=vec2(cx,floor(p.y)); vec3 r=h3(id); vec2 f=fract(p)-vec2(.5,0.); float x=(r.x-.5)*.7; x+=sin(f.y*9.+r.y*20.)*.06*(1.-f.y);
  float ph=fract(tt*.21*(.6+r.z*.8)+r.y); float y=.92-.84*(smoothstep(0.,.85,ph)-.0)*(.7+.3*sin(ph*18.)*0.+.3); vec2 d=(f-vec2(x,y))*vec2(1.,g.x/g.y); float L=length(d*vec2(1.,.82)); float drop=smoothstep(.34,.05,L);
  float tr=smoothstep(.20,.04,abs(f.x-x))*smoothstep(y-.01,y+.02,f.y)*smoothstep(1.,.35,f.y); float on=step(.35,r.z); vec2 td=vec2(f.x-x,fract(f.y*7.)-.5); float bead=smoothstep(.16,.03,length(td*vec2(1.,.55)))*tr; return vec3((d*drop*step(L,.34)+td*bead*.8)*on,tr*on*.9+drop*on); }
vec3 dots(vec2 uv,float tt){ vec2 p=uv*34.; vec2 id=floor(p); vec3 r=h3(id); vec2 f=fract(p)-.5-(r.xy-.5)*.6; float L=length(f); float life=fract(tt*.05+r.z); float s=smoothstep(.02,.12,life)*(1.-life); float dr=smoothstep(.30*r.x+.06,.0,L)*s; return vec3(f*dr,dr); }
void main(){ vec2 uv=vU; vec2 a=vec2(uv.x*asp,uv.y); vec3 d=slide(a,t,5.)+slide(a*1.7+3.1,t*1.15,5.)*.8+dots(a,t)*1.1; d*=amt; vec2 o=-d.xy*.20; float clear=clamp(d.z*1.6,0.,1.); vec3 c=mix(texture2D(tB,uv+o).rgb,texture2D(tD,clamp(uv+o,.002,.998)).rgb,mix(1.,clear,amt*.88)); c*=1.+clamp(d.y*.9,-.25,.35); gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;
const BLUR_F = 'uniform sampler2D tD; uniform vec2 px; varying vec2 vU; void main(){ vec3 s=vec3(0.); float w=0.; for(int i=0;i<24;i++){ float k=float(i)+.5; float r=sqrt(k/24.); float a=k*2.39996; vec3 c=min(texture2D(tD,vU+vec2(cos(a),sin(a))*r*px).rgb,vec3(12.)); s+=c; w+=1.; } gl_FragColor=vec4(s/w,1.); }';

export class WorldStage {
  /** world: 무대(build(ctx)·update(dt, st, time)·frameCam(aspect)·scene·cam) */
  constructor(root, cb, world, { fps = 30, budget = 1.7e6, shift = 0 } = {}) {
    canRender();
    this.root = root; this.cb = cb; this.w = world; this.fps = fps; this.shift = shift; this.budget = budget; this.acc = 0; this.time = 40 + Math.random() * 60; this.scale = 1; this.slow = 0;
    world.build({ renderer: R, cb, stage: this });
    this.r = R; this.el = R.domElement; root.prepend(this.el); this.el.classList.remove('ready');
    this.ro = new ResizeObserver(() => { this.dirty = true; }); this.ro.observe(root); this.dirty = true;
    this.lost = (e) => e.preventDefault(); this.back = () => { this.dirty = true; if (this.w.restored) this.w.restored(); };
    this.el.addEventListener('webglcontextlost', this.lost); this.el.addEventListener('webglcontextrestored', this.back);
    world.bind?.(this.el, this);
  }
  resize() {
    const W = Math.max(1, this.root.clientWidth), Hh = Math.max(1, this.root.clientHeight);
    const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(this.budget / (W * Hh))) * this.scale;
    R.setPixelRatio(dpr); R.setSize(W, Hh, false); this.W = W; this.H = Hh; this.pw = Math.round(W * dpr); this.ph = Math.round(Hh * dpr);
    this.w.frameCam(W / Hh, W, Hh); if (this.shift) this.w.cam.setViewOffset(W, Hh, 0, Hh * this.shift, W, Hh); this.w.cam.updateMatrixWorld(); if (this.w.lights) this.w.lights.u.vh.value = this.ph / 2;
    this.dirty = false; this.force = true;
  }
  setOptions(o) { this.w.setOptions?.(o); this.force = true; }
  setTrack(t) { this.w.setTrack?.(t); this.force = true; }
  sceneName() { return this.w.title?.() || ''; }
  frame(dt, st) {
    this.acc += Math.max(0, dt); const gap = 1 / ((st.playing || this.w.always) ? this.fps : Math.min(this.fps, 30));
    // 그릴 것이 없으면 그리지 않는다(배터리): 멈춘 턴테이블·카세트, '움직이는 그림'을 끈 풍경(10초마다 한 장)
    const deck = this.w.busy !== undefined, key = `${st.playing}|${st.ambient ? st.ambient.active().join() : ''}|${deck ? Math.floor(st.time || 0) : ''}`;
    if (key !== this.key) { this.key = key; this.wake = deck ? 0.5 : 9; }
    this.wake = (this.wake || 0) - dt;
    const idle = deck ? !this.w.busy && !st.playing : !!st.reduceMotion;
    if (idle && this.wake <= 0 && !this.dirty && !this.force && this.acc < (deck ? 1e9 : 10)) return;
    if (!this.dirty && !this.force && this.acc < gap * 0.92) return;
    const d = Math.min(0.1, this.acc); this.acc = 0; this.force = false;
    if (!(st.reduceMotion)) this.time += d;
    if (this.dirty) this.resize();
    // 느린 기기: 그리는 화소를 줄인다(한 번 줄이면 그대로)
    if (dt > 0.055 && dt < 0.1) { if (++this.slow > 45 && this.scale > 0.5) { this.scale *= 0.82; this.slow = 0; this.dirty = true; } } else this.slow = Math.max(0, this.slow - 0.5);
    const w = this.w; w.update(d, st, this.time, this); if (w.sky?.step(w.cam, d)) this.force = true;
    for (const x of w.waters?.() || []) x.reflect(R, w.scene, w.cam, this.pw, this.ph);
    if (w.shadowDirty) { R.shadowMap.needsUpdate = true; w.shadowDirty = false; }
    const rain = w.glass || 0;
    if (rain > 0.01) this.drawGlass(w, rain); else R.render(w.scene, w.cam);
    if (!this.shown) { this.shown = true; this.el.classList.add('ready'); }
  }
  drawGlass(w, amt) {
    if (!this.g) {
      const q = new T.PlaneGeometry(2, 2), cam = new T.OrthographicCamera(), o = { type: T.HalfFloatType };
      this.g = { a: new T.WebGLRenderTarget(4, 4, { ...o, samples: 4 }), b: new T.WebGLRenderTarget(4, 4, o), c: new T.WebGLRenderTarget(4, 4, o), cam,
        bl: new T.ShaderMaterial({ uniforms: { tD: { value: null }, px: { value: new T.Vector2() } }, vertexShader: POST_V, fragmentShader: BLUR_F, depthTest: false }),
        po: new T.ShaderMaterial({ uniforms: { tD: { value: null }, tB: { value: null }, t: { value: 0 }, amt: { value: 0 }, asp: { value: 1 } }, vertexShader: POST_V, fragmentShader: POST_F, depthTest: false }), s: new T.Scene(), m: new T.Mesh(q) };
      this.g.m.frustumCulled = false; this.g.s.add(this.g.m);
    }
    const g = this.g, w2 = this.pw, h2 = this.ph, bw = Math.round(w2 / 4), bh = Math.round(h2 / 4);
    if (g.a.width !== w2 || g.a.height !== h2) { g.a.setSize(w2, h2); g.b.setSize(bw, bh); g.c.setSize(bw, bh); }
    R.setRenderTarget(g.a); R.clear(); R.render(w.scene, w.cam);
    const asp = this.W / this.H;
    g.m.material = g.bl; g.bl.uniforms.tD.value = g.a.texture; g.bl.uniforms.px.value.set(0.017 / asp, 0.017).multiplyScalar(amt); R.setRenderTarget(g.b); R.render(g.s, g.cam);
    g.bl.uniforms.tD.value = g.b.texture; g.bl.uniforms.px.value.multiplyScalar(0.5); R.setRenderTarget(g.c); R.render(g.s, g.cam);
    g.m.material = g.po; const u = g.po.uniforms; u.tD.value = g.a.texture; u.tB.value = g.c.texture; u.t.value = this.time; u.amt.value = clamp(amt); u.asp.value = asp;
    R.setRenderTarget(null); R.render(g.s, g.cam);
  }
  destroy() {
    this.ro.disconnect(); this.w.unbind?.(); this.el.removeEventListener('webglcontextlost', this.lost); this.el.removeEventListener('webglcontextrestored', this.back);
    for (const x of this.w.waters?.() || []) x.dispose();
    if (this.g) { this.g.a.dispose(); this.g.b.dispose(); this.g.c.dispose(); this.g.bl.dispose(); this.g.po.dispose(); this.g.m.geometry.dispose(); }
    this.w.sky?.u.tC.value?.dispose(); disposeTree(this.w.scene); this.w.dispose?.(); R.renderLists.dispose(); this.el.remove(); this.dead = true;
  }
}
