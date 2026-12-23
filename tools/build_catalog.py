"""기본 곡 만들기: tools/catalog/sources.json → web/music/*.mp3 + web/music/catalog.json + web/music/CREDITS.md

    .venv\\Scripts\\python.exe tools\\build_catalog.py            # 받아 두지 않은 것만 받고, 모두 다시 변환
    .venv\\Scripts\\python.exe tools\\build_catalog.py --only goldberg   # 작품 이름 일부로 골라서

- 원본은 Wikimedia Commons(파일 이름) 또는 archive.org(항목/경로)에서 받아 tools/catalog/.cache/에 둔다(git 제외).
- 음량: 작품마다 EBU R128 통합 음량을 재서 −20 LUFS에 맞추되 실제 최대치가 −1 dBFS를 넘지 않게 한 가지 배율만 곱한다
  (악장끼리의 셈여림 차이는 그대로 둔다).
- 형식: mp3 128 kbps 스테레오(역사적 모노 녹음은 96 kbps 모노). 사이트 용량(GitHub Pages 1 GB) 때문에 이 정도로 둔다.
"""
from __future__ import annotations

import argparse
import hashlib
import cuts
import json
import re
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "tools" / "catalog" / "sources.json"
CACHE = ROOT / "tools" / "catalog" / ".cache"
OUT = ROOT / "web" / "music"
UA = "StudyPlayerCatalog/1.0 (personal study music player; python urllib)"
TARGET_LUFS = -20.0
CEILING_DB = -1.0
COMMONS_GAP = 20  # Commons 파일 사이 간격(초)
CAT_KO = {"piano": "피아노 독주", "orchestra": "관현악", "concerto": "협주곡", "chamber": "실내악", "solo": "기악 독주", "vocal": "성악", "jazz": "재즈", "christmas": "크리스마스 캐롤"}
GENRE = {"jazz": "Jazz", "christmas": "Christmas"}


def ffmpeg() -> str:
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def http(url: str, dest: Path | None = None, tries: int = 5):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r:
                if dest is None:
                    return r.read()
                tmp = dest.with_suffix(dest.suffix + ".part")
                with open(tmp, "wb") as f:
                    while True:
                        chunk = r.read(1 << 20)
                        if not chunk:
                            break
                        f.write(chunk)
                tmp.replace(dest)
                return dest
        except urllib.error.HTTPError as e:  # Wikimedia는 연속으로 받으면 429와 Retry-After(초)를 준다
            wait = int(e.headers.get("Retry-After") or 0) + 15 if e.code == 429 else 10 * (k + 1)
            print(f"    다시 시도({k + 1}) {wait}초 뒤: {e.code}", flush=True)
            time.sleep(wait)
        except Exception as e:
            wait = 10 * (k + 1)
            print(f"    다시 시도({k + 1}) {wait}초 뒤: {e}", flush=True)
            time.sleep(wait)
    raise RuntimeError(f"받지 못함: {url}")


def commons_urls(titles: list[str]) -> dict[str, dict]:
    out = {}
    for i in range(0, len(titles), 40):
        part = titles[i:i + 40]
        q = urllib.parse.urlencode({"action": "query", "format": "json", "formatversion": 2, "prop": "imageinfo",
                                    "iiprop": "url|size", "titles": "|".join("File:" + t for t in part)})
        d = json.loads(http("https://commons.wikimedia.org/w/api.php?" + q))
        norm = {n["to"]: n["from"] for n in d["query"].get("normalized", [])}
        for p in d["query"]["pages"]:
            if "missing" in p:
                raise SystemExit(f"Commons에 없는 파일: {p['title']}")
            ii = p["imageinfo"][0]
            name = norm.get(p["title"], p["title"])[5:]
            out[name] = {"url": ii["url"], "page": ii.get("descriptionurl") or f"https://commons.wikimedia.org/wiki/{urllib.parse.quote(p['title'])}"}
        time.sleep(1)
    return out


