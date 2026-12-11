"""직접 재생(iPhone·iPad) 배경 소리 판정: 앱이 만든 A·B WAV(amb_audit.cjs·amb_direct.cjs가 받아 둠)로
실제 기기에서 들릴 소리를 흉내 낸다.
    python tools/test/amb_direct_check.py <폴더> <소리 이름 | all>
- B가 소리를 내는 길이(1분에 몇 초): 그 밖에서는 무음이어야 한다(두 소리가 늘 함께 나지 않게)
- A 되감김 틈 g(0~0.3초)와 B 어긋남 Δ(−1~+1초)에서 되감기 앞뒤 8초의 0.1초 창 세기 — 원래 소리 굴곡(A 혼자 내는 곳)과 비교
- B가 멈췄을 때(참고: 이때는 되감기마다 빈다 — 앱이 멈춘 B를 다시 트는 것으로 막는다)
- 메아리: 넘겨주는 동안 A·B가 같은 소리를 0~1.5초 차이로 내는지(차분한 신호의 정규화 상호상관 최대값)
2026-12-11: 예전 판은 Δ를 ±0.08초까지만 봐서, B가 0.3초 넘게 어긋나면 소리가 크게 빠지고 0.6초를 넘으면
1분마다 아예 사라지던 것(12-10 방식, 사용자 지적)을 놓쳤다. 그래서 어긋남을 1초까지, 틈을 0.3초까지 본다.
"""
import glob
import os
import sys
import wave

import numpy as np

EDGE = 2.8      # ambient.js XF_QUIET + XF_FADE
DELTAS = (0.0, 0.1, -0.1, 0.3, -0.3, 0.6, -0.6, 1.0, -1.0)
GAPS = (0.0, 0.06, 0.15, 0.3)
LIMIT_DB = 3.0  # 원래 굴곡보다 이만큼 넘게 꺼지거나 커지면 실패
ECHO_MAX = 0.1  # 메아리 판정 문턱(같은 소리면 0.5 이상)


def read(p):
    w = wave.open(p)
    x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).reshape(-1, 2).astype(np.float64) / 32768
    return x, w.getframerate()


def windows(x, sr, w=0.1):
    k = int(w * sr)
    m = len(x) // k
    r = np.sqrt((x[: m * k] ** 2).reshape(m, k, 2).mean((1, 2)))
    return 20 * np.log10(r + 1e-12)


def check(folder, name):
    A, sr = read(f'{folder}/{name}-A.wav')
    B, _ = read(f'{folder}/{name}-B.wav')
    n = len(A)
    half = n // 2
    loud_b = np.abs(B).max(1) > 0
    b_secs = loud_b.sum() / sr

    def render(g, delta, bdead=False, span=8.0):
        """A 되감기 앞뒤 span초를 들리는 대로: A는 t=0에서 g초 멈췄다 이어짐, B는 A − half + Δ 자리(멈추지 않음)"""
        m = int(span * sr)
        wall = np.arange(-m, m)
        k = wall - int(g * sr)
        ta = np.where(wall < 0, (n + wall) % n, np.where(k < 0, -1, k % n))
        a = np.where((ta >= 0)[:, None], A[np.maximum(ta, 0)], 0)
        b = np.zeros_like(a) if bdead else B[(n + wall - half + int(delta * sr)) % n]
        return a, b

    # 원래 굴곡: A 혼자 다 내는 곳(되감기에서 EDGE + 1초 넘게 떨어진 곳)
    ref = windows(A[int((EDGE + 1) * sr): n - int((EDGE + 1) * sr)], sr)
    med = np.median(ref)
    lo, hi = ref.min() - med, ref.max() - med
    worst_lo, worst_hi, bad = 0.0, 0.0, []
    for g in GAPS:
        for dl in DELTAS:
            a, b = render(g, dl)
            db = windows(a + b, sr) - med
            worst_lo, worst_hi = min(worst_lo, db.min() - lo), max(worst_hi, db.max() - hi)
            if db.min() < lo - LIMIT_DB or db.max() > hi + LIMIT_DB:
                bad.append(f'틈{g:.2f} Δ{dl:+.1f}: {db.min():+.1f}/{db.max():+.1f}')
    a, b = render(0.06, 0.0, bdead=True)
    dead = (windows(a + b, sr) - med).min()

    # 메아리: 넘겨주는 동안(B가 소리 내는 곳) A·B 상호상관, 0~1.5초 차이
    a, b = render(0.06, 0.0)
    sel = np.abs(b).max(1) > 0
    am, bm = np.diff(a[sel].sum(1)), np.diff(b[sel].sum(1))
    L = len(am)
    N = 1 << int(np.ceil(np.log2(2 * L)))
    cc = np.fft.irfft(np.fft.rfft(am, N) * np.conj(np.fft.rfft(bm, N)), N)
    lag = int(1.5 * sr)
    near = np.concatenate([cc[:lag], cc[-lag:]])
    echo = float(np.abs(near).max() / (np.sqrt((am ** 2).sum() * (bm ** 2).sum()) + 1e-12))

    ok = not bad and echo < ECHO_MAX
    print(f'{"통과" if ok else "실패"}  {name}: {n / sr:.0f}초 섞음, B 소리 {b_secs:.1f}초/바퀴 | 원래 굴곡 {lo:+.1f}/{hi:+.1f} dB | '
          f'틈 0~0.3초·어긋남 ±1초 최악(굴곡 넘은 만큼) {worst_lo:+.1f}/{worst_hi:+.1f} dB | 메아리 {echo:.3f} | B 멈춤 {dead:+.0f} dB')
    for x in bad[:6]:
        print('      ', x)
    return ok


if __name__ == '__main__':
    folder, which = sys.argv[1:3]
    names = sorted(os.path.basename(p)[:-6] for p in glob.glob(f'{folder}/*-A.wav')) if which == 'all' else [which]
    res = [check(folder, x) for x in names]
    print(f'{sum(res)}/{len(res)} 통과')
    sys.exit(0 if all(res) else 1)
