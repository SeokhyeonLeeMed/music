// 공용 화면 부품: 알림(토스트), 오른쪽 클릭 메뉴, 팝오버, 대화상자
import { $, h } from './util.js';
import { icon, hydrateIcons } from './icons.js';

/** 모듈끼리 서로 부르는 함수 모음(순환 import를 피하려고) */
export const app = {};

// ── 토스트 ──
let toastTimer;
export function toast(msg, action) {
  const el = $('#toast');
  el.replaceChildren(h('span', msg));
  if (action) {
    el.append(h('button', { onclick: () => { el.hidden = true; action.run(); } }, action.label));
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, action ? 6500 : 3200);
}

// ── 메뉴 ──
const menuEl = () => $('#menu');
let menuItems = [];
let menuHl = -1;
/** items: [{label, icon, run, danger, disabled, keep}] 또는 'sep'. at: {x,y} 또는 기준 요소 */
export function openMenu(items, at) {
  const m = menuEl();
  m.replaceChildren();
  menuItems = [];
  menuHl = -1;
  for (const it of items) {
    if (it === 'sep') { m.append(h('hr')); continue; }
    if (!it) continue;
    const b = h('button', { class: it.danger ? 'danger' : null, disabled: it.disabled || null, html: (it.icon ? icon(it.icon) : '<span style="width:16px"></span>') });
    b.append(h('span', it.label));
    if (it.sub) b.insertAdjacentHTML('beforeend', icon('chevron', 'sub-arrow'));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (it.disabled) return;
      if (!it.keep) closeMenu();
      it.run?.();
    });
    menuItems.push(b);
    m.append(b);
  }
  m.hidden = false;
  const r = m.getBoundingClientRect();
  let x, y;
  if (at instanceof Element) {
    const br = at.getBoundingClientRect();
    x = br.right - r.width;
    y = br.bottom + 4;
    if (y + r.height > innerHeight - 8) y = br.top - r.height - 4;
  } else { x = at.x; y = at.y; }
  x = Math.max(8, Math.min(x, innerWidth - r.width - 8));
  y = Math.max(8, Math.min(y, innerHeight - r.height - 8));
  m.style.left = `${x}px`;
  m.style.top = `${y}px`;
}
export function closeMenu() { menuEl().hidden = true; }
export function menuOpen() { return !menuEl().hidden; }
export function menuKey(e) {
  if (!menuOpen()) return false;
  const live = menuItems.filter((b) => !b.disabled);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    menuHl = (menuHl + (e.key === 'ArrowDown' ? 1 : -1) + live.length) % live.length;
    live.forEach((b, i) => b.classList.toggle('hl', i === menuHl));
    return true;
  }
  if (e.key === 'Enter' && menuHl >= 0) { e.preventDefault(); live[menuHl].click(); return true; }
  if (e.key === 'Escape') { closeMenu(); return true; }
  return false;
}

// ── 팝오버 ──
let openPop = null;
export function togglePopover(pop, anchor, render) {
  if (openPop === pop && !pop.hidden) { closePopover(); return; }
  closePopover();
  render(pop);
  hydrateIcons(pop);
  pop.hidden = false;
  openPop = pop;
  anchor.classList.add('on-pop');
  pop._anchor = anchor;
  placePop(pop, anchor);
}
export function placePop(pop, anchor) {
  const br = anchor.getBoundingClientRect(), r = pop.getBoundingClientRect();
  const x = Math.max(8, Math.min(br.left + br.width / 2 - r.width / 2, innerWidth - r.width - 8));
  pop.style.left = `${x}px`;
  // 위에 자리가 없으면(무대 위쪽 단추) 아래로
  const above = br.top - r.height - 10;
  pop.style.top = `${above >= 8 ? above : Math.min(br.bottom + 8, innerHeight - r.height - 8)}px`;
}
export function closePopover() {
  if (!openPop) return;
  openPop.hidden = true;
  openPop._anchor?.classList.remove('on-pop');
  openPop = null;
}
export function popoverOpen() { return openPop; }

document.addEventListener('pointerdown', (e) => {
  if (menuOpen() && !menuEl().contains(e.target)) closeMenu();
  if (openPop && !openPop.contains(e.target) && !openPop._anchor?.contains(e.target)) closePopover();
}, true);

// ── 대화상자 ──
export function openDialog({ title, body, foot, wide, onClose }) {
  const d = $('#dialog');
  const close = h('button', { class: 'icon-btn', title: '닫기', 'data-icon': 'close', onclick: () => d.close() });
  const box = h('div.dlg', h('div.dlg-head', h('h2', title), close), body, foot ? h('div.dlg-foot', foot) : null);
  d.replaceChildren(box);
  d.style.width = wide ? 'min(860px, 94vw)' : '';
  hydrateIcons(d);
  d.onclose = () => { onClose?.(); d.replaceChildren(); };
  d.showModal();
  return d;
}
export function closeDialog() { $('#dialog').close(); }

export function confirmBox(title, msg, okLabel = '확인', danger = false) {
  return new Promise((res) => {
    let ok = false;
    const okBtn = h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => { ok = true; closeDialog(); } }, okLabel);
    openDialog({ title, body: h('div.dlg-body', h('p', { style: { margin: 0 } }, msg)),
      foot: [h('button.btn', { onclick: closeDialog }, '취소'), okBtn], onClose: () => res(ok) });
    okBtn.focus();
  });
}

export function promptBox(title, value = '', okLabel = '확인') {
  return new Promise((res) => {
    let out = null;
    const inp = h('input', { type: 'text', value, style: { width: '100%' } });
    const done = () => { out = inp.value.trim(); closeDialog(); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } });
    openDialog({ title, body: h('div.dlg-body', inp), foot: [h('button.btn', { onclick: closeDialog }, '취소'), h('button.btn.primary', { onclick: done }, okLabel)],
      onClose: () => res(out || null) });
    inp.select();
  });
}

export function seg(options, value, onPick) {
  const wrap = h('div.seg');
  for (const [v, label] of options) {
    const b = h('button', { class: String(v) === String(value) ? 'on' : null, type: 'button' }, label);
    b.addEventListener('click', () => {
      for (const x of wrap.children) x.classList.remove('on');
      b.classList.add('on');
      onPick(v);
    });
    wrap.append(b);
  }
  return wrap;
}

export function switchBtn(on, onChange) {
  const b = h('button', { class: `switch${on ? ' on' : ''}`, type: 'button', role: 'switch', 'aria-checked': String(!!on) });
  b.addEventListener('click', () => {
    const v = !b.classList.contains('on');
    b.classList.toggle('on', v);
    b.setAttribute('aria-checked', String(v));
    onChange(v);
  });
  return b;
}
