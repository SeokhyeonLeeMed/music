// 무대 목록과 만들기. 풍경·턴테이블·카세트는 3D(world-*.js)와 2D(flat-*.js) 두 벌, 앨범 표지는 글자와 그림(여기).
import { clamp } from './util.js';
import { WorldStage, canRender } from './world.js';
import { Seoul, seoulFace } from './world-seoul.js';
import { Lake, Cove } from './world-nature.js';
import { Turntable, Cassette } from './world-decks.js';
import { makeFlat } from './flat-stages.js';
import { artUrl, typeCover } from './cover.js';

/** [id, 이름]. id는 설정의 theme(턴테이블·카세트·표지)이거나 풍경 이름(scene.view) */
export const STAGES = [
  ['live', '지금 서울'], ['mix', '소리 풍경'], ['turntable', '턴테이블'], ['cassette', '카세트'], ['cover', '앨범 표지'],
  ['spring', '봄'], ['summer', '여름'], ['autumn', '가을'], ['winter', '겨울밤'], ['winterClear', '겨울 아침'],
];
export const STAGE_NAME = Object.fromEntries(STAGES);
const SCENES = new Set(['live', 'mix', 'spring', 'summer', 'autumn', 'winter', 'winterClear']);
export const isScene = (id) => SCENES.has(id);
/** 예전 값(ASMR·크리스마스 등)을 지금 목록으로 */
export const normView = (v) => (SCENES.has(v) ? v : v === 'asmr' ? 'mix' : v === 'christmas' ? 'winter' : 'live');
/** 지금 설정이 고른 무대 id */
export const stageId = (st) => (st.theme === 'scene' ? normView(st.scene.view) : st.theme);

/** 앨범 표지 무대: 표지를 크게, 뒤에는 같은 표지를 흐리게, 아래에 음 높이 막대 */
class CoverStage {
  constructor(root) {
    this.root = root; this.el = document.createElement('div'); this.el.className = 'cv';
    this.el.innerHTML = '<div class="cv-bg"></div><div class="cv-mid"><img class="cv-art" alt=""><canvas class="cv-spec"></canvas></div>';
    root.prepend(this.el); [this.bg, this.mid] = this.el.children; [this.img, this.c] = this.mid.children; this.v = new Float32Array(48); this.on = true;
  }
  setOptions(o) { this.on = o?.spectrum !== false; this.c.hidden = !this.on; }
  setTrack(t) { const u = artUrl(t) || typeCover(t || { title: 'Study Player' }, 900); if (this.img.getAttribute('src') !== u) { this.img.src = u; this.bg.style.backgroundImage = `url("${u}")`; } }
  sceneName() { return ''; }
  frame(dt, st) {
    if (!this.on) return;
    const c = this.c, w = Math.round(c.clientWidth * Math.min(2, devicePixelRatio)), hh = Math.round(c.clientHeight * Math.min(2, devicePixelRatio)); if (!w || !hh) return; if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
    const g = c.getContext('2d'), n = this.v.length, sp = st.spectrum; g.clearRect(0, 0, w, hh); g.fillStyle = 'rgba(255,255,255,.86)'; let any = false;
    for (let i = 0; i < n; i++) { let x = 0; if (sp?.length && st.playing) { const k = Math.pow(i / n, 1.7) * sp.length * 0.72; const y = sp[Math.floor(k)]; x = clamp(sp instanceof Uint8Array ? y / 255 : y, 0, 1); } this.v[i] = x > this.v[i] ? this.v[i] + (x - this.v[i]) * 0.5 : Math.max(x, this.v[i] - dt * 0.9); if (this.v[i] > 0.01) any = true; const bw = w / n, bh = Math.max(Math.round(devicePixelRatio), Math.pow(this.v[i], 1.4) * hh); g.fillRect(i * bw, hh - bh, Math.max(1, bw * 0.5), bh); }
    this.idle = !any;
  }
  destroy() { this.el.remove(); }
}

/** 무대마다 3D·2D 선택이 담긴 설정 이름. 턴테이블과 카세트는 풍경과 따로 기억한다 */
export const graphicsKey = (id) => (id === 'turntable' || id === 'cassette' ? 'deckGraphics' : 'graphics');
/** 무대 하나를 만든다. mode: '3d' | '2d'. 3D를 못 쓰는 기기에서는 2D로 */
export function makeStage(id, root, cb, face, mode) {
  if (id === 'cover') return new CoverStage(root);
  if (mode === '2d' || !canRender()) return makeFlat(id, root, cb, { face });
  const deck = id === 'turntable' || id === 'cassette';
  const w = id === 'live' ? new Seoul({ face }) : id === 'mix' ? new Cove() : id === 'turntable' ? new Turntable() : id === 'cassette' ? new Cassette() : new Lake(id);
  return new WorldStage(root, cb, w, { fps: deck ? 30 : 24, shift: deck ? 0.05 : 0 });
}
export { seoulFace };