def src_url(m: dict, cmap: dict) -> tuple[str, str]:
    if "commons" in m:
        return cmap[m["commons"]]["url"], cmap[m["commons"]]["page"]
    return "https://archive.org/download/" + urllib.parse.quote(m["ia"]), "https://archive.org/details/" + m["ia"].split("/")[0]


def cache_path(url: str) -> Path:
    ext = Path(urllib.parse.urlparse(url).path).suffix.lower() or ".bin"
    return CACHE / (hashlib.sha1(url.encode()).hexdigest()[:16] + ext)


def prefetch(works: list[dict], cmap: dict, sel) -> None:
    """archive.org는 여러 개를 한꺼번에, Commons는 한 줄로 천천히 받는다(둘은 동시에)."""
    from concurrent.futures import ThreadPoolExecutor
    todo = []
    for w in works:
        if not sel(w):
            continue
        for m in w["movements"]:
            url, _ = src_url(m, cmap)
            dest = cache_path(url)
            if not dest.exists():
                todo.append((url, dest))
    ia = [t for t in todo if "wikimedia" not in t[0]]
    cm = [t for t in todo if "wikimedia" in t[0]]
    print(f"받을 것: archive.org {len(ia)}개, Commons {len(cm)}개", flush=True)

    def one(t):
        url, dest = t
        http(url, dest, tries=8)
        print(f"  받음: {Path(urllib.parse.unquote(urllib.parse.urlparse(url).path)).name[:90]}", flush=True)

    def commons_line():
        for t in cm:
            one(t)
            time.sleep(COMMONS_GAP)

    with ThreadPoolExecutor(max_workers=7) as ex:
        fut = ex.submit(commons_line)
        list(ex.map(one, ia))
        fut.result()


def slug(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60]


def surname(composer: str) -> str:
    """폴더·아이디에 쓸 작곡가 성: 마지막 낱말, 단 Jr.·Sr.·II 같은 꼬리는 건너뜀"""
    words = [x for x in composer.split() if x.rstrip(".,").lower() not in {"jr", "sr", "ii", "iii"}]
    return words[-1] if words else composer


