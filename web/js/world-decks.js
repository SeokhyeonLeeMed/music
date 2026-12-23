// 음반을 트는 기계 둘: 턴테이블과 카세트 데크. 길이 단위는 10cm.
//  - 누를 수 있는 것은 단추뿐이다. 음반·표지·톤암을 눌러도 멈추지 않는다.
//  - 톤암은 8px 넘게 끌어야 자리를 옮긴다(끝에서 1%는 남긴다).
import * as T from './three.js';
import { V3, C, clamp, lerp, smooth, rng, noise, fbm } from './world-kit.js';
import { drawType, loadArt, splitTitle, wrapText, inkOf } from './cover.js';
import { fmtTime } from './util.js';
import { TT, CS, angOf, radOf, faderZ, faderRate, onFader } from './deck-layout.js';

const std = (o) => new T.MeshStandardMaterial(o), phys = (o) => new T.MeshPhysicalMaterial(o);
function canvas(w, h, draw, srgb = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h); const t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.g = g; return t; }
const WOOD = { walnut: [[52, 30, 18], [104, 64, 38], [138, 92, 58]], black: [[13, 13, 14], [20, 20, 21], [27, 27, 28]], table: [[30, 22, 17], [54, 40, 30], [74, 56, 42]] };
/** 결이 긴 무늬목을 그린다. q는 촘촘함(1 = 640칸 폭). 2D 무대가 여러 프레임에 나눠 그릴 수 있게 줄마다 쉰다 */
export function* paintWood(g, kind, W, H, q = 1) {
  const [a, b, c] = WOOD[kind], im = g.createImageData(W, H), d = im.data;
  for (let j = 0; j < H; j++) { const y = j / q; for (let i = 0; i < W; i++) { const x = i / q, wx = noise(x * 0.0064, y * 0.0176) * 16 + noise(x * 0.0021 + 9, y * 0.0064) * 37, r = Math.abs(((y + wx) * 0.072) % 1 - 0.5) * 2, f = noise(x * 0.029, y * 1.7) * 0.55 + noise(x * 0.05, y * 2.7) * 0.25, m = clamp(0.2 + 0.42 * Math.pow(r, 1.7) + (f - 0.38) * 0.85), o = (j * W + i) * 4; for (let k = 0; k < 3; k++) d[o + k] = m < 0.5 ? lerp(a[k], b[k], m * 2) : lerp(b[k], c[k], m * 2 - 1); d[o + 3] = 255; } if (j % 24 === 23) yield; }
  g.putImageData(im, 0, 0);
}
const woods = new Map();
function wood(kind) { if (woods.has(kind)) return woods.get(kind); const t = canvas(640, 320, (g) => { for (const _ of paintWood(g, kind, 640, 320)); }); t.wrapS = t.wrapT = 1002; t.keep = true; woods.set(kind, t); return t; }
let envTex = null;
/** 반사용 방: 어두운 방에 큰 조명 판 셋 */
function room(R) {
  if (envTex) return envTex;
  const s = new T.Scene(), box = (w, h, d, x, y, z, c, k) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: C(c).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); s.add(m); };
  box(20, 12, 20, 0, 3, 0, '#8a7d70', 0.10); box(7, 0.1, 3.4, -3, 7.6, -1, '#fff1dc', 9); box(0.1, 4.6, 3, -9, 3, 2, '#cfe0ff', 3.4); box(0.1, 5.5, 1.1, 9, 2.6, -3, '#ffd2a0', 5); box(6, 1.4, 0.1, 2, 4.4, 9, '#fff', 1.6);
  const p = new T.PMREMGenerator(R); envTex = p.fromScene(s, 0.03).texture; p.dispose(); s.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); return envTex;
}
function cyl(r1, r2, h, m, x, y, z, seg = 48) { const o = new T.Mesh(new T.CylinderGeometry(r1, r2, h, seg), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; }
function box(w, h, d, r, m, x, y, z) { const o = new T.Mesh(new T.RoundedBoxGeometry(w, h, d, 4, r), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; }
/** 네모 UV를 실제 길이로(무늬목이 늘어나지 않게) */
function worldUV(mesh, k = 0.22) { const p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal, u = mesh.geometry.attributes.uv; for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); if (ay > ax && ay > az) u.setXY(i, p.getX(i) * k, p.getZ(i) * k * 2); else if (az >= ax) u.setXY(i, p.getX(i) * k, p.getY(i) * k * 2); else u.setXY(i, p.getZ(i) * k, p.getY(i) * k * 2); } u.needsUpdate = true; return mesh; }
function lamp(S, { pos, target, k = 260, angle = 0.62, col = '#ffe2bd' }) { const l = new T.SpotLight(C(col), k, 0, angle, 0.85, 2); l.position.copy(pos); l.target.position.copy(target); l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.camera.near = 2; l.shadow.camera.far = 26; l.shadow.bias = -0.0004; l.shadow.normalBias = 0.012; l.shadow.radius = 5; S.add(l, l.target); return l; }

