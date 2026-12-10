"""amb_direct.cjs가 받아 둔 A·B WAV로, 실제 기기에서 들릴 소리를 흉내 내 세기가 고른지 본다.
    python tools/test/amb_direct_check.py <폴더> <소리 id>
- B가 넘겨받는 구간 밖에서 무음인지(두 소리가 겹쳐 메아리처럼 들리지 않는지)
- A 되감김 틈(g)과 B 어긋남(Δ)을 바꿔 가며 0.1초 창 세기(중앙값 대비 dB)의 최소·최대 — 되감기 앞뒤 4초
"""
import json, sys, wave
import numpy as np

folder, sid = sys.argv[1:3]


def read(p):
    w = wave.open(p)
    x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).reshape(-1, 2).astype(np.float64) / 32768
    return x, w.getframerate()


A, sr = read(f'{folder}/{sid}-A.wav')
B, _ = read(f'{folder}/{sid}-B.wav')
n = len(A)
half = n // 2
loud_b = np.abs(B).max(1) > 0
idx = np.nonzero(loud_b)[0]
print(f'{sid}: {n / sr:.0f}초, B 소리 나는 곳 {len(idx) / sr:.2f}초 (B 자리 {idx.min() / sr:.2f}~{idx.max() / sr:.2f}, 반 바퀴 {half / sr:.2f})')


def render(g, delta, span=4.0):
    """A 되감기 앞뒤 span초를 들리는 대로: A는 t=0에서 g초 멈췄다 이어짐, B는 A − half + Δ 자리"""
    m = int(span * sr)
    wall = np.arange(-m, m)
    k = wall - int(g * sr)
    ta = np.where(wall < 0, (n + wall) % n, np.where(k < 0, -1, k % n))
    a = np.where((ta >= 0)[:, None], A[np.maximum(ta, 0)], 0)
    tb = (n + wall - half + int(delta * sr)) % n  # B는 멈추지 않음. Δ는 B가 앞선 정도(맞춘 값 25 ms 근처가 정상)
    return a + B[tb]


def windows(x, w=0.1):
    k = int(w * sr)
    m = len(x) // k
    r = np.sqrt((x[: m * k] ** 2).reshape(m, k, 2).mean((1, 2)))
    db = 20 * np.log10(r + 1e-12)
    return db - np.median(db)


ref = windows(A[int(5 * sr): int(13 * sr)])  # 되감기에서 먼 곳의 원래 굴곡
print(f'  되감기 먼 곳(원래 소리) 0.1초 창: {ref.min():+.1f} / {ref.max():+.1f} dB')
res = {}
for g in (0.0, 0.04, 0.08, 0.15):
    row = []
    for delta in (-0.05, -0.02, -0.005, 0.0, 0.002, 0.01, 0.03, 0.08):
        d = windows(render(g, delta))
        row.append(f'Δ{delta * 1000:+.0f}ms {d.min():+.1f}/{d.max():+.1f}')
        res[(g, delta)] = (float(d.min()), float(d.max()))
    print(f'  틈 {g * 1000:3.0f} ms: ' + '  '.join(row))