def loudness(path: Path) -> tuple[float, float, float]:
    """(통합 음량 LUFS, 실제 최대 dBFS, 길이 초)"""
    r = subprocess.run([ffmpeg(), "-hide_banner", "-nostats", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    txt = r.stderr
    summ = txt[txt.rfind("Summary:"):]
    i = float(re.search(r"I:\s+(-?[\d.]+) LUFS", summ).group(1))
    peak = float(re.search(r"Peak:\s+(-?[\d.inf]+) dBFS", summ).group(1)) if re.search(r"Peak:\s+(-?[\d.]+) dBFS", summ) else 0.0
    dur = 0.0
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", txt)
    if m:
        dur = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
    return i, peak, dur


def stereo_corr(path: Path) -> float | None:
    """좌우 채널 상관(1 = 같음, −1 = 위상이 뒤집힘). 모노면 None"""
    import numpy as np
    raw = subprocess.run([ffmpeg(), "-v", "error", "-i", str(path), "-ac", "2", "-ar", "8000", "-f", "s16le", "-"],
                         capture_output=True, check=True).stdout
    a = np.frombuffer(raw, dtype=np.int16).reshape(-1, 2).astype(np.float32)
    if not len(a) or np.allclose(a[:, 0], a[:, 1]):
        return None
    return float(np.corrcoef(a[:, 0], a[:, 1])[0, 1])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="작품 이름에 이 글자가 든 것만")
    ap.add_argument("--cat", help="이 분류(쉼표로 여럿)만, 예: jazz,christmas")
    ap.add_argument("--no-encode", action="store_true", help="받기만")
    ap.add_argument("--missing", action="store_true", help="mp3가 아직 없는 작품만(새로 넣은 곡)")
    args = ap.parse_args()
    spec = json.loads(SRC.read_text(encoding="utf-8"))
    works = spec["works"]
    CACHE.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)

    titles = [m["commons"] for w in works for m in w["movements"] if "commons" in m]
    print(f"Commons 주소 확인: {len(titles)}개")
    cmap = commons_urls(titles)

    def sel(w: dict) -> bool:
        if args.missing:
            wslug = slug(f"{surname(w['composer'])}-{w['work']}")
            nums = [m.get("n", i + 1) for i, m in enumerate(w["movements"])]
            return any(not (OUT / slug(surname(w["composer"])) / f"{wslug}-{n:02d}.mp3").exists() for n in nums)
        return (not args.only or args.only.lower() in (w["work"] + w["composer"]).lower()) and                (not args.cat or w["category"] in args.cat.split(","))

    prefetch(works, cmap, sel)
    catalog, credits, order = [], [], 0
    old = {}
    cat_file = OUT / "catalog.json"
    if cat_file.exists():
        old = {t["id"]: t for t in json.loads(cat_file.read_text(encoding="utf-8"))["tracks"]}

    for w in works:
        wslug = slug(f"{surname(w['composer'])}-{w['work']}")
        selected = sel(w)
        # 받기
        srcs = []
        for m in w["movements"]:
            if "commons" in m:
                url, page = cmap[m["commons"]]["url"], cmap[m["commons"]]["page"]
            else:
                url = "https://archive.org/download/" + urllib.parse.quote(m["ia"])
                page = "https://archive.org/details/" + m["ia"].split("/")[0]
            ext = Path(urllib.parse.urlparse(url).path).suffix.lower() or ".bin"
            dest = CACHE / (hashlib.sha1(url.encode()).hexdigest()[:16] + ext)
            if selected and not dest.exists():
                print(f"  받는 중: {Path(urllib.parse.unquote(urllib.parse.urlparse(url).path)).name}", flush=True)
                http(url, dest, tries=8)
                if "wikimedia" in url:
                    time.sleep(COMMONS_GAP)  # Commons 파일 서버는 천천히
            srcs.append((m, url, page, dest))
        # 음량 재기(작품 전체에 한 배율)
        nums = [m.get("n", i + 1) for i, m in enumerate(w["movements"])]  # 악장 번호(일부만 넣어도 아이디가 그대로)
        total = w.get("total", len(srcs))
        outs = [OUT / slug(surname(w["composer"])) / f"{wslug}-{n:02d}.mp3" for n in nums]
        if selected and not args.no_encode:
            for _, _, _, d in srcs:  # 위상이 뒤집힌 녹음은 텅 빈 소리가 나고 휴대폰 스피커(모노)에서 지워진다
                c = stereo_corr(d)
                if c is not None and c < -0.3:
                    raise SystemExit(f"좌우 위상이 뒤집힌 녹음(상관 {c:+.2f}): {w['work']} — 다른 녹음을 쓰거나 mono=true")
            meas = [loudness(d) for _, _, _, d in srcs]
            tot = sum(x[2] for x in meas) or 1
            integ = 10 * __import__("math").log10(sum(x[2] * 10 ** (x[0] / 10) for x in meas) / tot)
            peak = max(x[1] for x in meas)
            gain = min(TARGET_LUFS - integ, CEILING_DB - peak)
            print(f"■ {w['composer']} — {w['work']}: {integ:.1f} LUFS, 최대 {peak:.1f} dBFS → {gain:+.1f} dB")
            for (m, url, page, dest), out, i in zip(srcs, outs, range(len(srcs))):
                out.parent.mkdir(parents=True, exist_ok=True)
                mono = w.get("mono")
                title = w["work"] + (f": {m['t']}" if m.get("t") else "")
                # 실황 녹음의 끝 박수·말소리 자르기: "to"(초)에서 끝내고 0.8초 동안 줄인다
                cut, af = [], f"volume={gain:.2f}dB"
                if m.get("to"):
                    cut = ["-to", f"{m['to']:.2f}"]
                    af += f",afade=t=out:st={m['to'] - 0.8:.2f}:d=0.8"
                cmd = [ffmpeg(), "-v", "error", "-y", "-i", str(dest), *cut, "-map", "0:a:0", "-af", af,
                       "-ac", "1" if mono else "2", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "96k" if mono else "128k",
                       "-map_metadata", "-1", "-id3v2_version", "3",
                       "-metadata", f"title={title}", "-metadata", f"artist={w['composer']}", "-metadata", f"composer={w['composer']}",
                       "-metadata", f"album={w['work']}", "-metadata", f"track={nums[i]}/{total}", "-metadata", f"genre={GENRE.get(w['category'], 'Classical')}",
                       "-metadata", f"comment={w['license']} — {page}", str(out)]
                subprocess.run(cmd, check=True)
        # 목록
        for (m, url, page, dest), out, i in zip(srcs, outs, range(len(srcs))):
            order += 1
            tid = f"{wslug}-{nums[i]:02d}"
            rel = out.relative_to(OUT).as_posix()
            dur = 0.0
            if out.exists():
                from mutagen.mp3 import MP3
                dur = round(MP3(out).info.length, 2)
            elif tid in old:
                dur = old[tid]["duration"]
            catalog.append({
                "id": tid, "file": rel, "order": order,
                "title": w["work"] + (f": {m['t']}" if m.get("t") else ""),
                "work": w["work"], "movement": nums[i] if m.get("t") else 0, "movements": total,
                "composer": w["composer"], "performer": w["performer"], "category": w["category"],
                "duration": dur, "calm": bool(m.get("calm")), "listed": bool(w.get("listed")),
                "license": w["license"], "license_url": w["license_url"],
                "source_url": page, "source_name": "Wikimedia Commons" if "commons" in m else "Internet Archive",
                "size": out.stat().st_size if out.exists() else 0,
                "cut": cuts.measure(out) if out.exists() else None,  # 소리가 시작하고 끝나는 자리(곡 사이 빈 시간 없애기)
            })
        credits.append(w)

    total = sum(t["size"] for t in catalog)
    cat_file.write_text(json.dumps({"generated": time.strftime("%Y-%m-%d"), "tracks": catalog}, ensure_ascii=False, indent=1), encoding="utf-8")
    write_credits(spec, catalog)
    hours = sum(t["duration"] for t in catalog) / 3600
    print(f"\n{len(catalog)}곡, {hours:.1f}시간, {total / 1e6:.0f} MB → {OUT}")


