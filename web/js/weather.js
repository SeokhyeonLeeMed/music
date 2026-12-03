// 서울의 지금 날씨와 해의 높이 — 풍경 "실시간 서울"이 쓴다.
// 날씨는 Open-Meteo(키 없음, 서울 시청 좌표만 보냄)에서 15분마다 받고 localStorage에 둔다.
// 못 받으면(오프라인) 마지막 값, 그것도 없으면 맑음으로 치고 해 높이는 직접 계산한다.
export const SEOUL = { lat: 37.5665, lon: 126.978 };
const API = 'https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.978'
  + '&current=temperature_2m,weather_code,cloud_cover,precipitation,wind_speed_10m,is_day'
  + '&daily=sunrise,sunset&timezone=Asia%2FSeoul&past_days=1&forecast_days=2';
const KEY = 'sp-weather';
const FRESH = 15 * 60e3;

let cur = null;
try { cur = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { cur = null; }
let inflight = null, lastTry = 0;

/** 서울 현지 시각 문자열('2026-12-03T07:33')을 시각(ms)으로 */
const kst = (s) => Date.parse(`${s}:00+09:00`);

function refresh() {
  const now = Date.now();
  if (inflight || now - lastTry < 60e3 || (cur && now - cur.fetched < FRESH)) return;
  lastTry = now;
  inflight = fetch(API, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
    .then((j) => {
      const c = j.current || {};
      cur = {
        fetched: Date.now(),
        temp: c.temperature_2m, code: c.weather_code ?? 0, cloud: c.cloud_cover ?? 0,
        precip: c.precipitation ?? 0, wind: c.wind_speed_10m ?? 0,
        sunrise: (j.daily?.sunrise || []).map(kst), sunset: (j.daily?.sunset || []).map(kst),
      };
      try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* 저장 못 해도 됨 */ }
    })
    .catch(() => {})
    .finally(() => { inflight = null; });
}

/** 지금 날씨(없으면 null). 부를 때마다 필요하면 새로 받는다 */
export function weather() { refresh(); return cur; }

const RAD = Math.PI / 180;
/** 적경·적위(라디안)와 시간각으로 고도·방위(도). 방위는 북 0 → 동 90 → 남 180 → 서 270 */
function horizontal(ha, dec, lat) {
  const p = lat * RAD;
  const alt = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(ha)) / RAD;
  const az = (Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(p) - Math.tan(dec) * Math.cos(p)) / RAD + 180 + 360) % 360;
  return { alt, az };
}

/** 해의 고도·방위(도). 간단한 천문 계산(오차 1도 안쪽) */
export function sunPos(date = new Date(), lat = SEOUL.lat, lon = SEOUL.lon) {
  const d = date.getTime() / 86400000 - 10957.5; // 2000-01-01 12:00 UTC부터 날 수
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  return horizontal((gmst * 15 + lon) * RAD - ra, dec, lat);
}
export const sunAltitude = (date = new Date(), lat = SEOUL.lat, lon = SEOUL.lon) => sunPos(date, lat, lon).alt;

/** 달의 고도·방위(도). 낮은 정밀도(오차 1~2도) */
export function moonPos(date = new Date(), lat = SEOUL.lat, lon = SEOUL.lon) {
  const d = date.getTime() / 86400000 - 10957.5, e = 23.4397 * RAD;
  const L = (218.316 + 13.176396 * d) * RAD, M = (134.963 + 13.064993 * d) * RAD, F = (93.272 + 13.22935 * d) * RAD;
  const l = L + 6.289 * RAD * Math.sin(M), b = 5.128 * RAD * Math.sin(F);
  const ra = Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));
  const dec = Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
  const theta = (280.16 + 360.9856235 * d + lon) * RAD;
  return horizontal(theta - ra, dec, lat);
}