/** 음반 가운데 종이(1024칸)와 카세트 라벨(1536×880, 감개 구멍은 뚫려 있다). 2D도 같은 것을 쓴다 */
export function paintRecordLabel(g, t) {
  const S = 1024, [bg, fg] = inkOf(t || {}), [w, mv] = splitTitle(t?.title || 'Study Player');
  g.fillStyle = bg; g.fillRect(0, 0, S, S); g.strokeStyle = fg; g.fillStyle = fg; g.globalAlpha = 0.55; g.lineWidth = 4; g.beginPath(); g.arc(512, 512, 478, 0, 7); g.stroke(); g.globalAlpha = 1; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 66px "SP Cond","SP Plex KR",sans-serif'; wrapText(g, t?.composer || t?.artist || '', 620, 1).forEach((l) => g.fillText(l, 512, 250)); g.fillRect(392, 310, 240, 4);
  g.font = '600 50px "SP Latin","SP Plex KR",sans-serif'; wrapText(g, w, 700, 2).forEach((l, i) => g.fillText(l, 512, 680 + i * 60)); g.font = '400 40px "SP Latin","SP Plex KR",sans-serif'; wrapText(g, mv || t?.album || '', 560, 1).forEach((l) => g.fillText(l, 512, 822));
}
export function paintTapeLabel(g, t, im) {
  const [HX, HY] = CS.hub; const W = 1536, H = 880, k = W / 3.6, X = (x) => (x + 1.8) * k, Y = (y) => (0.17 + 1.03125 - y) * k, [bg, fg] = inkOf(t || {}); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H); g.beginPath(); g.roundRect(0, 0, W, H, 30); g.fillStyle = '#ece7da'; g.fill(); g.save(); g.clip(); g.fillStyle = bg; g.fillRect(0, Y(HY + 0.34), W, H);
  if (im) { const s = im.naturalWidth, hh = H - Y(HY + 0.34); g.drawImage(im, 0, im.naturalHeight * 0.5 - s * hh / W / 2, s, s * hh / W, 0, Y(HY + 0.34), W, hh); } g.restore();
  g.fillStyle = '#1b1a18'; g.textBaseline = 'alphabetic'; const [w, mv] = splitTitle(t?.title || 'Study Player'); g.font = '700 86px "SP Cond","SP Plex KR",sans-serif'; g.fillText(wrapText(g, t?.composer || t?.artist || '', 1130, 1)[0] || '', 56, 112); g.font = '500 62px "SP Latin","SP Plex KR",sans-serif'; g.fillText(wrapText(g, mv ? `${w}, ${mv}` : w, 1424, 1)[0] || '', 56, 206); g.font = '700 150px "SP Cond",sans-serif'; g.textAlign = 'right'; g.fillText('A', W - 52, 140); g.textAlign = 'left';
  if (!im) { g.fillStyle = fg; g.font = '600 54px "SP Cond","SP Plex KR",sans-serif'; g.fillText(wrapText(g, t?.album || '', 1400, 1)[0] || '', 56, H - 52); }
  // 가운데 판과 구멍
  g.fillStyle = '#1d1e21'; g.beginPath(); g.roundRect(X(-1.3), Y(HY + 0.34), 2.6 * k, 0.68 * k, 0.34 * k); g.fill(); g.globalCompositeOperation = 'destination-out'; for (const s of [-1, 1]) { g.beginPath(); g.arc(X(s * HX), Y(HY), 0.235 * k, 0, 7); g.fill(); } g.beginPath(); g.roundRect(X(-0.5), Y(HY + 0.2), k, 0.4 * k, 0.05 * k); g.fill(); g.globalCompositeOperation = 'source-over';
}

class Deck {
  /** 누르기 공통: 단추(hot)만 반응. 끌기는 dragStart가 정한다 */
  bind(el, stage) {
    this.el = el; this.stage = stage; const ray = new T.Raycaster(), v = new T.Vector2();
    const cast = (e) => { const r = el.getBoundingClientRect(); v.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(v, this.cam); return ray; };
    const hit = (e) => cast(e).intersectObjects(this.hot, false)[0]?.object || null;
    this.ev = { pointerdown: (e) => { if (e.button) return; const b = hit(e); if (b) { this.down = b; this.press(b, 1); el.setPointerCapture?.(e.pointerId); stage.force = true; return; } this.dragDown?.(e, cast(e)); },
      pointermove: (e) => { if (this.dragMove?.(e, cast)) return; if (e.pointerType === 'mouse' && !this.down) el.style.cursor = hit(e) ? 'pointer' : this.dragHover?.(e, cast(e)) ? 'grab' : ''; },
      pointerup: (e) => { if (this.down) { const b = this.down; this.down = null; this.press(b, 0); if (hit(e) === b) b.userData.run(); stage.force = true; return; } this.dragUp?.(e, false); },
      pointercancel: (e) => { if (this.down) { this.press(this.down, 0); this.down = null; } this.dragUp?.(e, true); } };
    for (const k in this.ev) el.addEventListener(k, this.ev[k]);
  }
  unbind() { for (const k in this.ev) this.el.removeEventListener(k, this.ev[k]); this.el.style.cursor = ''; }
  press(b, on) { const u = b.userData; b.position.copy(u.at).addScaledVector(u.dir, on ? u.depth : 0); this.shadowDirty = true; }
  button(m, run, dir, depth) { m.userData = { run, dir, depth, at: m.position.clone() }; this.hot.push(m); return m; }
}

