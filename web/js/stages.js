// 무대 그림: 턴테이블 / 카세트 데크 / 모던. 모두 SVG 하나로 그리고 frame()에서 움직인다.
import { clamp, hashStr, surname, fmtTime } from './util.js';
import { backend } from './backend.js';
import { SceneStage } from './scenes.js';

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const k of kids.flat()) if (k != null) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
let uidN = 0;

// ── 글자 너비 재기(줄바꿈용) ──
const mctx = document.createElement('canvas').getContext('2d');
function measure(text, font) { mctx.font = font; return mctx.measureText(text).width; }
function wrap(text, font, maxW, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (measure(t, font) <= maxW || !cur) cur = t;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const keep = lines.slice(0, maxLines);
    let last = keep[maxLines - 1];
    while (last.length > 1 && measure(`${last}…`, font) > maxW) last = last.slice(0, -1);
    keep[maxLines - 1] = `${last.replace(/[\s,:;.]+$/, '')}…`;
    return keep;
  }
  return lines;
}
/** 제목을 "작품 / 악장" 두 덩어리로 나눠 라벨에 보기 좋게 */
function splitTitle(title) {
  const i = (title || '').indexOf(': ');
  return i > 0 ? [title.slice(0, i), title.slice(i + 2)] : [title || '', ''];
}

// ── 색 ──
const LABEL_INKS = ['#c79a2e', '#b04a32', '#2f5f63', '#384d78', '#6a7a3a', '#874060', '#d7ccb2', '#9d6230', '#4c6b4f', '#7b5aa6'];
const COVER_INKS = ['#2f5bea', '#0f766e', '#b45309', '#9f1239', '#4338ca', '#15803d', '#334155', '#a21caf', '#0e7490', '#b91c1c'];
function inkFor(t, inks) { return inks[hashStr((t && (t.composer || t.album)) || 'x') % inks.length]; }
function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

// ── 나뭇결(캔버스로 한 번 그려 이미지로 씀) ──
const WOODS = {
  walnut: { name: '호두나무', base: [86, 54, 34], dark: [48, 28, 17], light: [118, 78, 48] },
  oak: { name: '오크', base: [170, 124, 72], dark: [122, 84, 44], light: [198, 154, 98] },
  mahogany: { name: '마호가니', base: [104, 42, 28], dark: [60, 20, 13], light: [138, 62, 40] },
  black: { name: '검정 래커', base: [26, 24, 23], dark: [14, 13, 12], light: [40, 37, 35] },
};
export const WOOD_OPTIONS = Object.entries(WOODS).map(([k, v]) => [k, v.name]);
export const VINYL_OPTIONS = [['black', '검정'], ['smoke', '연기색'], ['oxblood', '적갈색'], ['amber', '호박색']];
const VINYLS = { black: '#0b0b0b', smoke: '#2d2c2b', oxblood: '#3b0d0f', amber: '#5a3608' };
export const SHELL_OPTIONS = [['smoke', '연기색'], ['black', '검정'], ['white', '흰색'], ['clear', '투명']];
export const VFD_OPTIONS = [['cyan', '청록'], ['amber', '호박'], ['green', '초록']];

const woodCache = new Map();
function woodTexture(kind, w = 1100, h = 760) {
  const key = `${kind}${w}x${h}`;
  if (woodCache.has(key)) return woodCache.get(key);
  const wd = WOODS[kind] || WOODS.walnut;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  const img = g.createImageData(w, h);
  // 값 노이즈
  const N = 256, perm = new Uint8Array(N * 2), vals = new Float32Array(N);
  let seed = 1234 + kind.length * 77;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < N; i++) { perm[i] = i; vals[i] = rnd(); }
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < N; i++) perm[i + N] = perm[i];
  const lerp = (a, b, t) => a + (b - a) * t;
  const sm = (t) => t * t * (3 - 2 * t);
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const a = vals[perm[(xi & 255) + perm[yi & 255]]], b = vals[perm[((xi + 1) & 255) + perm[yi & 255]]];
    const c = vals[perm[(xi & 255) + perm[(yi + 1) & 255]]], d = vals[perm[((xi + 1) & 255) + perm[(yi + 1) & 255]]];
    return lerp(lerp(a, b, sm(xf)), lerp(c, d, sm(xf)), sm(yf));
  };
  const black = kind === 'black';
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const warp = noise(x * 0.0011, y * 0.0045) * 2.2 + noise(x * 0.0035, y * 0.014) * 0.55;
      const t = y * 0.048 + warp * 2.6;
      const ring = Math.abs(Math.sin(t * Math.PI));
      const line = Math.pow(ring, 9);
      const fib = noise(x * 0.35, y * 0.012) * 0.5 + noise(x * 0.9, y * 0.05) * 0.25;
      let m = 0.55 + 0.25 * noise(x * 0.004, y * 0.002) - line * 0.42 + (fib - 0.37) * (black ? 0.12 : 0.36);
      m = clamp(m, 0, 1);
      const i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        const v = m < 0.5 ? lerp(wd.dark[k], wd.base[k], m * 2) : lerp(wd.base[k], wd.light[k], (m - 0.5) * 2);
        img.data[i + k] = v;
      }
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const url = cv.toDataURL('image/jpeg', 0.88);
  woodCache.set(key, url);
  return url;
}

// ── 공통 정의(그라데이션 등) ──
function metalDefs(id) {
  return s('defs', {},
    s('linearGradient', { id: `${id}-mv`, x1: 0, y1: 0, x2: 0, y2: 1 },
      s('stop', { offset: 0, 'stop-color': '#f2f2f0' }), s('stop', { offset: 0.45, 'stop-color': '#a9a9a6' }),
      s('stop', { offset: 0.55, 'stop-color': '#8e8e8b' }), s('stop', { offset: 1, 'stop-color': '#dededb' })),
    s('linearGradient', { id: `${id}-mh`, x1: 0, y1: 0, x2: 1, y2: 1 },
      s('stop', { offset: 0, 'stop-color': '#e9e9e6' }), s('stop', { offset: 0.5, 'stop-color': '#9c9c99' }),
      s('stop', { offset: 1, 'stop-color': '#d4d4d1' })),
    s('radialGradient', { id: `${id}-knob`, cx: 0.4, cy: 0.35, r: 0.75 },
      s('stop', { offset: 0, 'stop-color': '#efefec' }), s('stop', { offset: 0.6, 'stop-color': '#a6a6a2' }),
      s('stop', { offset: 1, 'stop-color': '#6d6d6a' })),
    s('filter', { id: `${id}-soft`, x: '-20%', y: '-20%', width: '140%', height: '140%' },
      s('feGaussianBlur', { stdDeviation: 7 })),
    s('filter', { id: `${id}-shadow`, x: '-20%', y: '-20%', width: '150%', height: '150%' },
      s('feGaussianBlur', { in: 'SourceAlpha', stdDeviation: 6 }),
      s('feOffset', { dx: 8, dy: 12, result: 'o' }),
      s('feComponentTransfer', {}, s('feFuncA', { type: 'linear', slope: 0.45 })),
      s('feMerge', {}, s('feMergeNode'), s('feMergeNode', { in: 'SourceGraphic' }))),
    s('filter', { id: `${id}-glow`, x: '-10%', y: '-30%', width: '120%', height: '160%' },
      s('feGaussianBlur', { stdDeviation: 3.2, result: 'b' }),
      s('feMerge', {}, s('feMergeNode', { in: 'b' }), s('feMergeNode', { in: 'SourceGraphic' }))));
}

