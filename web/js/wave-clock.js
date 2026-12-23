// 파도 시계: 녹음에서 파도가 부서지는 시각(sounds.json의 waves.events)에 맞춰, 지금 화면에 있어야 할 물결들을 알려 준다.
// 물결 줄·거품·해안선(3D와 2D)이 모두 이 값 하나로 움직이므로 서로도, 소리와도 어긋나지 않는다.
const LEAD = 9, TAIL = 5, LOOP = 60;
/** 소리가 없을 때 쓰는 잔잔한 파도(60초 반복) */
const CALM = [0, 6.4, 12.1, 18.9, 24.6, 31.2, 37.4, 43.1, 49.9, 55.2].map((t, i) => ({ t, k: 0.35 + 0.25 * ((i * 0.618) % 1) }));
export class WaveClock {
  constructor() { this.t = null; this.id = ''; }
  /** → [{x, k}] 늦게 닿을 것부터. x: 물가에 부서진 뒤 지난 초(음수면 다가오는 중), k: 세기 0~1 */
  step(dt, tl) {
    const real = !!tl?.events?.length, D = real ? tl.duration : LOOP, ev = real ? tl.events : CALM;
    if (this.t == null || this.real !== real) { this.t = real ? tl.pos : 0; this.real = real; } else {
      this.t += dt; // 재생 위치는 띄엄띄엄 갱신되는 기기가 있어 화면 시계로 가고, 어긋난 만큼만 천천히 맞춘다
      if (real) { let e = (tl.pos - this.t) % D; if (e > D / 2) e -= D; if (e < -D / 2) e += D; this.t += Math.abs(e) > 0.5 ? e : e * Math.min(1, dt * 3); }
    }
    this.t = ((this.t % D) + D) % D; const out = [];
    for (const e of ev) { let x = (this.t - e.t) % D; if (x > D / 2) x -= D; if (x < -D / 2) x += D; if (x > -LEAD && x < TAIL) out.push({ x, k: e.k }); }
    return out.sort((a, b) => a.x - b.x);
  }
}