// ═════════ 턴테이블 ═════════
const SPIN = V3(TT.spin[0], 0, TT.spin[1]), PIV = V3(TT.piv[0], 0, TT.piv[1]), AL = TT.arm, R_OUT = TT.rOut, R_IN = TT.rIn, R_REST = TT.rRest, REC_Y = 0.79;
export class Turntable extends Deck {
  constructor() { super(); this.hot = []; this.om = 0; this.rot = 0; this.r = R_REST; this.lift = 1; }
  title() { return '턴테이블'; }
  build({ renderer, cb }) {
    this.cb = cb; const S = this.scene = new T.Scene(); this.cam = new T.PerspectiveCamera(30, 1.6, 0.1, 80); S.background = C('#0d0b0a'); S.environment = room(renderer); S.environmentIntensity = 0.85;
    const metal = std({ color: '#c9c8c5', metalness: 1, roughness: 0.24 }), dark = std({ color: '#17171a', metalness: 0.6, roughness: 0.42 }), brushed = std({ color: '#a9a8a6', metalness: 1, roughness: 0.38 });
    lamp(S, { pos: V3(-4.6, 9.4, 3.4), target: V3(0.4, 0.2, -0.2), k: 760, angle: 0.62 });
    // 탁자와 벽
    const top = worldUV(new T.Mesh(new T.BoxGeometry(30, 0.4, 24), std({ map: wood('table'), roughness: 0.5, color: '#b7a99c' })), 0.12); top.position.set(0, -0.2, 0.2); top.receiveShadow = true; S.add(top);
    const wall = new T.Mesh(new T.PlaneGeometry(40, 18), std({ color: '#4b4540', roughness: 0.96, envMapIntensity: 0.5 })); wall.position.set(0, 6, -3.6); wall.receiveShadow = true; S.add(wall);
    // 본체
    const body = worldUV(box(TT.w, 0.46, TT.d, 0.05, std({ map: wood('walnut'), roughness: 0.36 }), TT.x, 0.4, 0)); S.add(body);
    S.add(box(TT.pw, 0.05, TT.pd, 0.02, std({ color: '#1a1a1b', roughness: 0.55, metalness: 0.35 }), TT.x, 0.645, 0));
    for (const [x, z] of [[-2, -1.5], [2.1, -1.5], [-2, 1.5], [2.1, 1.5]]) S.add(cyl(0.26, 0.3, 0.18, dark, x, 0.09, z));
    // 플래터
    const pl = this.plat = new T.Group(); pl.position.copy(SPIN); S.add(pl); const plat = cyl(1.56, 1.56, 0.1, metal, 0, 0.71, 0, 128); pl.add(plat);
    const dots = new T.InstancedMesh(new T.CylinderGeometry(0.011, 0.011, 0.012, 8), std({ color: '#26262a', roughness: 0.6 }), 540), M = new T.Matrix4(), Q = new T.Quaternion(); for (let i = 0; i < 540; i++) { const row = i % 3, a = (i / 540) * 6.2832 + row * 0.011; Q.setFromEuler(new T.Euler(0, -a, Math.PI / 2, 'YXZ')); dots.setMatrixAt(i, M.compose(V3(Math.cos(a) * 1.56, 0.685 + row * 0.026, Math.sin(a) * 1.56), Q, V3(1, 1, 1))); } pl.add(dots);
    pl.add(cyl(1.5, 1.5, 0.016, std({ color: '#0c0c0d', roughness: 0.95 }), 0, 0.768, 0, 96));
    // 음반: 홈 결에 따라 길게 갈라지는 빛(이방성)
    const vin = phys({ color: '#0a0a0b', roughness: 0.34, metalness: 0.15, clearcoat: 0.35, clearcoatRoughness: 0.25, anisotropy: 0.9 });
    vin.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLp=position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp; float hh(float x){ return fract(sin(x*127.1)*43758.5453); }').replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float rr=length(vLp.xz); float band=0.; for(int i=0;i<5;i++){ float g=.76+float(i)*.137+.03*hh(float(i)); band=max(band,smoothstep(.012,.004,abs(rr-g))); } float gro=hh(floor(rr*95.)); float edge=smoothstep(1.455,1.47,rr)+smoothstep(.66,.64,rr); roughnessFactor=mix(.30+.16*gro,.12,clamp(band+edge,0.,1.)); diffuseColor.rgb*=.7+.7*gro;`); };
    const rec = new T.Mesh(new T.RingGeometry(0.02, 1.49, 128, 8), vin); rec.geometry.rotateX(-Math.PI / 2); { const p = rec.geometry.attributes.position, tg = new Float32Array(p.count * 4); for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), l = Math.hypot(x, z) || 1; tg[i * 4] = -z / l; tg[i * 4 + 2] = x / l; tg[i * 4 + 3] = 1; } rec.geometry.setAttribute('tangent', new T.BufferAttribute(tg, 4)); } rec.position.y = REC_Y; rec.receiveShadow = true;
    const rim = cyl(1.49, 1.49, 0.014, dark, 0, REC_Y - 0.008, 0, 128); pl.add(rim, rec); this.rec = rec;
    this.label = canvas(1024, 1024, () => {}); const lb = new T.Mesh(new T.CircleGeometry(0.5, 64), std({ map: this.label, roughness: 0.72 })); lb.rotation.x = -Math.PI / 2; lb.position.y = REC_Y + 0.003; lb.receiveShadow = true; pl.add(lb); pl.add(cyl(0.032, 0.036, 0.1, metal, 0, REC_Y + 0.05, 0, 24));
    // 톤암
    S.add(cyl(0.36, 0.4, 0.09, brushed, PIV.x, 0.71, PIV.z, 64), cyl(0.2, 0.22, 0.26, metal, PIV.x, 0.86, PIV.z, 48));
    const arm = this.arm = new T.Group(); arm.position.set(PIV.x, 1.07, PIV.z); S.add(arm); const tilt = this.tilt = new T.Group(); arm.add(tilt); const t = (m, ...a) => { const o = cyl(...a.slice(0, 3), m, ...a.slice(3)); o.rotation.z = Math.PI / 2; tilt.add(o); return o; };
    tilt.add(box(0.3, 0.24, 0.26, 0.04, dark, 0, 0, 0)); t(metal, 0.036, 0.036, AL - 0.42, (AL - 0.42) / 2, 0, 0, 24); t(metal, 0.05, 0.05, 0.5, -0.36, 0, 0, 24); t(brushed, 0.17, 0.17, 0.3, -0.5, 0, 0, 48); t(dark, 0.172, 0.172, 0.05, -0.38, 0, 0, 48); t(metal, 0.055, 0.055, 0.1, AL - 0.43, 0, 0, 24);
    const hs = new T.Group(); hs.position.set(AL - 0.4, 0, 0); hs.rotation.y = -0.36; hs.add(box(0.46, 0.035, 0.2, 0.012, dark, 0.2, -0.015, 0), box(0.24, 0.13, 0.15, 0.015, std({ color: '#b83a24', roughness: 0.4 }), 0.24, -0.1, 0), cyl(0.012, 0.004, 0.07, metal, 0.33, -0.19, 0, 8)); const fl = cyl(0.012, 0.012, 0.2, metal, 0.32, 0.01, 0.17, 10); fl.rotation.x = Math.PI / 2 - 0.35; hs.add(fl); tilt.add(hs);
    const rest = this.restA = angOf(R_REST), rx = PIV.x + Math.cos(rest) * 1.25, rz = PIV.z + Math.sin(rest) * 1.25; S.add(cyl(0.035, 0.05, 0.3, dark, rx, 0.81, rz, 20), box(0.16, 0.05, 0.1, 0.02, dark, rx, 0.98, rz));
    // 단추·속도 눈금
    const [BX, BZ, BR] = TT.btn, bt = cyl(BR, BR, 0.07, brushed, BX, 0.705, BZ, 64); S.add(this.button(bt, () => cb.onToggle(), V3(0, -1, 0), 0.025)); S.add(cyl(BR + 0.03, BR + 0.03, 0.02, dark, BX, 0.675, BZ, 64));
    const txt = (s, w, x, z, px = 40, al = 'center') => { const m = new T.Mesh(new T.PlaneGeometry(w, w / 4), new T.MeshBasicMaterial({ transparent: true, color: '#a9a49c', map: canvas(512, 128, (g) => { g.fillStyle = '#fff'; g.font = `600 ${px}px "SP Cond",sans-serif`; g.textAlign = al; g.textBaseline = 'middle'; g.fillText(s, al === 'left' ? 4 : al === 'right' ? 508 : 256, 64); }) })); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.6725, z); S.add(m); }; txt('START  STOP', 0.95, TT.text[0] + 0.475, TT.text[1], 46, 'left'); txt('33⅓', 0.7, TT.rpm[0], TT.rpm[1], 58);
    // 피치 조절(±8%): 홈, 눈금, 손잡이, 제 속도일 때 켜지는 초록 램프
    const F = TT.fader, slot = (w, d, x, z, c, y = 0.6722) => { const m = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshBasicMaterial({ color: c })); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); S.add(m); return m; };
    slot(0.075, F.z1 - F.z0, F.x, (F.z0 + F.z1) / 2, '#030303'); for (let i = -8; i <= 8; i++) slot(i % 4 ? 0.05 : 0.09, 0.009, F.x - 0.15 - (i % 4 ? 0.025 : 0.045), faderZ(1 + i / 100), '#a9a49c'); for (const i of [-8, -4, 0, 4, 8]) txt(i > 0 ? `+${i}` : i ? `−${-i}` : '0', 0.8, F.x - 0.27 - 0.4, faderZ(1 + i / 100), 52, 'right');
    const kn = this.knob = new T.Group(); kn.position.set(F.x, 0.71, faderZ(1)); kn.add(box(0.27, 0.075, 0.15, 0.02, brushed, 0, 0, 0)); const ln = new T.Mesh(new T.PlaneGeometry(0.27, 0.014), new T.MeshBasicMaterial({ color: '#f4f2ec' })); ln.rotation.x = -Math.PI / 2; ln.position.y = 0.0385; kn.add(ln); S.add(kn);
    this.lock = new T.Mesh(new T.CircleGeometry(0.022, 20), new T.MeshBasicMaterial({ color: '#5fe07a' })); this.lock.rotation.x = -Math.PI / 2; this.lock.position.set(F.lock[0], 0.673, F.lock[1]); S.add(this.lock);
    this.led = new T.Mesh(new T.CircleGeometry(0.026, 20), new T.MeshBasicMaterial({ color: '#ff5a2a' })); this.led.rotation.x = -Math.PI / 2; this.led.position.set(TT.led[0], 0.673, TT.led[1]); S.add(this.led);
    // 표지: 바로 뒤 가운데에 기대 세운다
    this.art = canvas(1024, 1024, () => {}); const card = std({ color: '#d8d2c6', roughness: 0.8 }), sl = this.sleeve = new T.Mesh(new T.BoxGeometry(3.1, 3.1, 0.05), [card, card, card, card, std({ map: this.art, roughness: 0.55 }), card]); sl.castShadow = sl.receiveShadow = true; S.add(sl);
    this.shadowDirty = true;
  }
  frameCam(asp) {
    // 카메라, 턴테이블, 표지의 가운데를 한 줄에 둔다: 어느 쪽으로도 기울지 않게
    const c = this.cam, s = this.sleeve, k = clamp(0.98 / asp, 1, 1.75); c.aspect = asp; s.scale.setScalar(0.84); s.position.set(TT.x, 1.28, -2.95); s.rotation.set(-0.2, 0, 0); c.fov = 32; c.position.set(TT.x, 6.4 * k, 8.3 * k); c.lookAt(TT.x, 1.0, -0.65);
    c.updateProjectionMatrix(); this.shadowDirty = true;
  }
  setTrack(t) {
    this.track = t; const S = 1024; paintRecordLabel(this.label.g, t); this.label.needsUpdate = true;
    const paint = (im) => { if (this.track !== t) return; const a = this.art.g; if (im) { const s = Math.min(im.naturalWidth, im.naturalHeight); a.drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, 0, 0, S, S); } else drawType(a, t || { title: 'Study Player' }, S); this.art.needsUpdate = true; if (this.stage) this.stage.force = true; }; paint(null); loadArt(t, (im) => im && paint(im));
  }
  setOptions(o) { this.rec.material.color.set(o.vinyl === 'red' ? '#4a0b0d' : '#0a0a0b'); }
  update(dt, st) {
    const rate = this.pit ? this.pit.rate : st.rate || 1; if (this.rate !== rate) { this.rate = rate; this.knob.position.z = faderZ(rate); this.lock.material.color.set(rate === 1 ? '#5fe07a' : '#12301a'); this.shadowDirty = true; }
    this.om = lerp(this.om, st.playing ? 3.49 * rate : 0, 1 - Math.exp(-dt * (st.playing ? 3.2 : 1.9))); if (!st.reduceMotion) { this.rot -= this.om * dt; this.plat.rotation.y = this.rot; }
    const p = this.drag ? this.drag.p : st.progress, tr = this.drag?.moved ? this.drag.r : this.track && st.duration ? lerp(R_OUT, R_IN, clamp(p)) : R_REST, k = this.drag ? 1 : 1 - Math.exp(-(dt || 0.03) * 4.2);
    const pr = this.r, pl = this.lift; this.r = Math.abs(tr - this.r) < 0.0004 ? tr : lerp(this.r, tr, k); const up = this.drag?.moved || Math.abs(tr - this.r) > 0.05 || !st.playing ? 1 : 0; this.lift = Math.abs(up - this.lift) < 0.002 ? up : lerp(this.lift, up, 1 - Math.exp(-(dt || 0.03) * 7));
    this.arm.rotation.y = -angOf(this.r); this.tilt.rotation.z = -0.018 + this.lift * 0.03; if (Math.abs(pr - this.r) > 0.0015 || Math.abs(pl - this.lift) > 0.01) this.shadowDirty = true;
    this.busy = this.om > 0.01 || Math.abs(tr - this.r) > 0.001 || (this.lift !== up) || !!this.drag; this.led.material.color.set(st.playing ? '#ff6a30' : '#3a1a10');
  }
  // 톤암 끌기
  at(ray, y = 0.95) { const o = ray.ray.origin, d = ray.ray.direction, t = (y - o.y) / d.y; return V3(o.x + d.x * t, y, o.z + d.z * t); }
  nearArm(ray) { const q = this.at(ray), a = angOf(this.r), dx = q.x - PIV.x, dz = q.z - PIV.z, along = dx * Math.cos(a) + dz * Math.sin(a), off = Math.abs(-dx * Math.sin(a) + dz * Math.cos(a)); return along > 0.5 && along < AL + 0.45 && off < (matchMedia('(pointer: coarse)').matches ? 0.4 : 0.24); }
  onPitch(ray) { const q = this.at(ray, 0.72); return onFader(q.x, q.z, matchMedia('(pointer: coarse)').matches ? 0.12 : 0) ? q : null; }
  dragHover(e, ray) { return !!this.onPitch(ray) || (!!this.track && this.nearArm(ray)); }
  dragDown(e, ray) {
    const f = this.onPitch(ray); if (f) { if (e.timeStamp - (this.tapAt || 0) < 350) { this.tapAt = 0; this.cb.onRate?.(1, e); this.cb.onRate?.(null); this.stage.force = true; return; } this.tapAt = e.timeStamp; this.pit = { z: f.z - faderZ(this.rate || 1), rate: this.rate || 1 }; this.el.setPointerCapture?.(e.pointerId); return; } // 두 번 누르면 제 속도
    if (!this.track || !this.nearArm(ray)) return; this.drag = { x: e.clientX, y: e.clientY, moved: false, r: this.r, p: 0 }; this.el.setPointerCapture?.(e.pointerId); }
  dragMove(e, cast) {
    if (this.pit) { const r = faderRate(this.at(cast(e), 0.72).z - this.pit.z); this.pit.rate = r; this.cb.onRate?.(r, e); this.stage.force = true; return true; }
    const d = this.drag; if (!d) return false; if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 8) return true; d.moved = true; this.el.style.cursor = 'grabbing';
    const q = this.at(cast(e)); d.r = clamp(radOf(Math.atan2(q.z - PIV.z, q.x - PIV.x)), R_IN, R_REST); d.p = clamp((R_OUT - d.r) / (R_OUT - R_IN), 0, 0.99); this.cb.onSeekHint?.(d.r > R_OUT + 0.25 ? null : d.p, e); this.stage.force = true; return true;
  }
  dragUp(e, cancel) { if (this.pit) { this.pit = null; this.cb.onRate?.(null); this.stage.force = true; return; } const d = this.drag; this.drag = null; if (!d) return; this.el.style.cursor = ''; this.cb.onSeekHint?.(null); if (!cancel && d.moved && d.r <= R_OUT + 0.25) this.cb.onSeekFrac(d.p, true); }
}