const kstMidnight = (t) => Math.floor((t + 9 * 3600e3) / 86400e3) * 86400e3 - 9 * 3600e3;
const scanned = new Map();
/** 서울 하루(자정부터) 동안 해 고도를 1분 간격으로 훑어 해 뜨고 지는 시각을 찾는다 */
function scan(day0) {
  if (scanned.has(day0)) return scanned.get(day0);
  let rise = 0, set = 0, prev = sunAltitude(new Date(day0));
  for (let m = 1; m <= 1440; m++) {
    const at = day0 + m * 60e3, a = sunAltitude(new Date(at));
    if (prev < -0.833 && a >= -0.833 && !rise) rise = at;
    if (prev >= -0.833 && a < -0.833 && !set) set = at;
    prev = a;
  }
  const r = { rise, set };
  scanned.set(day0, r);
  return r;
}

/** 해 뜨고 지는 시각(ms): day = 지금 낮인지, from→to = 지금 지나는 낮(또는 밤)의 처음과 끝, rise/set = 오늘(서울) 것 */
export function sunTimes(date = new Date()) {
  const t = date.getTime();
  let rises, sets;
  if (cur?.sunrise?.length > 1 && cur.sunrise[0] < t && cur.sunrise[cur.sunrise.length - 1] > t) {
    rises = cur.sunrise; sets = cur.sunset;
  } else {
    const d0 = kstMidnight(t);
    const days = [-1, 0, 1].map((k) => scan(d0 + k * 86400e3));
    rises = days.map((x) => x.rise); sets = days.map((x) => x.set);
  }
  const before = (arr) => arr.filter((x) => x <= t).pop() || 0;
  const after = (arr) => arr.find((x) => x > t) || 0;
  const prevRise = before(rises), prevSet = before(sets);
  const day = prevRise > prevSet;
  const today = kstMidnight(t), inToday = (x) => x >= today && x < today + 86400e3;
  return {
    day, from: day ? prevRise : prevSet, to: day ? after(sets) : after(rises),
    rise: rises.find(inToday) || 0, set: sets.find(inToday) || 0,
  };
}

/** 달의 위상(0 = 그믐/삭, 0.5 = 보름) */
export function moonPhase(date = new Date()) {
  const days = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400e3;
  return ((days / 29.530588853) % 1 + 1) % 1;
}

/** WMO 날씨 번호 → 이름과 그림에 쓸 값 */
export function describe(code = 0) {
  const c = Number(code);
  const T = {
    0: ['맑음', 'clear', 0], 1: ['대체로 맑음', 'clear', 0], 2: ['구름 조금', 'cloud', 0], 3: ['흐림', 'cloud', 0],
    45: ['안개', 'fog', 0], 48: ['안개', 'fog', 0],
    51: ['이슬비', 'rain', 0.22], 53: ['이슬비', 'rain', 0.3], 55: ['이슬비', 'rain', 0.4], 56: ['어는 이슬비', 'rain', 0.3], 57: ['어는 이슬비', 'rain', 0.4],
    61: ['약한 비', 'rain', 0.4], 63: ['비', 'rain', 0.65], 65: ['강한 비', 'rain', 0.95], 66: ['어는 비', 'rain', 0.5], 67: ['어는 비', 'rain', 0.8],
    71: ['약한 눈', 'snow', 0.35], 73: ['눈', 'snow', 0.6], 75: ['많은 눈', 'snow', 0.95], 77: ['싸락눈', 'snow', 0.3],
    80: ['약한 소나기', 'rain', 0.45], 81: ['소나기', 'rain', 0.7], 82: ['강한 소나기', 'rain', 1],
    85: ['약한 눈 소나기', 'snow', 0.5], 86: ['강한 눈 소나기', 'snow', 0.9],
    95: ['뇌우', 'storm', 0.75], 96: ['우박 동반 뇌우', 'storm', 0.85], 99: ['우박 동반 뇌우', 'storm', 0.9],
  };
  const [name, kind, amount] = T[c] || ['', 'clear', 0];
  return { name, kind, amount };
}