// ═════════════════════════ 턴테이블 ═════════════════════════
class Turntable {
  constructor(root, cb) {
    this.cb = cb;
    this.id = `tt${++uidN}`;
    const id = this.id;
    this.C = { x: 400, y: 380 };
    this.P = { x: 870, y: 196 };
    this.L = 500;
    const dx = this.C.x - this.P.x, dy = this.C.y - this.P.y;
    this.d = Math.hypot(dx, dy);
    this.beta = deg(Math.atan2(dy, dx));
    this.restAng = this.beta - 48;
    this.rOut = 288; this.rIn = 120;
    this.armAng = this.restAng;
    this.recAng = 0;
    this.omega = 0;
    this.dragP = null;

    // 겹 구조: 고정 바탕 SVG + 돌아가는 라벨 SVG + 고정 반사 SVG + 톤암 SVG.
    // 라벨·톤암은 CSS 변환으로만 움직여 GPU가 합성한다(매 프레임 다시 그리지 않음 → 큰 화면에서도 부드럽다).
    this.root = root;
    this.wrap = document.createElement('div');
    this.wrap.className = 'tt-wrap';
    const layer = (cls) => s('svg', { class: `stage-svg tt-layer ${cls}`, viewBox: '0 0 1100 760', preserveAspectRatio: 'xMidYMid meet' });
    const svg = (this.svg = layer('tt-base'));
    this.spinLayer = layer('tt-spin');
    this.topLayer = layer('tt-top');
    this.armLayer = layer('tt-armlayer');
    const defs = metalDefs(id);
    defs.append(
      s('radialGradient', { id: `${id}-grooves`, cx: this.C.x, cy: this.C.y, r: 5.5, gradientUnits: 'userSpaceOnUse', spreadMethod: 'repeat' },
        s('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': 0 }),
        s('stop', { offset: 0.5, 'stop-color': '#fff', 'stop-opacity': 0.045 }),
        s('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0 })),
      s('radialGradient', { id: `${id}-sheen`, cx: this.C.x, cy: this.C.y, r: 300, gradientUnits: 'userSpaceOnUse' },
        s('stop', { offset: 0.3, 'stop-color': '#fff', 'stop-opacity': 0.02 }),
        s('stop', { offset: 0.75, 'stop-color': '#fff', 'stop-opacity': 0.13 }),
        s('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0.03 })),
      s('linearGradient', { id: `${id}-plinthlight`, x1: 0, y1: 0, x2: 0.4, y2: 1 },
        s('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': 0.10 }),
        s('stop', { offset: 0.5, 'stop-color': '#fff', 'stop-opacity': 0 }),
        s('stop', { offset: 1, 'stop-color': '#000', 'stop-opacity': 0.25 })),
      s('clipPath', { id: `${id}-plinth` }, s('rect', { x: 0, y: 0, width: 1100, height: 760, rx: 16 })),
      s('clipPath', { id: `${id}-rec` }, s('circle', { cx: this.C.x, cy: this.C.y, r: 300 })));
    svg.append(defs);

    // 받침(나무)
    this.wood = s('image', { x: 0, y: 0, width: 1100, height: 760, preserveAspectRatio: 'none', 'clip-path': `url(#${id}-plinth)` });
    svg.append(this.wood,
      s('rect', { x: 0, y: 0, width: 1100, height: 760, rx: 16, fill: `url(#${id}-plinthlight)` }),
      s('rect', { x: 1.5, y: 1.5, width: 1097, height: 757, rx: 15, fill: 'none', stroke: 'rgba(255,255,255,.14)', 'stroke-width': 2 }),
      s('rect', { x: 12, y: 12, width: 1076, height: 736, rx: 10, fill: 'none', stroke: 'rgba(0,0,0,.35)', 'stroke-width': 1.5 }));

    // 플래터 그림자 + 플래터(테두리 점무늬)
    const C = this.C;
    svg.append(s('circle', { cx: C.x + 6, cy: C.y + 10, r: 338, fill: 'rgba(0,0,0,.55)', filter: `url(#${id}-soft)` }));
    this.platter = s('g', {});
    this.platter.append(
      s('circle', { cx: C.x, cy: C.y, r: 336, fill: `url(#${id}-mh)` }),
      s('circle', { cx: C.x, cy: C.y, r: 336, fill: 'none', stroke: 'rgba(0,0,0,.45)', 'stroke-width': 2 }),
      s('circle', { cx: C.x, cy: C.y, r: 312, fill: '#2a2a2a' }));
    const dots = s('g', { fill: 'rgba(30,30,30,.75)' });
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * 360;
      dots.append(s('rect', { x: C.x + 320, y: C.y - 2.6, width: 12, height: 5.2, transform: `rotate(${a} ${C.x} ${C.y})` }));
    }
    this.platter.append(dots);
    svg.append(this.platter);

    // 음반: 홈은 동심원이라 돌려도 같아 보이므로 바탕에 고정하고, 라벨·먼지·트랙 고리만 돌린다
    this.vinyl = s('circle', { cx: C.x, cy: C.y, r: 300, fill: VINYLS.black });
    this.runout = s('circle', { cx: C.x, cy: C.y, r: 124, fill: VINYLS.black });
    svg.append(this.vinyl,
      s('circle', { cx: C.x, cy: C.y, r: 287, fill: `url(#${id}-grooves)` }),
      s('circle', { cx: C.x, cy: C.y, r: 297, fill: 'none', stroke: 'rgba(255,255,255,.06)', 'stroke-width': 3 }),
      this.runout);
    this.trackRings = s('g', { fill: 'none', stroke: 'rgba(0,0,0,.55)', 'stroke-width': 2.2 });
    this.dust = s('g', { stroke: 'rgba(255,255,255,.09)', 'stroke-width': 1.4, fill: 'none' });
    this.label = s('g', {});
    this.spinLayer.append(this.trackRings, this.dust, this.label);

    // 빛 반사(고정)
    const wedge = (a0, a1, r) => {
      const p = (a) => `${C.x + r * Math.cos(rad(a))} ${C.y + r * Math.sin(rad(a))}`;
      return `M${C.x} ${C.y} L${p(a0)} A${r} ${r} 0 0 1 ${p(a1)} Z`;
    };
    this.topLayer.append(s('g', { 'clip-path': `url(#${id}-rec)`, filter: `url(#${id}-soft)` },
      s('path', { d: wedge(-62, -28, 300), fill: `url(#${id}-sheen)` }),
      s('path', { d: wedge(118, 152, 300), fill: `url(#${id}-sheen)` })));
    // 축
    this.topLayer.append(s('circle', { cx: C.x, cy: C.y, r: 8, fill: `url(#${id}-knob)`, stroke: 'rgba(0,0,0,.5)' }));

    // 스트로브 등
    this.lamp = s('circle', { cx: 655, cy: 668, r: 7, fill: '#3a1c0c' });
    svg.append(s('rect', { x: 640, y: 655, width: 30, height: 26, rx: 3, fill: '#1b1b1b', stroke: 'rgba(255,255,255,.12)' }), this.lamp);

    // 톤암 받침·쉼대
    const P = this.P;
    const restTip = { x: P.x + this.L * 0.8 * Math.cos(rad(this.restAng)), y: P.y + this.L * 0.8 * Math.sin(rad(this.restAng)) };
    svg.append(
      s('circle', { cx: P.x + 4, cy: P.y + 8, r: 66, fill: 'rgba(0,0,0,.45)', filter: `url(#${id}-soft)` }),
      s('circle', { cx: P.x, cy: P.y, r: 64, fill: '#1e1e1e', stroke: 'rgba(255,255,255,.12)', 'stroke-width': 2 }),
      s('circle', { cx: P.x, cy: P.y, r: 44, fill: `url(#${id}-mh)` }),
      s('rect', { x: restTip.x - 14, y: restTip.y - 10, width: 28, height: 20, rx: 3, fill: '#1c1c1c', stroke: 'rgba(255,255,255,.15)' }),
      s('rect', { x: restTip.x - 8, y: restTip.y - 4, width: 16, height: 8, fill: '#3b3b3b' }));

    // 톤암(돌아가는 부분)
    const arm = (this.arm = s('g', { class: 'tt-arm', filter: `url(#${id}-shadow)`, transform: `translate(${this.P.x} ${this.P.y}) rotate(${this.restAng})` }));
    const L = this.L;
    // 헤드셸: 관 끝(L-70)을 축으로 꺾여 관에 붙고, 바늘 끝이 축에서 약 L 거리(판 위치 계산과 같은 자리)에 온다
    const HB = L - 70;
    const head = s('g', { transform: `translate(${HB} 0) rotate(-24)` },
      s('path', { d: 'M62 -16 L70 -44', stroke: '#bdbdba', 'stroke-width': 5, 'stroke-linecap': 'round' }),  // 손잡이(판 바깥쪽)
      s('path', { d: 'M-4 -9 L76 -16 Q84 -16 84 -8 L84 9 Q84 17 76 17 L-4 9 Z', fill: '#2b2b2b', stroke: 'rgba(255,255,255,.18)', 'stroke-width': 1.5 }),
      s('rect', { x: 30, y: -12, width: 46, height: 25, rx: 2, fill: '#141414' }),  // 카트리지
      s('rect', { x: 30, y: -12, width: 46, height: 6, rx: 2, fill: '#c38b3a' }),
      s('circle', { cx: 40, cy: 0.5, r: 2, fill: '#5a5a5a' }), s('circle', { cx: 66, cy: 0.5, r: 2, fill: '#5a5a5a' }));
    const collar = s('rect', { x: HB - 10, y: -10, width: 18, height: 20, rx: 3, fill: '#1f1f1f', stroke: 'rgba(255,255,255,.15)' });  // 관과 헤드셸 잇는 고리
    arm.append(
      s('rect', { x: -168, y: -30, width: 86, height: 60, rx: 6, fill: `url(#${id}-mv)`, stroke: 'rgba(0,0,0,.35)' }),
      s('rect', { x: -84, y: -9, width: 90, height: 18, fill: `url(#${id}-mv)` }),
      s('rect', { x: 0, y: -7, width: L - 70, height: 14, rx: 7, fill: `url(#${id}-mv)`, stroke: 'rgba(0,0,0,.25)' }),
      head, collar,
      s('circle', { cx: 0, cy: 0, r: 26, fill: `url(#${id}-knob)`, stroke: 'rgba(0,0,0,.4)' }),
      s('circle', { cx: 0, cy: 0, r: 8, fill: '#2a2a2a' }),
      s('rect', { x: -10, y: -40, width: L + 30, height: 80, class: 'hit' }));
    this.armLayer.append(arm);
    this.setupArmDrag();

    // 시작/정지 단추
    this.btn = s('g', { class: 'tt-btn' });
    this.btnFace = s('rect', { x: 936, y: 652, width: 128, height: 58, rx: 4, fill: `url(#${id}-mv)`, stroke: 'rgba(0,0,0,.5)', 'stroke-width': 2 });
    // 불빛은 단추 위쪽 가운데, 글자는 그 아래(서로 겹치지 않게, 글자는 단추 폭 안에 맞춘다)
    this.btnLed = s('rect', { x: 988, y: 661, width: 24, height: 6, rx: 1, fill: '#3a1c0c' });
    let bfs = 14;
    while (bfs > 9 && measure('START·STOP', `700 ${bfs}px "SP Cond"`) + 9 * 1.5 > 100) bfs -= 0.5;
    this.btn.append(this.btnFace, this.btnLed,
      s('text', { x: 1000, y: 696, 'text-anchor': 'middle', 'font-family': 'SP Cond', 'font-weight': 700, 'font-size': bfs, 'letter-spacing': 1.5, fill: '#2a2a2a' }, 'START·STOP'));
    this.btn.addEventListener('click', () => this.cb.onToggle());
    svg.append(this.btn, s('text', { x: 1000, y: 738, 'text-anchor': 'middle', 'font-family': 'SP Cond', 'font-size': 13, 'letter-spacing': 3, fill: 'rgba(255,255,255,.55)' }, '33⅓ RPM'));

    // 볼륨 손잡이
    const K = { x: 1000, y: 520 };
    this.K = K;
    const knob = (this.knob = s('g', { class: 'tt-knob' }));
    const ticks = s('g', { stroke: 'rgba(255,255,255,.4)', 'stroke-width': 2 });
    for (let i = 0; i <= 10; i++) {
      const a = rad(-225 + i * 27);
      ticks.append(s('line', { x1: K.x + 52 * Math.cos(a), y1: K.y + 52 * Math.sin(a), x2: K.x + 60 * Math.cos(a), y2: K.y + 60 * Math.sin(a) }));
    }
    this.knobRot = s('g', {});
    this.knobRot.append(
      s('circle', { cx: K.x, cy: K.y, r: 44, fill: '#202020', stroke: '#0d0d0d', 'stroke-width': 3, 'stroke-dasharray': '3 3' }),
      s('circle', { cx: K.x, cy: K.y, r: 36, fill: `url(#${id}-knob)` }),
      s('rect', { x: K.x - 2.5, y: K.y - 34, width: 5, height: 18, fill: '#1c1c1c' }));
    knob.append(s('circle', { cx: K.x + 4, cy: K.y + 7, r: 46, fill: 'rgba(0,0,0,.45)', filter: `url(#${id}-soft)` }), ticks, this.knobRot,
      s('circle', { cx: K.x, cy: K.y, r: 64, class: 'hit' }));
    svg.append(knob, s('text', { x: K.x, y: K.y + 90, 'text-anchor': 'middle', 'font-family': 'SP Cond', 'font-size': 13, 'letter-spacing': 3, fill: 'rgba(255,255,255,.55)' }, 'VOLUME'));
    this.setupKnob();

    // 끌 때 시간 표시
    this.tip = s('g', { visibility: 'hidden', 'pointer-events': 'none' },
      s('rect', { x: -48, y: -20, width: 96, height: 34, rx: 3, fill: 'rgba(0,0,0,.8)' }),
      s('text', { x: 0, y: 5, 'text-anchor': 'middle', fill: '#fff', class: 'tt-tip' }, ''));
    this.topLayer.append(this.tip);

    this.wrap.append(svg, this.spinLayer, this.topLayer, this.armLayer);
    root.append(this.wrap);
    // 라벨 회전은 Web Animations로(합성 스레드에서 돈다). 빠르기는 frame()에서 playbackRate로 조절
    this.spin = this.spinLayer.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 1800, iterations: Infinity });
    this.spin.pause();
    // 감싸는 상자를 1100:760 비율로 꼭 맞춘다(겹들의 회전 중심이 그림과 어긋나지 않게)
    this.ro = new ResizeObserver(() => {
      const W = root.clientWidth, H = root.clientHeight;
      if (!W || !H) return;
      const w = Math.min(W, (H * 1100) / 760);
      this.wrap.style.width = `${w}px`;
      this.wrap.style.height = `${(w * 760) / 1100}px`;
    });
    this.ro.observe(root);
  }

  angForR(r) {
    const { L, d } = this;
    const c = clamp((L * L + d * d - r * r) / (2 * L * d), -1, 1);
    return this.beta - deg(Math.acos(c));
  }
  rForAng(a) {
    const { L, d } = this;
    const phi = rad(this.beta - a);
    return Math.sqrt(Math.max(0, L * L + d * d - 2 * L * d * Math.cos(phi)));
  }
  angForProgress(p) { return this.angForR(this.rOut - clamp(p, 0, 1) * (this.rOut - this.rIn)); }
  progressForAng(a) { return clamp((this.rOut - this.rForAng(a)) / (this.rOut - this.rIn), 0, 1); }

  toLocal(e) {
    const pt = this.svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    return pt.matrixTransform(this.svg.getScreenCTM().inverse());
  }

  setupArmDrag() {
    const arm = this.arm;
    // 끌어야만 탐색한다. 톡 누르면 아무 일 없고(재생/정지는 단추로만), 터치가 스크롤로 바뀌면(pointercancel) 아무것도 안 한다.
    // (전에는 누르기만 해도 그 각도로 탐색해, 손가락 위치에 따라 곡 끝으로 가서 다음 곡으로 넘어갔다)
    arm.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      arm.setPointerCapture(e.pointerId);
      const x0 = e.clientX, y0 = e.clientY;
      let moved = false;
      const lo = this.angForProgress(0), hi = this.angForProgress(1);
      const upd = (ev) => {
        const p = this.toLocal(ev);
        const a = clamp(deg(Math.atan2(p.y - this.P.y, p.x - this.P.x)), lo, hi);
        this.dragP = this.progressForAng(a);
        this.armAng = a;
        const tip = { x: this.P.x + this.L * Math.cos(rad(a)), y: this.P.y + this.L * Math.sin(rad(a)) };
        this.tip.setAttribute('transform', `translate(${tip.x} ${tip.y - 60})`);
        this.tip.setAttribute('visibility', 'visible');
        this.tip.lastChild.textContent = fmtTime(this.dragP * (this.cb.duration() || 0));
      };
      const mv = (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
        if (!moved) { moved = true; arm.classList.add('drag'); }
        upd(ev);
      };
      const end = (ok) => {
        arm.removeEventListener('pointermove', mv);
        arm.removeEventListener('pointerup', up);
        arm.removeEventListener('pointercancel', cancel);
        arm.classList.remove('drag');
        this.tip.setAttribute('visibility', 'hidden');
        if (ok && moved && this.dragP != null) this.cb.onSeekFrac(Math.min(this.dragP, 0.99), true, 'arm');
        this.dragP = null;
      };
      const up = () => end(true), cancel = () => end(false);
      arm.addEventListener('pointermove', mv);
      arm.addEventListener('pointerup', up);
      arm.addEventListener('pointercancel', cancel);
    });
  }

  setupKnob() {
    const k = this.knob;
    k.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      k.setPointerCapture(e.pointerId);
      const y0 = e.clientY, v0 = this.cb.volume();
      const mv = (ev) => this.cb.onVolume(clamp(v0 + (y0 - ev.clientY) / 160, 0, 1));
      const up = () => { k.removeEventListener('pointermove', mv); k.removeEventListener('pointerup', up); };
      k.addEventListener('pointermove', mv);
      k.addEventListener('pointerup', up);
    });
    k.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.cb.onVolume(clamp(this.cb.volume() - Math.sign(e.deltaY) * 0.05, 0, 1));
    }, { passive: false });
  }

  setOptions(o) {
    this.wood.setAttribute('href', woodTexture(o.wood || 'walnut'));
    this.vinylColor = VINYLS[o.vinyl] || VINYLS.black;
    this.vinyl.setAttribute('fill', this.vinylColor);
    this.runout.setAttribute('fill', this.vinylColor);
  }

  setTrack(t) {
    const C = this.C;
    this.label.replaceChildren();
    this.dust.replaceChildren();
    this.trackRings.replaceChildren();
    const ink = t ? inkFor(t, LABEL_INKS) : '#3a3a3a';
    const dark = lum(ink) > 0.35;
    const fg = dark ? '#1d1a16' : '#f3ecdf';
    const fg2 = dark ? 'rgba(29,26,22,.7)' : 'rgba(243,236,223,.75)';
    this.label.append(
      s('circle', { cx: C.x, cy: C.y, r: 104, fill: ink }),
      s('circle', { cx: C.x, cy: C.y, r: 96, fill: 'none', stroke: fg2, 'stroke-width': 1 }),
      s('circle', { cx: C.x, cy: C.y, r: 104, fill: 'none', stroke: 'rgba(0,0,0,.35)', 'stroke-width': 2 }));
    const art = t?.hasArt ? backend.artUrl(t.id) : null;
    if (art) {
      // 앨범 표지를 라벨로 인쇄한 음반처럼: 원으로 잘라 함께 돌고, 가장자리만 살짝 어둡게
      const clip = `${this.id}-lbl`;
      this.label.append(
        s('clipPath', { id: clip }, s('circle', { cx: C.x, cy: C.y, r: 104 })),
        s('image', { href: art, x: C.x - 104, y: C.y - 104, width: 208, height: 208, preserveAspectRatio: 'xMidYMid slice', 'clip-path': `url(#${clip})` }),
        s('circle', { cx: C.x, cy: C.y, r: 100, fill: 'none', stroke: 'rgba(0,0,0,.28)', 'stroke-width': 8 }),
        s('circle', { cx: C.x, cy: C.y, r: 104, fill: 'none', stroke: 'rgba(0,0,0,.45)', 'stroke-width': 2 }),
        s('circle', { cx: C.x, cy: C.y, r: 14, fill: 'rgba(0,0,0,.25)' }));
    } else if (t) {
      const comp = surname(t.composer || t.artist || '').toUpperCase() || 'UNKNOWN';
      let fs = 34;
      while (fs > 18 && measure(comp, `700 ${fs}px "SP Cond"`) > 150) fs -= 2;
      this.label.append(s('text', { x: C.x, y: C.y - 30, 'text-anchor': 'middle', 'font-family': 'SP Cond', 'font-weight': 700, 'font-size': fs, 'letter-spacing': 2.5, fill: fg }, comp));
      const [work, mvt] = splitTitle(t.title);
      const lines = [...wrap(work, '500 13px "SP Latin"', 168, mvt ? 2 : 3), ...(mvt ? wrap(mvt, '500 13px "SP Latin"', 150, 1) : [])];
      lines.forEach((ln, i) => this.label.append(s('text', { x: C.x, y: C.y + 18 + i * 16, 'text-anchor': 'middle', 'font-family': 'SP Latin', 'font-weight': 500, 'font-size': 13, fill: fg }, ln)));
      this.label.append(
        s('text', { x: C.x - 70, y: C.y + 4, 'text-anchor': 'middle', 'font-family': 'SP Cond', 'font-weight': 600, 'font-size': 12, fill: fg2 }, 'A'),
        s('text', { x: C.x + 70, y: C.y + 4, 'text-anchor': 'middle', 'font-family': 'SP Mono', 'font-size': 11, fill: fg2 }, String(t.trackNo || '').padStart(2, '0')),
        s('text', { x: C.x, y: C.y - 72, 'text-anchor': 'middle', 'font-family': 'SP Cond', 'font-weight': 500, 'font-size': 10, 'letter-spacing': 2, fill: fg2 },
          (t.album || '').toUpperCase().slice(0, 34)),
        s('text', { x: C.x, y: C.y + 88, 'text-anchor': 'middle', 'font-family': 'SP Cond', 'font-size': 10, 'letter-spacing': 2, fill: fg2 }, '33⅓'));
    }
    if (t) {
      // 곡마다 다른 먼지 자국과 트랙 사이 고리(돌아가는 게 보이도록)
      let seed = hashStr(t.id);
      const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 7; i++) {
        const rr = 140 + r() * 150, a0 = r() * 360, len = 6 + r() * 22;
        const p = (a) => `${C.x + rr * Math.cos(rad(a))} ${C.y + rr * Math.sin(rad(a))}`;
        this.dust.append(s('path', { d: `M${p(a0)} A${rr} ${rr} 0 0 1 ${p(a0 + len)}` }));
      }
      for (const rr of [168 + r() * 20, 212 + r() * 20, 252 + r() * 18]) this.trackRings.append(s('circle', { cx: C.x, cy: C.y, r: rr }));
    }
  }

  frame(dt, st) {
    // 톤암: 재생 중이면 진행도에 맞는 홈 위로, 아니면 쉼대로
    if (this.dragP == null) {
      const target = st.playing ? this.angForProgress(st.progress) : this.restAng;
      this.armAng += (target - this.armAng) * Math.min(1, dt * 3.2);
    }
    const delta = this.armAng - this.restAng;
    if (Math.abs(delta - (this.lastArm ?? 1e9)) > 0.005) {
      this.lastArm = delta;
      this.armLayer.style.transform = `rotate(${delta.toFixed(3)}deg)`;
    }
    // 회전: 33⅓rpm = 200°/s, 켤 때 천천히 빨라지고 끌 때 천천히 멈춘다(빠르기만 바꾸고 도는 건 합성 스레드가)
    const want = st.playing && !st.reduceMotion ? 200 : 0;
    this.omega += (want - this.omega) * Math.min(1, dt * (want ? 2.6 : 1.4));
    if (this.omega < 0.5 && !want) this.omega = 0;
    const rate = this.omega / 200;
    if (rate <= 0) { if (this.spin.playState === 'running') this.spin.pause(); }
    else {
      if (Math.abs(rate - this.spin.playbackRate) > 0.004 || (rate === 1 && this.spin.playbackRate !== 1)) this.spin.playbackRate = rate;
      if (this.spin.playState !== 'running') this.spin.play();
    }
    const on = st.playing;
    if (on !== this.lastOn) {
      this.lastOn = on;
      this.lamp.setAttribute('fill', on ? '#ffb347' : '#3a1c0c');
      this.lamp.setAttribute('filter', on ? `url(#${this.id}-glow)` : null);
      this.btnLed.setAttribute('fill', on ? '#ff8a2a' : '#3a1c0c');
      this.btnFace.setAttribute('transform', on ? 'translate(0 2)' : '');
    }
    const v = st.volume;
    if (v !== this.lastVol) {
      this.lastVol = v;
      this.knobRot.setAttribute('transform', `rotate(${-135 + v * 270} ${this.K.x} ${this.K.y})`);
    }
  }

  destroy() { this.ro.disconnect(); this.spin.cancel(); this.wrap.remove(); }
}

