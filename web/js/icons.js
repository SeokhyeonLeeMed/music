// 선 아이콘(24×24, 끝이 각진 선). class="fill"은 면으로 칠한다.
const P = {
  play: '<path class="fill" d="M7.8 4.5v15l12.6-7.5z"/>',
  pause: '<path class="fill" d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/>',
  prev: '<path class="fill" d="M19 5v14L8.5 12zM5 5h2.4v14H5z"/>',
  next: '<path class="fill" d="M5 5v14l10.5-7zM16.6 5H19v14h-2.4z"/>',
  shuffle: '<path d="M3 7h3.5c2.6 0 3.9 1.6 5.5 5s2.9 5 5.5 5H20M3 17h3.5c1.3 0 2.3-.4 3.1-1.2M14.4 8.2c.8-.8 1.8-1.2 3.1-1.2H20M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5"/>',
  repeat: '<path d="M4 12V7h15M16.5 4.5 19 7l-2.5 2.5M20 12v5H5M7.5 19.5 5 17l2.5-2.5"/>',
  volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6M18.2 6.5a7.8 7.8 0 0 1 0 11"/>',
  'volume-low': '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>',
  heart: '<path d="M12 19.5s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.1a4.2 4.2 0 0 1 7.5 2.4c0 5.4-7.5 10-7.5 10z"/>',
  'heart-fill': '<path class="fill" d="M12 19.5s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.1a4.2 4.2 0 0 1 7.5 2.4c0 5.4-7.5 10-7.5 10z"/>',
  queue: '<path d="M4 6h12M4 11h12M4 16h7"/><path class="fill" d="M14.5 13.5v7l5.5-3.5z"/>',
  timer: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4.5l2.8 1.7M9.5 2.8h5M18.8 5.7l1.6-1.6"/>',
  eq: '<path d="M6 4v16M12 4v16M18 4v16"/><path class="fill" d="M3.8 13h4.4v3.2H3.8zM9.8 7h4.4v3.2H9.8zM15.8 11h4.4v3.2h-4.4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  more: '<path class="fill" d="M4.5 10.5h3v3h-3zM10.5 10.5h3v3h-3zM16.5 10.5h3v3h-3z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6.6"/><path d="M12 2.6v2.8M12 18.6v2.8M2.6 12h2.8M18.6 12h2.8M5.4 5.4l2 2M16.6 16.6l2 2M5.4 18.6l2-2M16.6 7.4l2-2"/>',
  import: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4 15v5h16v-5"/>',
  export: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4 15v5h16v-5"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  chart: '<path d="M4 20h16M7 20v-5M12 20V8M17 20v-8"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  expand: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  collapse: '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>',
  palette: '<circle cx="12" cy="12" r="8"/><path class="fill" d="M12 4a8 8 0 0 1 0 16z"/>',
  disc: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/>',
  album: '<path d="M4 4h16v16H4z"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r="1"/>',
  recent: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4v4h4"/><path d="M12 8.5V12l2.8 1.8"/>',
  playlist: '<path d="M4 6h11M4 11h11M4 16h6"/><path d="M18 18.5V9l3-1"/><circle cx="16" cy="18.5" r="2"/>',
  trash: '<path d="M5 7h14M9.5 7V4.5h5V7M7 7l1 13h8l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>',
  folder: '<path d="M3.5 6h6l2 2.2h9V18.5h-17z"/>',
  check: '<path d="M5 12.5 9.5 17 19 7.5"/>',
  chevron: '<path d="M9.5 6.5 15 12l-5.5 5.5"/>',
  playnext: '<path d="M4 7h9M4 12h9M4 17h5"/><path class="fill" d="M15 13.5v7l5.5-3.5z"/>',
  addqueue: '<path d="M4 7h10M4 12h10M4 17h6"/><path d="M17.5 13.5v7M14 17h7"/>',
  info: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5.5M12 7.5v1.2"/>',
  copy: '<path d="M8.5 8.5h11v11h-11zM4.5 15.5v-11h11"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4h-4"/>',
  sort: '<path d="M7 4v16M4 17l3 3 3-3M13.5 6h6.5M13.5 11h4.5M13.5 16h2.5"/>',
  ambient: '<path d="M3 9c2-2.5 4-2.5 6 0s4 2.5 6 0 4-2.5 6 0M3 15c2-2.5 4-2.5 6 0s4 2.5 6 0 4-2.5 6 0"/>',
  noise: '<path d="M3 12h2l1.5-5 2 10 2-13 2 15 2-11 2 8 1.5-4H21"/>',
  rain: '<path d="M7 4l-1.5 4M12 4l-1.5 4M17 4l-1.5 4M9 11l-1.5 4M14 11l-1.5 4M7 17l-1.5 4M12 17l-1.5 4M17 13l-1.5 4"/>',
  storm: '<path d="M6 14a4 4 0 0 1 .5-8A5 5 0 0 1 16 6a3.5 3.5 0 0 1 2 6.8"/><path d="M12.5 11 9.5 16h4l-3 5"/>',
  wave: '<path d="M2.5 15.5c3 0 3.5-6 7.5-6 3 0 3.5 3.5 1.5 4.5 2.5 1.5 5 1.5 7-.5M2.5 20c2.5 0 3-1.5 5-1.5s2.5 1.5 4.5 1.5 2.5-1.5 4.5-1.5 2.5 1.5 5 1.5"/>',
  fire: '<path d="M12 21c-4 0-6.5-2.6-6.5-6 0-4 3.5-5.5 4-10 3 2 3.5 4.5 3 6.5 1.5-.8 2-2.5 2-3.5 2.3 2 4 4.5 4 7 0 3.4-2.5 6-6.5 6z"/>',
  wind: '<path d="M3 8.5h11a2.5 2.5 0 1 0-2.5-2.5M3 12.5h16a2.5 2.5 0 1 1-2.5 2.5M3 16.5h8"/>',
  stream: '<path d="M3 7c3 0 3 2 6 2s3-2 6-2 3 2 6 2M3 12c3 0 3 2 6 2s3-2 6-2 3 2 6 2M3 17c3 0 3 2 6 2s3-2 6-2 3 2 6 2"/>',
  landscape: '<path d="M3 19.5h18M3.5 19.5 9 11.5l4 5.5 2.5-3 5 5.5"/><circle cx="16.5" cy="7" r="2.2"/>',
  moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>',
  category: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
};

export function icon(name, cls = '') {
  return `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;
}

export function iconEl(name) {
  const t = document.createElement('template');
  t.innerHTML = icon(name);
  return t.content.firstChild;
}

/** data-icon="이름"이 달린 요소 앞에 아이콘을 넣는다 */
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    const old = el.querySelector(':scope > svg.i');
    if (old) old.remove();
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
  }
}

export function setIcon(el, name) {
  el.dataset.icon = name;
  const old = el.querySelector(':scope > svg.i');
  if (old) old.outerHTML = icon(name);
  else el.insertAdjacentHTML('afterbegin', icon(name));
}