def write_credits(spec: dict, catalog: list[dict]) -> None:
    lines = ["# 기본 곡 출처와 라이선스", "",
             "사이트에 함께 올라가는 녹음은 모두 퍼블릭 도메인이거나 자유 이용 라이선스(CC0·CC BY·CC BY-SA)다.",
             "CC BY·CC BY-SA 녹음은 아래처럼 연주자와 라이선스를 밝히고, 변환(mp3·음량 조정)한 파일도 같은 라이선스로 둔다.", ""]
    by_work: dict[str, list[dict]] = {}
    for t in catalog:
        by_work.setdefault(t["work"], []).append(t)
    for w in spec["works"]:
        ts = by_work.get(w["work"], [])
        mark = " ★" if w.get("listed") else ""
        lines.append(f"- **{w['composer']} — {w['work']}**{mark} · {CAT_KO.get(w['category'], w['category'])} · 연주 {w['performer']} · "
                     f"[{w['license']}]({w['license_url']}) · 출처: " + ", ".join(sorted({f'[{t['source_name']}]({t['source_url']})' for t in ts})))
        if w.get("note"):
            lines.append(f"  - {w['note']}")
    lines += ["", "★ = Listening List(Fall 2026)에 있는 작품(목록의 발췌 대신 작품 전체를 넣었다).", "",
              "## 넣지 못한 Listening List 작품", ""]
    for m in spec.get("missing", []):
        lines.append(f"- {m['composer']} — {m['work']}: {m['reason']}")
    (OUT / "CREDITS.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
