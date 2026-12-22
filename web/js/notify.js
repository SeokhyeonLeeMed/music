// 집중 시간이 끝났을 때 "쉴까요?"를 묻는다: 화면 위 물음 + 기기 알림(허락했을 때, 앱이 뒤에 있을 때).
// 기기 알림은 이 화면의 코드가 돌고 있어야 나간다. iPhone·iPad는 음악이나 배경 소리가 나는 동안에만 뒤에서도 돈다
// (소리 없이 앱을 벗어나 있으면 돌아왔을 때 묻는다. 그동안의 시간은 모두 세어져 있다).
import { $, h, fmtTime } from './util.js';
import { store } from './store.js';
import { timers } from './timer.js';
import { hmText } from './study.js';

export const canNotify = () => 'Notification' in window;
export const notifyState = () => (canNotify() ? Notification.permission : 'none');
/** 허락 묻기: 사용자가 단추를 누른 순간에만 부른다 */
export async function askPermission() { if (notifyState() !== 'default') return notifyState(); try { return await Notification.requestPermission(); } catch { return notifyState(); } }

const cfg = () => store.s.settings.pomodoro;
let shown = null;
async function send() {
  if (!cfg().notify || notifyState() !== 'granted' || (!document.hidden && document.hasFocus())) return;
  const title = `${cfg().focus}분 집중했습니다. 쉴까요?`, o = { body: '쉬기를 누를 때까지 시간을 계속 셉니다.', tag: 'sp-rest', renotify: true, icon: 'icons/icon-192.png', lang: 'ko' };
  try {
    const reg = await navigator.serviceWorker?.getRegistration?.();
    if (reg?.active) { await reg.showNotification(title, { ...o, actions: [{ action: 'rest', title: '쉬기' }, { action: 'keep', title: '계속' }] }); return; }
    shown = new Notification(title, o); shown.onclick = () => { window.focus(); shown?.close(); };
  } catch { /* 알림을 못 띄우면 화면 물음만 */ }
}
async function clear() { shown?.close(); shown = null; try { const reg = await navigator.serviceWorker?.getRegistration?.(); for (const n of (await reg?.getNotifications?.({ tag: 'sp-rest' })) || []) n.close(); } catch { /* 없음 */ } }

/** 화면 위 물음 */
export function renderAsk() {
  const el = $('#ask');
  if (!timers.asking || !store.s.pomodoro.running) { if (!el.hidden) { el.hidden = true; el.replaceChildren(); clear(); } return; }
  const over = timers.over(), next = timers.nextRest(), min = cfg()[next];
  if (el.hidden) {
    el.replaceChildren(h('div.ask-t', h('b', '쉴까요?'), h('span', { id: 'ask-over' })),
      h('div.ask-b', h('button.btn.primary', { id: 'ask-rest', onclick: () => timers.rest() }, `${min}분 쉬기`), h('button.btn', { id: 'ask-keep', onclick: () => timers.keep() }, '계속 집중'),
        h('button.text-btn', { id: 'ask-trim', hidden: true, onclick: () => timers.rest(true) })));
    el.hidden = false;
  }
  $('#ask-over').textContent = `집중 시간이 끝나고 ${fmtTime(over / 1000)} 지났습니다`;
  const tr = $('#ask-trim'); tr.hidden = over < 5 * 60000; tr.textContent = `쉬고, 지난 ${hmText(over)}은 빼기`;
}
export function bindNotify() {
  timers.on('ask', () => { renderAsk(); send(); });
  timers.on('change', renderAsk); timers.on('tick', renderAsk);
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type !== 'rest-ask') return; if (e.data.act === 'rest') timers.rest(); else if (e.data.act === 'keep') timers.keep(); });
  renderAsk();
}
