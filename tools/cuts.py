"""곡마다 소리가 실제로 시작하고 끝나는 자리(초)를 잰다: 곡과 곡 사이의 빈 시간을 없애는 데 쓴다(player.js).

    .venv\\Scripts\\python.exe tools\\cuts.py        # 기본 곡(web/music/catalog.json)의 cut을 채운다

내 곡은 build_private.py가 이 모듈의 measure()를 불러 암호문 목록 안에 넣는다.
기준: 20 ms 창의 세기가 곡에서 큰 쪽(95%)보다 45 dB 넘게 작거나 −58 dBFS보다 작으면 무음으로 본다. 끝의 여운은 여기까지 그대로 들린다.
"""
from __future__ import annotations

import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CATALOG = ROOT / "web" / "music" / "catalog.json"
SR = 16000


def ffmpeg() -> str:
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def measure(path: Path) -> list[float]:
    """[소리가 시작되는 초, 끝나는 초]"""
    p = subprocess.run([ffmpeg(), "-v", "error", "-i", str(path), "-map", "0:a:0", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True)
    x = np.frombuffer(p.stdout, np.int16)
    hop = SR // 50
    n = len(x) // hop
    if n < 50:
        raise RuntimeError(f"소리를 풀지 못함: {path.name}")
    y = x[: n * hop].reshape(n, hop).astype(np.float32) / 32768
    e = 10 * np.log10((y ** 2).mean(axis=1) + 1e-12)
    on = np.flatnonzero(e > max(-58.0, float(np.percentile(e, 95)) - 45.0))
    return [round(max(0.0, on[0] * 0.02 - 0.04), 2), round(min(len(x) / SR, (on[-1] + 1) * 0.02 + 0.12), 2)]


def main() -> None:
    d = json.loads(CATALOG.read_text(encoding="utf-8"))
    with ThreadPoolExecutor(6) as ex:
        cuts = list(ex.map(lambda t: measure(CATALOG.parent / t["file"]), d["tracks"]))
    for t, c in zip(d["tracks"], cuts):
        t["cut"] = c
    CATALOG.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    head = np.array([c[0] for c in cuts])
    tail = np.array([t["duration"] - c[1] for t, c in zip(d["tracks"], cuts)])
    print(f"기본 곡 {len(cuts)}개: 앞 빈 시간 가운데 {np.median(head):.2f}초·최대 {head.max():.2f}초, 뒤 가운데 {np.median(tail):.2f}초·최대 {tail.max():.2f}초", file=sys.stdout)


if __name__ == "__main__":
    main()