// ═════════════════════════ 카세트 데크 ═════════════════════════
const SHELLS = {
  smoke: { fill: 'rgba(52,50,48,.92)', edge: '#1d1c1b', screw: '#9a9a96' },
  black: { fill: '#161616', edge: '#050505', screw: '#7d7d7a' },
  white: { fill: '#e8e7e3', edge: '#b9b8b3', screw: '#8d8d89' },
  clear: { fill: 'rgba(170,200,205,.22)', edge: 'rgba(200,230,235,.5)', screw: '#c9cfd0' },
};
const VFD = { cyan: '#4fe0cf', amber: '#ffb547', green: '#7ef08f' };

class Cassette {
  constructor(root, cb) {
    this.cb = cb;
    this.id = `cs${++uidN}`;
    const id = this.id;
    this.angL = 0; this.angR = 0; this.speed = 0;
    this.peak = [0, 0]; this.lev = [0, 0]; this.peakHold = [0, 0];
    const svg = (this.svg = s('svg', { class: 'stage-svg', viewBox: '0 0 1000 760', preserveAspectRatio: 'xMidYMid meet' }));
    const defs = metalDefs(id);
    defs.append(
      s('pattern', { id: `${id}-brush`, width: 6, height: 3, patternUnits: 'userSpaceOnUse' },
        s('rect', { width: 6, height: 1, fill: 'rgba(255,255,255,.025)' })),
      s('linearGradient', { id: `${id}-glass`, x1: 0, y1: 0, x2: 1, y2: 1 },
        s('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': 0.10 }),
        s('stop', { offset: 0.35, 'stop-color': '#fff', 'stop-opacity': 0.02 }),
        s('stop', { offset: 0.6, 'stop-color': '#fff', 'stop-opacity': 0 }),
        s('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0.06 })),
      s('clipPath', { id: `${id}-win` }, s('rect', { x: 300, y: 222, width: 400, height: 108, rx: 10 })));
    svg.append(defs);

    // 앞판
    svg.append(
      s('rect', { x: 0, y: 0, width: 1000, height: 760, rx: 10, fill: '#1a1b1e' }),
      s('rect', { x: 0, y: 0, width: 1000, height: 760, rx: 10, fill: `url(#${id}-brush)` }),
      s('rect', { x: 1, y: 1, width: 998, height: 758, rx: 9, fill: 'none', stroke: 'rgba(255,255,255,.08)', 'stroke-width': 2 }),
      s('rect', { x: 86, y: 44, width: 828, height: 478, rx: 12, fill: '#08090a', stroke: 'rgba(255,255,255,.1)', 'stroke-width': 2 }));

    // 카세트 껍데기
    this.shell = s('rect', { x: 128, y: 74, width: 744, height: 424, rx: 20 });
    this.shellEdge = s('rect', { x: 128, y: 74, width: 744, height: 424, rx: 20, fill: 'none', 'stroke-width': 3 });
    svg.append(this.shell);
    // 감긴 테이프 + 허브(창 안에서만 보임)
    this.packs = s('g', { 'clip-path': `url(#${id}-win)` });
    this.packL = s('circle', { cx: 390, cy: 276, r: 100, fill: '#2a1d15' });
    this.packR = s('circle', { cx: 610, cy: 276, r: 50, fill: '#2a1d15' });
    this.packs.append(s('rect', { x: 300, y: 222, width: 400, height: 108, fill: '#0c0c0c' }), this.packL, this.packR);
    svg.append(this.packs);
    const hub = (cx) => {
      const g = s('g', {});
      g.append(s('circle', { cx, cy: 276, r: 32, fill: '#ecebe7' }), s('circle', { cx, cy: 276, r: 15, fill: '#111' }));
      for (let i = 0; i < 6; i++) g.append(s('rect', { x: cx - 4, y: 276 - 15, width: 8, height: 9, fill: '#ecebe7', transform: `rotate(${i * 60} ${cx} 276)` }));
      for (let i = 0; i < 3; i++) g.append(s('rect', { x: cx - 3, y: 276 - 31, width: 6, height: 8, fill: '#bdbcb7', transform: `rotate(${i * 120 + 30} ${cx} 276)` }));
      return g;
    };
    this.hubL = hub(390); this.hubR = hub(610);
    svg.append(s('g', { 'clip-path': `url(#${id}-win)` }, this.hubL, this.hubR));

    // 라벨(창 자리를 뚫은 종이)
    this.label = s('g', {});
    svg.append(this.label);
    svg.append(s('rect', { x: 300, y: 222, width: 400, height: 108, rx: 10, fill: `url(#${id}-glass)`, stroke: 'rgba(0,0,0,.6)', 'stroke-width': 3 }));
    // 아래쪽 사다리꼴과 테이프 길
    this.bottom = s('path', { d: 'M286 498 L318 418 L682 418 L714 498 Z' });
    svg.append(this.bottom,
      s('rect', { x: 330, y: 482, width: 340, height: 6, fill: '#2a1d15' }),
      ...[352, 410, 590, 648].map((x) => s('circle', { cx: x, cy: 452, r: 9, fill: '#0b0b0b' })),
      ...[466, 534].map((x) => s('rect', { x: x - 9, y: 440, width: 18, height: 20, fill: '#0b0b0b' })));
    this.screws = s('g', {});
    for (const [x, y] of [[152, 98], [848, 98], [152, 474], [848, 474], [500, 474]]) {
      this.screws.append(s('circle', { cx: x, cy: y, r: 8 }), s('path', { d: `M${x - 5} ${y}h10M${x} ${y - 5}v10`, stroke: 'rgba(0,0,0,.6)', 'stroke-width': 1.6 }));
    }
    svg.append(this.screws, this.shellEdge);
    // 덮개 유리
    svg.append(s('rect', { x: 86, y: 44, width: 828, height: 478, rx: 12, fill: `url(#${id}-glass)`, 'pointer-events': 'none' }));

    // 형광 표시창
    svg.append(s('rect', { x: 86, y: 552, width: 828, height: 172, rx: 6, fill: '#040606', stroke: 'rgba(255,255,255,.08)', 'stroke-width': 2 }));
    this.vfd = s('g', { filter: `url(#${id}-glow)` });
    // 상태 표시: 기호는 글자(▶·❚❚)로 쓰면 iPhone·iPad가 이모지 단추로 그려서 도형으로 그린다(색은 표시창 fill을 따름)
    this.statusIcon = s('path', { d: '' });
    this.status = s('text', { x: 144, y: 596, 'font-family': 'SP Cond', 'font-weight': 600, 'font-size': 20, 'letter-spacing': 3 }, '');
    this.counter = s('text', { x: 116, y: 684, 'font-family': 'SP Mono', 'font-weight': 500, 'font-size': 76, 'letter-spacing': 2 }, '0:00');
    this.trackNo = s('text', { x: 404, y: 596, 'font-family': 'SP Cond', 'font-weight': 500, 'font-size': 16, 'letter-spacing': 2, 'text-anchor': 'end' }, '');
    this.vfd.append(this.statusIcon, this.status, this.counter, this.trackNo);
    // 막대 레벨미터
    this.segs = [[], []];
    const N = 26, x0 = 470, w = 13, gap = 4;
    ['L', 'R'].forEach((ch, row) => {
      const y = 600 + row * 44;
      this.vfd.append(s('text', { x: 446, y: y + 15, 'font-family': 'SP Cond', 'font-weight': 600, 'font-size': 16, 'text-anchor': 'middle' }, ch));
      for (let i = 0; i < N; i++) {
        const r = s('rect', { x: x0 + i * (w + gap), y, width: w, height: 18 });
        this.segs[row].push(r);
        this.vfd.append(r);
      }
    });
    const scale = [[-30, 0], [-20, 6], [-10, 12], [-6, 15], [-3, 18], [0, 21], [3, 24]];
    for (const [db, i] of scale) this.vfd.append(s('text', { x: x0 + i * (w + gap) + w / 2, y: 704, 'font-family': 'SP Mono', 'font-size': 12, 'text-anchor': 'middle', opacity: 0.7 }, db > 0 ? `+${db}` : db));
    svg.append(this.vfd);
    root.append(svg);
  }

  setOptions(o) {
    const sh = SHELLS[o.shell] || SHELLS.smoke;
    this.shell.setAttribute('fill', sh.fill);
    this.shellEdge.setAttribute('stroke', sh.edge);
    this.bottom.setAttribute('fill', o.shell === 'white' ? '#d6d5d0' : o.shell === 'clear' ? 'rgba(170,200,205,.3)' : '#232323');
    this.screws.setAttribute('fill', sh.screw);
    this.color = VFD[o.display] || VFD.cyan;
    this.vfd.setAttribute('fill', this.color);
    this.lastSegs = null;
  }

  setTrack(t) {
    this.track = t;
    const L = this.label;
    L.replaceChildren();
    const ink = t ? inkFor(t, COVER_INKS) : '#555';
    // 창 부분을 비운 라벨 종이
    L.append(s('path', {
      d: 'M166 102 h668 a8 8 0 0 1 8 8 v272 a8 8 0 0 1 -8 8 h-668 a8 8 0 0 1 -8 -8 v-272 a8 8 0 0 1 8 -8 Z M310 222 h380 a10 10 0 0 1 10 10 v88 a10 10 0 0 1 -10 10 h-380 a10 10 0 0 1 -10 -10 v-88 a10 10 0 0 1 10 -10 Z',
      fill: '#efede6', 'fill-rule': 'evenodd',
    }));
    L.append(s('rect', { x: 158, y: 344, width: 684, height: 46, fill: ink }),
      s('text', { x: 186, y: 162, 'font-family': 'SP Cond', 'font-weight': 700, 'font-size': 46, fill: ink }, 'A'));
    for (let i = 0; i < 2; i++) L.append(s('line', { x1: 236, x2: 816, y1: 166 + i * 34, y2: 166 + i * 34, stroke: 'rgba(0,0,0,.18)', 'stroke-width': 1.4 }));
    if (t) {
      const comp = (t.composer || t.artist || '').toUpperCase();
      L.append(s('text', { x: 240, y: 158, 'font-family': 'SP Cond', 'font-weight': 700, 'font-size': 26, 'letter-spacing': 2, fill: '#1d1d1d' }, comp.slice(0, 40)));
      const [work, mvt] = splitTitle(t.title);
      const line = wrap(mvt ? `${work} — ${mvt}` : work, '500 20px "SP Latin"', 570, 1)[0] || '';
      L.append(s('text', { x: 240, y: 192, 'font-family': 'SP Latin', 'font-weight': 500, 'font-size': 20, fill: '#2a2a2a' }, line));
      L.append(s('text', { x: 186, y: 374, 'font-family': 'SP Cond', 'font-weight': 600, 'font-size': 17, 'letter-spacing': 3, fill: lum(ink) > 0.4 ? '#111' : '#fff' },
        (t.album || '').toUpperCase().slice(0, 44)));
      L.append(s('text', { x: 814, y: 374, 'text-anchor': 'end', 'font-family': 'SP Mono', 'font-size': 16, fill: lum(ink) > 0.4 ? '#111' : '#fff' }, fmtTime(t.duration)));
      // 앨범 표지: 창 왼쪽 빈 라벨 자리에 붙인 작은 사진
      const art = t.hasArt ? backend.artUrl(t.id) : null;
      if (art) {
        L.append(s('rect', { x: 171, y: 213, width: 118, height: 118, fill: '#fff', stroke: 'rgba(0,0,0,.25)', 'stroke-width': 1 }),
          s('image', { href: art, x: 174, y: 216, width: 112, height: 112, preserveAspectRatio: 'xMidYMid slice' }));
      }
    }
    this.trackNo.textContent = t ? `TRACK ${String(t.trackNo || 0).padStart(2, '0')}` : '';
  }

  frame(dt, st) {
    const p = clamp(st.progress || 0, 0, 1);
    const rMin = 44, rMax = 118;
    const rL = Math.sqrt(rMin * rMin + (1 - p) * (rMax * rMax - rMin * rMin));
    const rR = Math.sqrt(rMin * rMin + p * (rMax * rMax - rMin * rMin));
    this.packL.setAttribute('r', rL.toFixed(1));
    this.packR.setAttribute('r', rR.toFixed(1));
    const want = st.playing && !st.reduceMotion ? 1 : 0;
    this.speed += (want - this.speed) * Math.min(1, dt * 4);
    const v = 9600 * this.speed * dt;
    this.angL = (this.angL + v / rL) % 360;
    this.angR = (this.angR + v / rR) % 360;
    this.hubL.setAttribute('transform', `rotate(${this.angL} 390 276)`);
    this.hubR.setAttribute('transform', `rotate(${this.angR} 610 276)`);
    this.counter.textContent = fmtTime(st.time || 0);
    const stText = st.playing ? 'PLAY' : st.time > 0.5 ? 'PAUSE' : 'STOP';
    if (stText !== this.status.textContent) {
      this.status.textContent = stText;
      this.statusIcon.setAttribute('d', {
        PLAY: 'M121 580 L135 588 L121 596 Z',
        PAUSE: 'M121 581 h5 v15 h-5 Z M130 581 h5 v15 h-5 Z',
        STOP: 'M121 581 h14 v14 h-14 Z',
      }[stText]);
    }
    // 레벨: dBFS → 칸 수(−30 dB=0칸 … +3 dB=24칸), 빨리 오르고 천천히 내려온다
    const lv = [st.levels.l, st.levels.r].map((x) => (x > 1e-5 ? 20 * Math.log10(x) + 12 : -60));
    const out = [];
    for (let c = 0; c < 2; c++) {
      const target = clamp(((lv[c] + 30) / 33) * 24, 0, 26);
      this.lev[c] = target > this.lev[c] ? target : this.lev[c] + (target - this.lev[c]) * Math.min(1, dt * 6);
      if (this.lev[c] >= this.peak[c]) { this.peak[c] = this.lev[c]; this.peakHold[c] = 0.9; }
      else { this.peakHold[c] -= dt; if (this.peakHold[c] < 0) this.peak[c] = Math.max(this.lev[c], this.peak[c] - dt * 12); }
      out.push(Math.round(this.lev[c]), Math.round(this.peak[c]));
    }
    const key = out.join(',');
    if (key === this.lastSegs) return;
    this.lastSegs = key;
    for (let c = 0; c < 2; c++) {
      const n = out[c * 2], pk = out[c * 2 + 1];
      this.segs[c].forEach((r, i) => {
        const lit = i < n || (i === pk - 1 && pk > 0);
        r.setAttribute('opacity', lit ? (i >= 21 ? 1 : 0.95) : 0.1);
        r.setAttribute('fill', i >= 21 ? '#ff6a4d' : this.color);
      });
    }
  }

  destroy() { this.svg.remove(); }
}

// ═════════════════════════ 모던 ═════════════════════════
class Modern {
  constructor(root, cb) {
    this.cb = cb;
    this.id = `md${++uidN}`;
    const svg = (this.svg = s('svg', { class: 'stage-svg', viewBox: '0 0 600 700', preserveAspectRatio: 'xMidYMid meet' }));
    this.cover = s('g', {});
    this.bars = s('g', {});
    this.n = 48;
    this.barEls = [];
    this.vals = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const r = s('rect', { x: i * (600 / this.n) + 2, y: 690, width: 600 / this.n - 4, height: 2, style: 'fill: var(--accent)' });
      this.barEls.push(r);
      this.bars.append(r);
    }
    svg.append(s('clipPath', { id: `${this.id}-c` }, s('rect', { x: 0, y: 0, width: 600, height: 600 })), this.cover, this.bars);
    root.append(svg);
  }