// ═════════ 카세트 데크 ═════════
const [HX, HY] = CS.hub, SEG = CS.seg;
export class Cassette extends Deck {
  constructor() { super(); this.hot = []; this.om = 0; this.a = [0, 0]; this.lv = [0, 0]; this.pk = [0, 0]; this.pt = [0, 0]; }
  title() { return '카세트'; }
  build({ renderer, cb }) {
    this.cb = cb; const S = this.scene = new T.Scene(); this.cam = new T.PerspectiveCamera(26, 1.6, 0.1, 80); S.background = C('#0b0b0c'); S.environment = room(renderer); S.environmentIntensity = 0.6;
    lamp(S, { pos: V3(-3.4, 10.4, 11.5), target: V3(0, 2.6, 0), k: 640, angle: 0.5, col: '#ffeeda' });
    const top = worldUV(new T.Mesh(new T.BoxGeometry(34, 0.4, 26), std({ map: wood('table'), roughness: 0.42, color: '#a89c92' })), 0.12); top.position.set(0, -0.2, 0); top.receiveShadow = true; S.add(top);
    const wall = new T.Mesh(new T.PlaneGeometry(40, 20), std({ color: '#46484c', roughness: 0.96, envMapIntensity: 0.5 })); wall.position.set(0, 6, -3); wall.receiveShadow = true; S.add(wall);
    // 앞판: 결을 낸 알루미늄, 카세트 자리와 표시창 구멍
    const br = canvas(512, 512, (g) => { const im = g.createImageData(512, 512), R = rng(4); for (let y = 0; y < 512; y++) { const l = R(); for (let x = 0; x < 512; x++) { const v = 120 + 70 * (l * 0.55 + noise(x * 0.02, y * 1.7) * 0.45), i = (y * 512 + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } } g.putImageData(im, 0, 0); }, false); br.wrapS = br.wrapT = T.RepeatWrapping; br.repeat.set(0.5, 0.5);
    const face = std({ color: '#b6b7ba', metalness: 0.95, roughness: 0.62, roughnessMap: br }), dark = std({ color: '#0f0f11', roughness: 0.6, metalness: 0.3 }), W = CS.w, H = CS.h;
    const rect = (P, x, y, w, h, r) => { P.moveTo(x + r, y); P.lineTo(x + w - r, y); P.quadraticCurveTo(x + w, y, x + w, y + r); P.lineTo(x + w, y + h - r); P.quadraticCurveTo(x + w, y + h, x + w - r, y + h); P.lineTo(x + r, y + h); P.quadraticCurveTo(x, y + h, x, y + h - r); P.lineTo(x, y + r); P.quadraticCurveTo(x, y, x + r, y); return P; };
    const sh = rect(new T.Shape(), -W / 2, 0.22, W, H, 0.07); sh.holes.push(rect(new T.Path(), -2.35, 2.2, 4.7, 3.12, 0.06), rect(new T.Path(), -2.35, 1.3, 4.7, 0.66, 0.04));
    const f = new T.Mesh(new T.ExtrudeGeometry(sh, { depth: 0.16, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.018, bevelSegments: 2, curveSegments: 6 }), face); f.position.z = 0.9; f.castShadow = f.receiveShadow = true; S.add(f);
    S.add(box(W - 0.1, H - 0.06, 2.6, 0.05, std({ color: '#1b1b1e', roughness: 0.5, metalness: 0.5 }), 0, 0.22 + H / 2, -0.98)); for (const x of [-CS.foot, CS.foot]) S.add(cyl(0.28, 0.3, 0.22, dark, x, 0.11, 0.5));
    const well = new T.Mesh(new T.PlaneGeometry(4.9, 3.3), dark); well.position.set(0, 3.76, 0.34); well.receiveShadow = true; S.add(well); for (const [w, h, x, y] of [[4.9, 0.05, 0, 2.19], [4.9, 0.05, 0, 5.33], [0.05, 3.3, -2.37, 3.76], [0.05, 3.3, 2.37, 3.76]]) S.add(box(w, h, 0.62, 0.01, dark, x, y, 0.64));
    // 카세트
    const K = this.tape = new T.Group(); K.position.set(0, 3.76, 0.66); S.add(K); const shell = std({ color: '#26272b', roughness: 0.34 }), body = rect(new T.Shape(), -2.0, -1.28, 4.0, 2.56, 0.1);
    for (const s of [-1, 1]) { const p = new T.Path(); p.absarc(s * HX, HY, 0.235, 0, 6.2832, true); body.holes.push(p); } body.holes.push(rect(new T.Path(), -0.5, HY - 0.2, 1.0, 0.4, 0.05));
    const front = new T.Mesh(new T.ExtrudeGeometry(body, { depth: 0.09, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 24 }), shell); front.position.z = 0.07; front.castShadow = front.receiveShadow = true; K.add(front); K.add(box(4.0, 2.56, 0.05, 0.02, shell, 0, 0, -0.14));
    const tz = new T.Mesh(new T.ExtrudeGeometry((() => { const p = new T.Shape(); p.moveTo(-1.42, -1.27); p.lineTo(1.42, -1.27); p.lineTo(1.3, -0.82); p.lineTo(-1.3, -0.82); p.closePath(); return p; })(), { depth: 0.05, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 }), shell); tz.position.z = 0.165; tz.castShadow = true; K.add(tz);
    for (const [x, y] of [[-1.88, 1.16], [1.88, 1.16], [-1.88, -1.16], [1.88, -1.16], [0, -1.04]]) { const s = cyl(0.045, 0.045, 0.03, std({ color: '#9a9a9c', metalness: 1, roughness: 0.35 }), x, y, x ? 0.175 : 0.235, 20); s.rotation.x = Math.PI / 2; K.add(s); }
    const film = std({ color: '#3b241a', roughness: 0.32, metalness: 0.2 }), hub = std({ color: '#e9e6df', roughness: 0.5 }); this.pack = []; this.hub = [];
    for (const s of [-1, 1]) { const p = cyl(1, 1, 0.1, film, s * HX, HY, 0, 96); p.rotation.x = Math.PI / 2; p.castShadow = false; K.add(p); this.pack.push(p);
      const h = new T.Group(); h.position.set(s * HX, HY, 0.03); const ring = new T.Mesh(new T.RingGeometry(0.15, 0.36, 48), hub); ring.position.z = 0.03; h.add(ring); for (let i = 0; i < 6; i++) { const t = box(0.045, 0.075, 0.09, 0.008, hub, Math.cos(i * 1.0472) * 0.135, Math.sin(i * 1.0472) * 0.135, 0.03); t.rotation.z = i * 1.0472 + Math.PI / 2; h.add(t); } K.add(h); this.hub.push(h);
      const sp = new T.Group(); sp.position.copy(h.position); const c = cyl(0.07, 0.07, 0.16, std({ color: '#c4c4c6', metalness: 1, roughness: 0.3 }), 0, 0, 0.03, 24); c.rotation.x = Math.PI / 2; sp.add(c); for (let i = 0; i < 3; i++) { const t = box(0.03, 0.05, 0.14, 0.006, c.material, Math.cos(i * 2.094) * 0.085, Math.sin(i * 2.094) * 0.085, 0.03); t.rotation.z = i * 2.094 + Math.PI / 2; sp.add(t); } h.add(sp); }
    this.label = canvas(1536, 880, () => {}); const lm = new T.Mesh(new T.PlaneGeometry(3.6, 2.0625), std({ map: this.label, roughness: 0.7, alphaTest: 0.5 })); lm.position.set(0, 0.17, 0.176); lm.receiveShadow = true; K.add(lm);
    const glass = new T.Mesh(new T.PlaneGeometry(1.0, 0.4), phys({ color: '#fff', transparent: true, opacity: 0.1, roughness: 0.06, metalness: 0, clearcoat: 1 })); glass.position.set(0, HY, 0.15); K.add(glass);
    const door = new T.Mesh(new T.PlaneGeometry(4.7, 3.12), phys({ color: '#e8f0ff', transparent: true, opacity: 0.045, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02 })); door.position.set(0, 3.76, 1.0); S.add(door);
    // 표시창: 레벨 미터 두 줄과 시간
    const win = new T.Mesh(new T.PlaneGeometry(4.8, 0.76), std({ color: '#050607', roughness: 0.25 })); win.position.set(0, 1.63, 0.86); S.add(win);
    this.seg = new T.InstancedMesh(new T.PlaneGeometry(0.088, 0.15), new T.MeshBasicMaterial({ toneMapped: false }), SEG * 2); const M = new T.Matrix4(); for (let c = 0; c < 2; c++) for (let i = 0; i < SEG; i++) { this.seg.setMatrixAt(c * SEG + i, M.makeTranslation(-1.9 + i * 0.102, 1.75 - c * 0.24, 0.9)); this.seg.setColorAt(c * SEG + i, C('#000')); } S.add(this.seg);
    const lr = new T.Mesh(new T.PlaneGeometry(4.8, 0.76), new T.MeshBasicMaterial({ transparent: true, toneMapped: false, map: canvas(1920, 304, (g) => { const X = (x) => (x + 2.4) * 400, Y = (y) => (2.01 - y) * 400; g.fillStyle = '#9ff0df'; g.font = '600 62px "SP Cond",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('L', X(-2.12), Y(1.75)); g.fillText('R', X(-2.12), Y(1.51)); g.font = '500 36px "SP Cond",sans-serif'; g.globalAlpha = 0.6; for (const [d, s] of [[-30, '−30'], [-20, '−20'], [-10, '−10'], [0, '0 dB']]) g.fillText(s, X(-1.95 + ((d + 40) / 40) * SEG * 0.102), Y(1.355)); }) })); lr.position.set(0, 1.63, 0.89); S.add(lr);
    this.scr = canvas(512, 256, () => {}); const tm = new T.Mesh(new T.PlaneGeometry(1.12, 0.56), new T.MeshBasicMaterial({ map: this.scr, transparent: true, toneMapped: false })); tm.position.set(1.78, 1.62, 0.9); S.add(tm);
    // 단추
    const key = std({ color: '#cfd0d2', metalness: 0.35, roughness: 0.42 }), ink = new T.MeshBasicMaterial({ color: '#17181a' }); const mk = (x, w, run, draw) => { const k = this.button(box(w, 0.44, 0.26, 0.035, key, x, 0.78, 1.14), run, V3(0, 0, -1), 0.09); S.add(k); const s = new T.Mesh(new T.PlaneGeometry(0.3, 0.3), new T.MeshBasicMaterial({ transparent: true, map: canvas(128, 128, (g) => { g.fillStyle = '#17181a'; draw(g); }) })); s.position.z = 0.134; k.add(s); return k; }; ink.dispose();
    const tri = (g, x, d) => { g.beginPath(); g.moveTo(x - 20 * d, 34); g.lineTo(x + 26 * d, 64); g.lineTo(x - 20 * d, 94); g.fill(); };
    mk(-1.3, 1.05, () => cb.onPrev?.(), (g) => { tri(g, 78, -1); g.fillRect(38, 36, 10, 56); }); mk(0, 1.3, () => cb.onToggle(), (g) => { tri(g, 40, 1); g.fillRect(80, 36, 11, 56); g.fillRect(100, 36, 11, 56); }); mk(1.3, 1.05, () => cb.onNext?.(), (g) => { tri(g, 50, 1); g.fillRect(80, 36, 10, 56); });
    this.shadowDirty = true;
  }
  frameCam(asp) { const c = this.cam, d = Math.max(16.2, 15.6 / Math.max(0.42, asp)); c.aspect = asp; c.fov = 26; c.position.set(0, asp > 1 ? 2.6 : 2.86, d); c.lookAt(0, asp > 1 ? 2.6 : 2.86, 0); c.updateProjectionMatrix(); this.shadowDirty = true; }
  setTrack(t) {
    this.track = t; this.tKey = ''; const draw = (im) => { if (this.track !== t) return; paintTapeLabel(this.label.g, t, im); this.label.needsUpdate = true; if (this.stage) this.stage.force = true; };
    draw(null); loadArt(t, (im) => im && draw(im));
  }
  update(dt, st) {
    const p = this.track ? clamp(st.progress) : 0, r0 = 0.4, R = 0.98, area = R * R - r0 * r0, ra = Math.sqrt(r0 * r0 + area * (1 - p * 0.96)), rb = Math.sqrt(r0 * r0 + area * (0.04 + p * 0.96)); [ra, rb].forEach((r, i) => this.pack[i].scale.set(r, 1, r));
    this.om = lerp(this.om, st.playing ? 1.35 : 0, 1 - Math.exp(-dt * 7)); if (!st.reduceMotion) { this.a[0] += this.om / ra * dt; this.a[1] += this.om / rb * dt; this.hub.forEach((h, i) => { h.rotation.z = this.a[i]; }); }
    for (let c = 0; c < 2; c++) { const v = st.playing ? meter(st.levels?.[c ? 'r' : 'l'] || 0) : 0; this.lv[c] = v > this.lv[c] ? lerp(this.lv[c], v, 0.6) : Math.max(v, this.lv[c] - dt * 1.15); if (this.lv[c] >= this.pk[c]) { this.pk[c] = this.lv[c]; this.pt[c] = 0.9; } else if ((this.pt[c] -= dt) < 0) this.pk[c] = Math.max(this.lv[c], this.pk[c] - dt * 0.7);
      const n = Math.round(this.lv[c] * SEG), q = Math.round(this.pk[c] * SEG) - 1; for (let i = 0; i < SEG; i++) { const hot = i >= SEG - 7, on = i < n || (i === q && q > 0); this.seg.setColorAt(c * SEG + i, _c.set(hot ? '#ff5a3a' : '#7fe3d0').multiplyScalar(on ? 1 : 0.09)); } } this.seg.instanceColor.needsUpdate = true;
    this.busy = this.om > 0.01 || this.pk[0] > 0 || this.pk[1] > 0; const key = `${fmtTime(st.time || 0)}`; if (key !== this.tKey) { this.tKey = key; const g = this.scr.g; g.clearRect(0, 0, 512, 256); g.fillStyle = '#9ff0df'; g.font = '500 136px "SP Mono",monospace'; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillText(key, 480, 132, 440); this.scr.needsUpdate = true; }
  }
}
const _c = new T.Color();
/** 세기(RMS 0~1) → 바늘 자리(−40~0 dB) */
const meter = (x) => clamp((20 * Math.log10(Math.max(1e-6, x)) + 40) / 40);
