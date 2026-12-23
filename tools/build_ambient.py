"""배경 소리 녹음(소음을 뺀 일곱 가지) 만들기.

Wikimedia Commons와 radio aporee(Internet Archive)의 자유 이용 녹음(퍼블릭 도메인·CC0·CC BY·CC BY-SA)에서 한 토막을 잘라 web/ambient/<id>.mp3로 만들고,
반복 길이·겹침·천둥 시각·출처를 web/ambient/sounds.json에 적는다. 이음매는 사이트가 재생할 때 만든다:
파일 = [앞 여유 PRE][반복 LOOP][겹칠 끝 XFADE][뒤 여유 POST] — 재생기가 끝 XFADE를 앞에 같은 세기로 겹친다.
mp3 디코더마다 앞 무음(수십 ms)이 다를 수 있어 앞 여유를 두고, 그 안 어디서 시작해도 이음매가 맞게 했다.

    .venv\\Scripts\\python.exe tools\\build_ambient.py            # 모두
    .venv\\Scripts\\python.exe tools\\build_ambient.py --only rain
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "ambient"
CACHE = ROOT / "tools" / ".cache" / "ambient"
UA = "StudyPlayerCatalog/1.0 (personal study music player; python urllib)"
SR = 44100
PRE, XFADE, POST = 0.5, 3.0, 0.5

# 반복 길이는 120초의 약수(사이트의 직접 재생이 켠 소리를 120초 안에서 섞는다)
SOURCES = {
    "rain": {
        "commons": "Falling Rain SFX 1 2016-11-19.oga",
        "start": 30.0, "loop": 60, "lufs": -27.0, "smooth": 0.4,
        "why": "고르게 쏟아지는 빗소리(72분짜리 효과음). 새소리·천둥·빗물 떨어지는 소리가 없는 30~94초를 썼다",
    },
    "storm": {
        "commons": "Spring thunderstorm in surburbs.ogg",
        "start": 644.0, "loop": 120, "lufs": -26.0, "smooth": 0.15, "events": True,
        "why": "교외의 봄 뇌우(AT3035 두 개, TASCAM DR-100). 비가 고르고 천둥이 서너 번 오는 644~764초를 썼다",
    },
    "stream": {
        "commons": "Snowmelt flowing into lake at Okanagan Mountain Provincial Park.flac",
        "start": 30.0, "loop": 60, "lufs": -27.0, "smooth": 0.3,
        "why": "캐나다 오카나간 산에서 눈 녹은 물이 호수로 졸졸 흘러드는 소리(32분). 새소리·바람 없이 고른 30~94초를 썼다",
    },
    "waves": {
        "commons": "Oceanwavescrushing.ogg",
        "start": "auto", "loop": 60, "lufs": -25.0, "smooth": 0.35,
        "why": "덴마크 칼룬보르 피오르 자갈 해변에서 2 m 거리로 녹음한 파도. 물결 사이 골짜기끼리 잇도록 시작점을 골랐다",
    },
    # 고른 바탕(불이 이는 낮은 소리)에 다른 녹음의 타닥거림을 겹친다. pop: 이 세기(바탕 평균보다 dB)를 넘는 튐은 누른다
    "fire": {
        "ia": "aporee_40321_46050", "start": 28.0, "loop": 120, "lufs": -28.0, "smooth": 0.12, "hp": 55, "low": -7.0, "pop": 21.0,
        "layer": {"ia": "aporee_57170_65434", "start": 208.0, "hp": 420, "db": 1.0, "pop": 24.0},
        "why": "호주 로열 국립공원 늪가의 작은 모닥불(바탕)에, 미국 버라이어넥 휴양지 캠핑장의 모닥불(타닥거림)을 겹쳤다. 낮은 웅웅거림과 지나치게 튀는 소리는 눌렀다",
    },
    "wind": {
        "ia": "aporee_51715_59066", "start": "calm", "loop": 120, "lufs": -28.0, "smooth": 0.5, "hp": 70, "low": -5.0,
        "why": "슬로베니아 미렌의 솔숲에 부는 바람. 세졌다 잦아들기를 되풀이하는 120초를 골랐다",
    },
    "night": {
        "ia": "aporee_70552_82256", "start": 202.0, "loop": 60, "lufs": -33.0, "smooth": 0.3, "hp": 900,
        "layer": {"ia": "aporee_45692_51884", "start": 12.0, "hp": 1800, "db": -14.0},
        "why": "프랑스 프로방스의 밤 귀뚜라미 한 마리(4.8 kHz, 또렷한 울음)에 크로아티아 스플리트의 귀뚜라미 합창을 아주 작게 깔았다. "
               "먼저 쓴 오리건 녹음은 2 kHz의 긴 음 둘이 번갈아 울려 귀신 소리 같다고 해서 뺐다(2026-12-23)",
    },
}


def ffmpeg() -> str:
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def api(params: dict) -> dict:
    params = {**params, "format": "json", "formatversion": "2"}
    req = urllib.request.Request("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params), headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def strip(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s or "")).strip()


def commons_info(title: str) -> dict:
    d = api({"action": "query", "titles": "File:" + title, "prop": "imageinfo", "iiprop": "url|size|extmetadata"})
    ii = d["query"]["pages"][0]["imageinfo"][0]
    em = ii.get("extmetadata", {})
    g = lambda k: strip((em.get(k) or {}).get("value", ""))
    return {"title": title, "url": ii["url"], "page": ii["descriptionurl"], "size": ii["size"],
            "author": g("Artist"), "license": g("LicenseShortName"), "license_url": g("LicenseUrl")}


def ia_info(id_: str) -> dict:
    """radio aporee 녹음(Internet Archive)"""
    req = urllib.request.Request(f"https://archive.org/metadata/{id_}", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        d = json.load(r)
    m, f = d["metadata"], next(x for x in d["files"] if x["source"] == "original" and x["name"].lower().endswith((".mp3", ".flac", ".wav")))
    lic = m.get("licenseurl", "")
    if not re.search(r"publicdomain|licenses/by(-sa)?/", lic):
        raise SystemExit(f"{id_}: 쓸 수 없는 라이선스 {lic}")
    return {"title": strip(m["title"]), "url": f"https://archive.org/download/{id_}/{urllib.parse.quote(f['name'])}", "page": f"https://archive.org/details/{id_}", "size": f.get("size"),
            "author": strip(m.get("creator", "")), "license": "퍼블릭 도메인" if "publicdomain" in lic else "CC " + re.search(r"licenses/([a-z-]+)/([\d.]+)", lic).expand(r"\1 \2").upper(), "license_url": lic}


def shape(x: np.ndarray, spec: dict) -> np.ndarray:
    """낮은 웅웅거림 걷기(hp Hz 아래를 자르고 220 Hz 아래를 low dB만큼 줄임), 튀는 소리 누르기(pop)"""
    n = len(x)
    f = np.fft.rfftfreq(n, 1 / SR)
    h = 1 / np.sqrt(1 + (spec["hp"] / np.maximum(f, 1e-3)) ** 6)
    if spec.get("low"):
        h *= 10 ** (spec["low"] / 20 / (1 + (f / 220) ** 2))
    y = np.fft.irfft(np.fft.rfft(x, axis=0) * h[:, None], n, axis=0).astype(np.float32)
    if spec.get("pop"):
        rms = 10 * np.log10(np.median((y[: n // 4410 * 4410].reshape(-1, 4410, 2) ** 2).mean(axis=(1, 2))) + 1e-12)
        y = limit(y, rms + spec["pop"])
    return y


def calm_start(path: Path, loop: float) -> float:
    """바람: 결이 살아 있되(세기 편차 1.6 dB쯤) 처음과 끝의 세기가 비슷한 곳"""
    e = envelope_db(shape(decode(path), {"hp": 70, "low": -5.0}), None, 1.0)
    n, best, bt = int(loop), 1e9, 2
    for s in range(2, len(e) - n - 6):
        w = e[s:s + n]
        score = abs(w.std() - 1.8) + 0.5 * abs(e[s:s + 3].mean() - e[s + n:s + n + 3].mean()) + 0.12 * (w.max() - np.median(w))
        if score < best:
            best, bt = score, s
    return float(bt)


def fetch(url: str, dest: Path) -> None:
    if dest.exists():
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(6):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=600) as r:
                data = r.read()
            dest.write_bytes(data)
            return
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            wait = int(e.headers.get("Retry-After") or 60) + 15
            print(f"    429 — {wait}초 뒤 다시", flush=True)
            time.sleep(wait)
    raise SystemExit(f"받지 못함: {url}")


def decode(path: Path, start: float = 0.0, dur: float | None = None) -> np.ndarray:
    cmd = [ffmpeg(), "-v", "error", "-ss", f"{max(0.0, start):.3f}", "-i", str(path)]
    if dur:
        cmd += ["-t", f"{dur:.3f}"]
    cmd += ["-ac", "2", "-ar", str(SR), "-f", "f32le", "-"]
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()


def lufs(x: np.ndarray) -> tuple[float, float]:
    """(통합 음량 LUFS, 최대 dBFS) — ffmpeg ebur128"""
    tmp = CACHE / "_meas.f32"
    tmp.write_bytes(x.astype(np.float32).tobytes())
    r = subprocess.run([ffmpeg(), "-hide_banner", "-nostats", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", str(tmp),
                        "-af", "ebur128=peak=sample", "-f", "null", "-"], capture_output=True, text=True, errors="replace").stderr
    summ = r[r.rfind("Summary:"):]
    i = float(re.search(r"I:\s+(-?[\d.]+) LUFS", summ).group(1))
    return i, 20 * np.log10(np.abs(x).max() + 1e-12)


def envelope_db(x: np.ndarray, cutoff: float | None, hop: float = 0.05) -> np.ndarray:
    """hop초마다 세기(dB). cutoff가 있으면 그 아래 주파수만(FFT로)"""
    m = x.mean(axis=1)
    h = int(SR * hop)
    n = len(m) // h
    fr = m[: n * h].reshape(n, h)
    if cutoff:
        P = np.abs(np.fft.rfft(fr * np.hanning(h), axis=1)) ** 2
        f = np.fft.rfftfreq(h, 1 / SR)
        return 10 * np.log10(P[:, f < cutoff].sum(axis=1) / h ** 2 + 1e-12)
    return 10 * np.log10((fr ** 2).mean(axis=1) + 1e-12)


def wrap_median(e: np.ndarray, size: int) -> np.ndarray:
    k = size // 2
    pad = np.concatenate([e[-k:], e, e[:k]])
    return np.median(np.lib.stride_tricks.sliding_window_view(pad, 2 * k + 1), axis=1)[: len(e)]


def thunder_events(loop: np.ndarray) -> list[dict]:
    """저역(200 Hz 아래)이 주변보다 크게 솟는 곳 = 천둥. 6초 안의 것은 하나로.
    t = 천둥이 시작되는 시각(초), k = 세기(0.25~1, 번개 밝기에 씀)"""
    e = envelope_db(loop, 200)
    over = e - wrap_median(e, int(12 / 0.05))
    floor = np.median(e)
    ev, last = [], -99.0
    for k in range(len(e)):
        t = k * 0.05
        peak = over[k: k + 60].max()
        if over[k] > 9 and e[k] > floor + 10 and t - last > 6 and peak >= 13:
            ev.append({"t": round(t, 2), "k": round(float(np.clip((peak - 12) / 16, 0.25, 1)), 2)})
            last = t
    return ev


def wave_events(loop: np.ndarray) -> list[dict]:
    """파도가 부서지는 순간 = 세기 곡선의 봉우리(2.2초 안의 것은 큰 쪽만). 화면의 물결·해안선이 이 시각에 맞춰 움직인다.
    t = 가장 큰 순간(초), k = 세기(0.15~1, 물이 올라오는 거리와 거품에 씀)"""
    hop = SR // 10
    n = len(loop) // hop
    e = 10 * np.log10((loop[: n * hop].reshape(n, -1) ** 2).mean(axis=1) + 1e-12)
    w = np.exp(-0.5 * (np.arange(-12, 13) / 3) ** 2)
    s = np.convolve(np.pad(e, 12, mode="wrap"), w / w.sum(), mode="valid")
    top = sorted((i for i in range(n) if s[i] > s[i - 1] and s[i] >= s[(i + 1) % n]), key=lambda i: -s[i])
    keep = []
    for i in top:
        if all(min((i - k) % n, (k - i) % n) >= 22 for k in keep):
            keep.append(i)

    def side(i: int, q: int) -> float:  # 더 높은 곳을 만날 때까지의 가장 낮은 골
        lo = s[i]
        for d in range(1, n):
            v = s[(i + q * d) % n]
            if v > s[i]:
                break
            lo = min(lo, v)
        return lo
    return [{"t": round(i / 10 + 0.05, 2), "k": round(float(np.clip((s[i] + 37) / 14, 0.15, 1)), 2)}
            for i in sorted(keep) if s[i] - max(side(i, -1), side(i, 1)) >= 2.5]


def limit(x: np.ndarray, ceiling_db: float = -1.0) -> np.ndarray:
    """가까이 떨어진 빗방울 같은 짧은 봉우리만 눌러 주는 제한기(1 ms 단위, 2 ms 미리 보기, 80 ms 풀림)"""
    c = 10 ** (ceiling_db / 20)
    blk = int(SR * 0.001)
    n = len(x) // blk
    pk = np.abs(x[: n * blk]).reshape(n, blk, 2).max(axis=(1, 2))
    need = np.minimum(1.0, c / np.maximum(pk, 1e-9))
    need = np.minimum.reduce([np.roll(need, -k) for k in range(3)])  # 미리 보기
    g = np.empty(n)
    cur, rel = 1.0, np.exp(-1 / 80)
    for i in range(n):
        cur = need[i] if need[i] < cur else need[i] + (cur - need[i]) * rel
        g[i] = cur
    gs = np.interp(np.arange(len(x)) / blk, np.arange(n) + 0.5, g)
    return x * gs[:, None]


def auto_start(path: Path, loop: float, smooth: float) -> float:
    """파도: 물결 사이 골짜기(조용한 때)끼리 잇는 시작점"""
    x = decode(path)
    e = envelope_db(x, None, 0.1)
    k = max(1, int(smooth / 0.1))
    e = np.convolve(e, np.ones(2 * k + 1) / (2 * k + 1), mode="same")
    L = int(loop / 0.1)
    lo, hi = int((PRE + 1) / 0.1), len(e) - int((loop + XFADE + POST + 1) / 0.1)
    best, bt = 1e9, PRE + 1
    for s in range(lo, hi):
        a, b = e[s], e[s + L]
        score = abs(a - b) + 0.5 * ((a - e.min()) + (b - e.min()))
        if score < best:
            best, bt = score, s * 0.1
    return round(bt, 1)


def author(a: str) -> str:
    """'https://freesound.org/people/kvgarlic/' → 'kvgarlic (Freesound)'"""
    m = re.match(r"https?://freesound\.org/people/([^/]+)/?", a)
    return f"{m.group(1)} (Freesound)" if m else a


def build(id_: str, spec: dict) -> dict:
    info = commons_info(spec["commons"]) if "commons" in spec else ia_info(spec["ia"])
    src = CACHE / (re.sub(r"[^A-Za-z0-9.]+", "_", spec.get("commons") or spec["ia"] + ".mp3"))
    print(f"■ {id_}: {info['title']} ({info['license']})", flush=True)
    fetch(info["url"], src)
    loop = float(spec["loop"])
    start = auto_start(src, loop, spec["smooth"]) if spec["start"] == "auto" else calm_start(src, loop) if spec["start"] == "calm" else float(spec["start"])
    x = decode(src, start - PRE, PRE + loop + XFADE + POST)
    need = int((PRE + loop + XFADE + POST) * SR) - 2
    if len(x) < need:
        raise SystemExit(f"{id_}: 녹음이 짧음({len(x) / SR:.1f}초 < {need / SR:.1f}초)")
    more = []
    if spec.get("hp"):
        x = shape(x, spec)
    if spec.get("layer"):
        la = spec["layer"]
        li = ia_info(la["ia"])
        lsrc = CACHE / f"{la['ia']}.mp3"
        fetch(li["url"], lsrc)
        y = shape(decode(lsrc, la["start"] - PRE, PRE + loop + XFADE + POST), la)[: len(x)]
        if len(y) < len(x):
            raise SystemExit(f"{id_}: 겹칠 녹음이 짧음")
        x = x + y * np.sqrt((x ** 2).mean() / (y ** 2).mean()) * 10 ** (la["db"] / 20)
        more.append({"title": li["title"], "url": li["page"], "author": author(li["author"]), "license": li["license"], "license_url": li["license_url"]})
    corr = float(np.corrcoef(x[:, 0], x[:, 1])[0, 1]) if not np.allclose(x[:, 0], x[:, 1]) else 1.0
    if corr < -0.3:
        raise SystemExit(f"{id_}: 좌우 위상이 뒤집힘(상관 {corr:+.2f})")
    body = x[int(PRE * SR): int((PRE + loop) * SR)]
    i, _ = lufs(body)
    gain = spec["lufs"] - i
    x = limit(x * 10 ** (gain / 20))
    i2, pk2 = lufs(x[int(PRE * SR): int((PRE + loop) * SR)])
    print(f"  {start:.1f}초부터 {loop:.0f}초, 좌우 상관 {corr:+.2f}, {i:.1f} LUFS → {gain:+.1f} dB → {i2:.1f} LUFS, 최대 {pk2:.1f} dBFS", flush=True)
    events = thunder_events(body) if spec.get("events") else wave_events(body) if id_ == "waves" else []
    if events:
        print(f"  일 시각: {events}", flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f"{id_}.mp3"
    p = subprocess.run([ffmpeg(), "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
                        "-c:a", "libmp3lame", "-b:a", "192k", "-map_metadata", "-1", "-id3v2_version", "3",
                        "-metadata", f"title={id_}", "-metadata", f"comment={info['license']} — {info['page']}", str(out)],
                       input=x.astype(np.float32).tobytes(), capture_output=True)
    if p.returncode:
        raise SystemExit(p.stderr.decode(errors="replace"))
    return {
        "file": out.name, "loop": loop, "pre": PRE, "xfade": XFADE, "smooth": spec["smooth"], "events": events,
        "edit": f"{start:.1f}초부터 {loop:.0f}초를 잘라 반복하게 이음, 음량 조정" + (", 두 녹음을 겹침" if more else ""),
        "more": more,
        "source": {"title": info["title"], "url": info["page"], "author": author(info["author"]),
                   "license": info["license"], "license_url": info["license_url"]},
        "note": spec["why"],
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    args = ap.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    meta_path = OUT / "sounds.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    for id_, spec in SOURCES.items():
        if args.only and args.only != id_:
            continue
        meta[id_] = build(id_, spec)
    meta = {k: meta[k] for k in SOURCES if k in meta}
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    lines = ["# 배경 소리 녹음 출처", "",
             "소음 셋을 뺀 배경 소리는 Wikimedia Commons와 radio aporee(Internet Archive)의 자유 이용 녹음에서 한 토막을 잘라 반복하게 이은 것이다.",
             "CC BY·CC BY-SA 녹음은 아래처럼 녹음한 사람과 라이선스를 밝히고, 고친 파일도 같은 라이선스로 둔다.", ""]
    for id_, m in meta.items():
        s = m["source"]
        lines.append(f"- **{id_}.mp3** — [{s['title']}]({s['url']}) · 녹음 {s['author']} · [{s['license']}]({s['license_url']}) · {m['edit']}")
        for x in m.get("more", []):
            lines.append(f"  - 겹친 녹음: [{x['title']}]({x['url']}) · 녹음 {x['author']} · [{x['license']}]({x['license_url']})")
        lines.append(f"  - {m['note']}")
    (OUT / "CREDITS.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("끝:", ", ".join(f"{k} {(OUT / v['file']).stat().st_size / 1e6:.1f} MB" for k, v in meta.items()))


if __name__ == "__main__":
    main()