  setOptions(o) { this.showBars = o.spectrum !== false; this.bars.setAttribute('visibility', this.showBars ? 'visible' : 'hidden'); }

  setTrack(t) {
    const g = this.cover;
    g.replaceChildren();
    const ink = t ? inkFor(t, COVER_INKS) : '#9a9ea5';
    g.append(s('rect', { x: 0, y: 0, width: 600, height: 600, fill: ink }));
    if (!t) return;
    if (t.hasArt && backend.artUrl(t.id)) {
      g.append(s('image', { href: backend.artUrl(t.id), x: 0, y: 0, width: 600, height: 600, preserveAspectRatio: 'xMidYMid slice', 'clip-path': `url(#${this.id}-c)` }));
      return;
    }
    const fg = lum(ink) > 0.45 ? '#101010' : '#ffffff';
    const name = surname(t.composer || t.artist || '') || '—';
    let fs = 132;
    while (fs > 48 && measure(name, `700 ${fs}px "SP Latin"`) > 520) fs -= 4;
    g.append(
      s('text', { x: 40, y: 64, 'font-family': 'SP Mono', 'font-size': 20, fill: fg, opacity: 0.8 }, String(t.trackNo || '').padStart(2, '0')),
      s('text', { x: 560, y: 64, 'text-anchor': 'end', 'font-family': 'SP Cond', 'font-weight': 500, 'font-size': 16, 'letter-spacing': 3, fill: fg, opacity: 0.8 },
        (t.album || '').toUpperCase().slice(0, 40)),
      s('text', { x: 34, y: 318, 'font-family': 'SP Latin', 'font-weight': 700, 'font-size': fs, 'letter-spacing': -2, fill: fg }, name),
      s('rect', { x: 40, y: 352, width: 520, height: 2, fill: fg, opacity: 0.85 }));
    const [work, mvt] = splitTitle(t.title);
    const lines = [...wrap(work, '500 26px "SP Latin"', 520, mvt ? 2 : 3), ...(mvt ? wrap(mvt, '400 26px "SP Latin"', 520, 2) : [])];
    lines.forEach((ln, i) => g.append(s('text', { x: 40, y: 400 + i * 36, 'font-family': 'SP Latin', 'font-weight': i < (mvt ? Math.min(2, lines.length - 1) : 3) ? 500 : 400, 'font-size': 26, fill: fg, opacity: i >= 2 && mvt ? 0.85 : 1 }, ln)));
  }

