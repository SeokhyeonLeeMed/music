// 턴테이블과 카세트 데크의 치수. 3D(world-decks.js)와 2D(flat-decks.js)가 함께 쓴다: 단추, 램프, 글자, 조절 막대의 자리가 두 그림에서 같도록
// 자리는 여기서만 고친다. 길이 단위는 10cm. 턴테이블은 x 오른쪽, z 앞쪽(2D에서는 아래). 카세트는 x 오른쪽, y 위쪽.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const TT = {
  x: 0.05, w: 4.7, d: 3.7,                       // 본체(가운데 x)
  pw: 4.5, pd: 3.5,                              // 윗판
  spin: [-0.52, 0], platter: 1.56, rec: 1.49, label: 0.5,
  piv: [1.6, -1.18], arm: 2.56, rOut: 1.43, rIn: 0.64, rRest: 2.06, clip: 1.25,
  btn: [-1.86, 1.42, 0.23], led: [-1.45, 1.44], text: [-1.5, 1.61], // LED는 플래터(반지름 1.56) 밖이어야 보인다
  rpm: [1.5, 1.6],
  fader: { x: 2.0, z0: -0.12, z1: 1.2, lock: [2.0, 1.4] },
};
const [sx, sz] = TT.spin, [px, pz] = TT.piv, D0 = Math.hypot(sx - px, sz - pz), A0 = Math.atan2(sz - pz, sx - px), AL = TT.arm;
/** 바늘이 가운데에서 r만큼 떨어질 때 톤암의 각도, 그리고 그 거꾸로 */
export const angOf = (r) => A0 - Math.acos(clamp((D0 * D0 + AL * AL - r * r) / (2 * D0 * AL), -1, 1));
export const radOf = (a) => Math.sqrt(D0 * D0 + AL * AL - 2 * D0 * AL * Math.cos(A0 - a));

// 피치 조절: 가운데가 제 속도, 앞(아래)으로 당기면 빨라진다. ±8%
export const PITCH = 0.08;
const F = TT.fader, FM = (F.z0 + F.z1) / 2, FH = (F.z1 - F.z0) / 2 - 0.09;
export const faderZ = (rate) => FM + clamp((rate - 1) / PITCH, -1, 1) * FH;
/** 손잡이 자리 → 속도. 가운데 근처에서는 제 속도에 걸린다 */
export const faderRate = (z) => { const v = clamp((z - FM) / FH, -1, 1) * PITCH; return Math.abs(v) < 0.004 ? 1 : 1 + Math.round(v * 1000) / 1000; };
/** 조절 막대를 누를 수 있는 넓이 */
export const onFader = (x, z, pad = 0) => Math.abs(x - F.x) < 0.2 + pad && z > F.z0 - 0.1 && z < F.z1 + 0.1;

export const CS = {
  w: 6.2, h: 5.5, y: 0.22, foot: 2.4,
  win: [-2.35, 2.2, 4.7, 3.12], dsp: [-2.35, 1.3, 4.7, 0.66], // [왼쪽, 아래, 너비, 높이]
  tape: [0, 3.76, 4.0, 2.56], hub: [0.85, 0.16],               // 카세트 가운데와 크기, 감개 자리(카세트 가운데에서)
  keys: [['prev', -1.3, 1.05], ['play', 0, 1.3], ['next', 1.3, 1.05]], keyY: 0.78, keyH: 0.44,
  seg: 30, segX: -1.9, segW: 0.102, segY: [1.75, 1.51],
};
