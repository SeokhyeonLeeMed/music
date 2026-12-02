"""긴 음악 믹스(YouTube 영상에서 받은 mp3 하나)를 곡별 mp3로 나눈다.

두 단계로 쓴다.

1) 초안 만들기 — 영상 설명란의 타임스탬프를 읽어 곡 목록 JSON 초안을 만든다.
       python tools/split_mix.py draft <YouTube 주소> <원본 mp3> <곡목록.json>
   초안의 제목은 설명란 문구 그대로다. 실제 곡과 맞는지 확인하고 정식 명칭으로 고친 뒤 다음 단계로 간다.
   (확인 방법은 README의 "새 믹스 추가" 절 참고)

2) 나누기 — 곡 목록 JSON대로 자르고 태그를 단다.
       python tools/split_mix.py split <곡목록.json> [--dry-run]
   설명란 시간은 초 단위이고 가끔 틀리므로, 각 시작 시각 ±12초 안의 무음 구간을 찾아 경계를 맞춘다.
   무음을 못 찾으면 멈추고 알려 준다(그 곡에 "exact": true를 주면 적힌 시간을 그대로 쓴다).
   자를 때는 다시 인코딩하지 않는다(-c copy). 경계가 무음 속에 있으므로 프레임(26 ms) 단위 절단이 들리지 않는다.

출력 폴더에는 곡별 mp3와 `_source.json`(원본 경로·주소·경계)이 생긴다.
플레이어는 `_source.json`에 적힌 원본 믹스를 보관함에서 숨긴다(곡이 두 번 나오지 않게).
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import numpy as np

SR = 11025          # 경계 분석용 다운샘플(모노)
FRAME = 0.05        # RMS 창 50 ms
SILENCE_DB = -60.0  # 이보다 조용하면 무음
MIN_SILENCE = 0.6   # 무음으로 칠 최소 길이(초)
MERGE_GAP = 0.5     # 이보다 짧은 소리 조각으로 끊긴 무음은 하나로 합친다(클릭 잡음)
SEARCH = 12.0       # 적힌 시작 시각 ±12초 안에서 경계를 찾는다
LEAD = 0.4          # 곡 앞에 남길 무음
TAIL = 1.2          # 곡 뒤에 남길 무음(잔향)

FORBIDDEN = '<>:"/\\|?*'


def ffmpeg_exe() -> str:
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def parse_time(t: str | float | int) -> float:
    if isinstance(t, (int, float)):
        return float(t)
    parts = [float(p) for p in str(t).strip().split(":")]
    sec = 0.0
    for p in parts:
        sec = sec * 60 + p
    return sec


def fmt_time(s: float) -> str:
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    return f"{int(h)}:{int(m):02d}:{sec:05.2f}"


def safe_filename(name: str) -> str:
    name = name.replace(": ", " - ").replace('"', "'")
    for ch in FORBIDDEN:
        name = name.replace(ch, "-")
    return re.sub(r"\s+", " ", name).strip().rstrip(".")


# ───────────────────────── draft ─────────────────────────

TS_LINE = re.compile(r"^\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\s*[-–—|]?\s*(.+?)\s*$")


def cmd_draft(args: argparse.Namespace) -> None:
    import yt_dlp

    with yt_dlp.YoutubeDL({"quiet": True, "skip_download": True, "no_warnings": True}) as ydl:
        info = ydl.extract_info(args.url, download=False)
    desc = info.get("description") or ""

    # 설명란을 빈 줄로 묶음 단위로 나눈다. 타임스탬프 없는 줄은 바로 위 묶음의 연주자로 본다.
    tracks: list[dict] = []
    group: list[dict] = []
    for raw in desc.splitlines() + [""]:
        line = raw.strip()
        m = TS_LINE.match(line)
        if m:
            composer, _, title = m.group(2).partition(" - ")
            if not title:
                composer, title = "", m.group(2)
            t = {"start": m.group(1), "short": composer.strip(), "composer": composer.strip(),
                 "title": title.strip(), "performer": "", "description": m.group(2)}
            tracks.append(t)
            group.append(t)
        elif line and group and len(line) < 60 and not line.startswith(("http", "#", "-")):
            for t in group:
                t["performer"] = line.rstrip(";").strip()
            group = []
        elif not line:
            group = []

    starts = [parse_time(t["start"]) for t in tracks]
    if starts != sorted(starts):
        print("주의: 설명란 시간이 순서대로가 아니다. split 단계에서 시간순으로 정렬하고, 무음 경계로 다시 확인한다.")

    out = {
        "album": info.get("title", ""),
        "albumArtist": info.get("channel") or info.get("uploader") or "",
        "year": (info.get("upload_date") or "")[:4],
        "source": {"audio": str(Path(args.audio).resolve()), "url": args.url},
        "output": str(Path(args.audio).resolve().parent / safe_filename(info.get("title", "mix"))),
        "tracks": tracks,
    }
    Path(args.json).write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"곡 {len(tracks)}개 초안 → {args.json}")
    print("제목(title)·작곡가(composer 전체 이름, short 성)·연주자를 실제 곡과 맞춰 고친 뒤 split을 돌린다.")


# ───────────────────────── split ─────────────────────────

def load_db(audio: str) -> np.ndarray:
    raw = subprocess.run([ffmpeg_exe(), "-v", "error", "-i", audio, "-ac", "1", "-ar", str(SR),
                          "-f", "s16le", "-"], capture_output=True, check=True).stdout
    y = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    hop = int(FRAME * SR)
    n = len(y) // hop
    rms = np.sqrt(np.mean(y[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
    return 20 * np.log10(rms)


def silent_runs(db: np.ndarray) -> list[tuple[float, float]]:
    quiet = db < SILENCE_DB
    runs: list[list[float]] = []
    start = None
    for i, q in enumerate(quiet):
        if q and start is None:
            start = i
        elif not q and start is not None:
            runs.append([start * FRAME, i * FRAME])
            start = None
    if start is not None:
        runs.append([start * FRAME, len(quiet) * FRAME])
    merged: list[list[float]] = []
    for r in runs:
        if merged and r[0] - merged[-1][1] < MERGE_GAP:
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    return [(a, b) for a, b in merged if b - a >= MIN_SILENCE]


def cmd_split(args: argparse.Namespace) -> None:
    spec = json.loads(Path(args.json).read_text(encoding="utf-8"))
    audio = str(Path(spec["source"]["audio"]).expanduser())
    tracks = sorted(spec["tracks"], key=lambda t: parse_time(t["start"]))
    print(f"원본 분석 중: {audio}")
    db = load_db(audio)
    total = len(db) * FRAME
    runs = silent_runs(db)
    sound = np.nonzero(db >= SILENCE_DB)[0]
    first_sound, last_sound = sound[0] * FRAME, (sound[-1] + 1) * FRAME

    bounds: list[list[float]] = []  # [start, end]
    problems = []
    for i, t in enumerate(tracks):
        want = parse_time(t["start"])
        if i == 0:
            bounds.append([max(0.0, first_sound - LEAD), None])
            continue
        if t.get("exact"):
            bounds[-1][1] = want
            bounds.append([want, None])
            t["_gap"] = None
            continue
        cands = [r for r in runs if abs(r[1] - want) <= SEARCH]
        if not cands:
            problems.append(f"{i + 1}번 {t['title']}: {t['start']} 근처(±{SEARCH:.0f}초)에 무음이 없다")
            bounds[-1][1] = want
            bounds.append([want, None])
            continue
        gap = max(cands, key=lambda r: r[1] - r[0])
        t["_gap"] = gap
        bounds[-1][1] = min(gap[0] + TAIL, gap[1] - LEAD)
        bounds.append([max(gap[1] - LEAD, gap[0]), None])
    bounds[-1][1] = min(total, last_sound + TAIL)

    print(f"\n{'#':>2}  {'적힌 시작':>9}  {'실제 시작':>11}  {'차이':>6}  {'길이':>6}  제목")
    for i, (t, (a, b)) in enumerate(zip(tracks, bounds)):
        diff = a + LEAD - parse_time(t["start"]) if i else 0.0
        print(f"{i + 1:2d}  {t['start']:>9}  {fmt_time(a):>11}  {diff:+6.1f}  {fmt_time(b - a)[2:]:>6}  "
              f"{t['short']} - {t['title']}")
    if problems:
        print("\n경계를 못 찾은 곡:\n  " + "\n  ".join(problems))
        print("설명란 시간이 틀렸을 수 있다. 곡목록 JSON의 start를 고치거나 \"exact\": true를 준다.")
        sys.exit(1)
    if args.dry_run:
        print("\n--dry-run: 파일은 만들지 않았다.")
        return

    out_dir = Path(spec["output"]).expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)
    n = len(tracks)
    written = []
    for i, (t, (a, b)) in enumerate(zip(tracks, bounds), start=1):
        name = f"{i:02d} {safe_filename(t['short'])} - {safe_filename(t['title'])}.mp3"
        dst = out_dir / name
        subprocess.run([ffmpeg_exe(), "-v", "error", "-y", "-ss", f"{a:.3f}", "-i", audio,
                        "-t", f"{b - a:.3f}", "-map", "0:a:0", "-c", "copy",
                        "-map_metadata", "-1", "-map_chapters", "-1", "-write_xing", "1", str(dst)],
                       check=True)
        write_tags(dst, t, i, n, spec, a)
        written.append({"file": name, "start": round(a, 3), "end": round(b, 3), "title": t["title"],
                        "composer": t["composer"]})
        print(f"  ✓ {name}")

    (out_dir / "_source.json").write_text(json.dumps({
        "sourceAudio": audio,
        "url": spec["source"].get("url", ""),
        "tracklist": str(Path(args.json).resolve()),
        "created": datetime.now().isoformat(timespec="seconds"),
        "tracks": written,
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n{n}곡 → {out_dir}")


def write_tags(path: Path, t: dict, no: int, total: int, spec: dict, start: float) -> None:
    from mutagen.id3 import ID3, TIT2, TPE1, TPE2, TALB, TCOM, TRCK, TCON, TYER, TXXX, COMM

    tags = ID3()
    tags.add(TIT2(encoding=3, text=t["title"]))
    tags.add(TPE1(encoding=3, text=t["composer"]))
    tags.add(TCOM(encoding=3, text=t["composer"]))
    tags.add(TALB(encoding=3, text=spec["album"]))
    if spec.get("albumArtist"):
        tags.add(TPE2(encoding=3, text=spec["albumArtist"]))
    tags.add(TRCK(encoding=3, text=f"{no}/{total}"))
    tags.add(TCON(encoding=3, text="Classical"))
    if spec.get("year"):
        tags.add(TYER(encoding=3, text=spec["year"]))
    if t.get("performer"):
        tags.add(TXXX(encoding=3, desc="PERFORMER", text=t["performer"]))
    if t.get("category") or spec.get("category"):
        tags.add(TXXX(encoding=3, desc="CATEGORY", text=t.get("category") or spec["category"]))
    src = spec["source"].get("url", "")
    tags.add(COMM(encoding=3, lang="kor", desc="", text=f"{src} @ {fmt_time(start)}".strip()))
    tags.save(path, v2_version=3)


def cmd_retag(args: argparse.Namespace) -> None:
    """이미 나눈 파일의 태그만 곡 목록 JSON대로 다시 쓴다(제목·분류를 고쳤을 때)."""
    spec = json.loads(Path(args.json).read_text(encoding="utf-8"))
    out_dir = Path(spec["output"]).expanduser()
    src = json.loads((out_dir / "_source.json").read_text(encoding="utf-8"))
    tracks = sorted(spec["tracks"], key=lambda t: parse_time(t["start"]))
    for i, (t, w) in enumerate(zip(tracks, src["tracks"]), start=1):
        write_tags(out_dir / w["file"], t, i, len(tracks), spec, w["start"])
        print(f"  ✓ {w['file']}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("draft", help="설명란 → 곡 목록 JSON 초안")
    d.add_argument("url")
    d.add_argument("audio")
    d.add_argument("json")
    s = sub.add_parser("split", help="곡 목록 JSON대로 자르고 태그 달기")
    s.add_argument("json")
    s.add_argument("--dry-run", action="store_true")
    t = sub.add_parser("retag", help="나눈 파일의 태그만 다시 쓰기")
    t.add_argument("json")
    args = ap.parse_args()
    {"draft": cmd_draft, "split": cmd_split, "retag": cmd_retag}[args.cmd](args)


if __name__ == "__main__":
    main()