  frame(dt, st) {
    if (!this.showBars) return;
    const spec = st.playing ? st.spectrum : null;
    const n = this.n;
    for (let i = 0; i < n; i++) {
      let v = 0;
      if (spec) {
        // 로그 간격: 약 60 Hz ~ 12 kHz
        const a = Math.floor(2 * Math.pow(spec.length / 4, i / n)), b = Math.max(a + 1, Math.floor(2 * Math.pow(spec.length / 4, (i + 1) / n)));
        let m = 0;
        for (let k = a; k < b && k < spec.length; k++) m = Math.max(m, spec[k]);
        v = m / 255;
      }
      this.vals[i] += (v - this.vals[i]) * Math.min(1, dt * (v > this.vals[i] ? 18 : 6));
      const hgt = 2 + this.vals[i] * 64;
      this.barEls[i].setAttribute('y', (692 - hgt).toFixed(1));
      this.barEls[i].setAttribute('height', hgt.toFixed(1));
    }
  }

  destroy() { this.svg.remove(); }
}

export const THEMES = {
  turntable: { name: '턴테이블', desc: '나무 받침, 돌아가는 음반, 진행에 따라 움직이는 톤암', make: (r, cb) => new Turntable(r, cb) },
  cassette: { name: '카세트 데크', desc: '감기는 테이프, 형광 표시창의 레벨미터', make: (r, cb) => new Cassette(r, cb) },
  modern: { name: '모던', desc: '흰 바탕(또는 어두운 바탕)에 글자 표지 하나', make: (r, cb) => new Modern(r, cb) },
  scene: { name: '풍경', desc: '배경 소리에 맞춰 바뀌는 비·파도·장작불·밤 풍경', make: (r, cb) => new SceneStage(r, cb) },
};

/** 설정 창의 작은 미리보기 그림 */
export function themePreview(kind) {
  if (kind === 'turntable') {
    return `<svg class="pv" viewBox="0 0 220 92" preserveAspectRatio="xMidYMid slice"><rect width="220" height="92" fill="#16120e"/><rect x="40" y="8" width="140" height="76" rx="3" fill="#5a3822"/><circle cx="88" cy="46" r="32" fill="#9c9c99"/><circle cx="88" cy="46" r="29" fill="#0b0b0b"/><circle cx="88" cy="46" r="10" fill="#c79a2e"/><path d="M160 16 L132 62" stroke="#ccc" stroke-width="3"/><circle cx="160" cy="16" r="6" fill="#bbb"/></svg>`;
  }
  if (kind === 'cassette') {
    return `<svg class="pv" viewBox="0 0 220 92" preserveAspectRatio="xMidYMid slice"><rect width="220" height="92" fill="#141518"/><rect x="50" y="8" width="120" height="56" rx="4" fill="#353331"/><rect x="58" y="14" width="104" height="30" fill="#efede6"/><rect x="80" y="26" width="60" height="14" rx="3" fill="#0c0c0c"/><circle cx="92" cy="33" r="5" fill="#ecebe7"/><circle cx="128" cy="33" r="5" fill="#ecebe7"/><rect x="50" y="70" width="120" height="16" fill="#040606"/><g fill="#4fe0cf">${Array.from({ length: 12 }, (_, i) => `<rect x="${110 + i * 4.5}" y="74" width="3" height="8" opacity="${i < 8 ? 1 : 0.2}"/>`).join('')}</g><text x="56" y="82" font-family="SP Mono" font-size="9" fill="#4fe0cf">1:24</text></svg>`;
  }
  if (kind === 'scene') {
    return `<svg class="pv" viewBox="0 0 220 92" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="pvs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#18203a"/><stop offset=".55" stop-color="#4a3b63"/><stop offset="1" stop-color="#e3906f"/></linearGradient></defs><rect width="220" height="50" fill="url(#pvs)"/><circle cx="150" cy="50" r="9" fill="#ffd9a8"/><rect y="50" width="220" height="42" fill="#22304d"/><path d="M0 62 Q30 58 60 62 T120 62 T180 62 T240 62" stroke="#8ea3c8" fill="none" opacity=".5"/><path d="M0 80 Q40 72 80 80 T160 80 T240 80 V92 H0Z" fill="#2b2530"/><path d="M0 80 Q40 72 80 80 T160 80 T240 80" stroke="#e8eef8" fill="none"/></svg>`;
  }
  return `<svg class="pv" viewBox="0 0 220 92" preserveAspectRatio="xMidYMid slice"><rect width="220" height="92" fill="#fafafa"/><rect x="78" y="10" width="64" height="64" fill="#2f5bea"/><text x="84" y="48" font-family="SP Latin" font-weight="700" font-size="17" fill="#fff">Chopin</text><rect x="84" y="54" width="52" height="1" fill="#fff"/><g fill="#2f5bea">${Array.from({ length: 16 }, (_, i) => `<rect x="${78 + i * 4}" y="${86 - (3 + ((i * 7) % 6))}" width="2.6" height="${3 + ((i * 7) % 6)}"/>`).join('')}</g></svg>`;
}
