"""내 곡(저작권 있는 곡, 나만 듣는 것) 만들기: private/songs.json → 암호문만 web/music/p/ 와 보조 저장소(../music-p1, ../music-p2)

    .venv\\Scripts\\python.exe tools\\build_private.py              # 새 곡만 받고 변환, 목록·암호문 다시 씀
    .venv\\Scripts\\python.exe tools\\build_private.py --check      # 받기 없이 목록·크기만 확인

- 곡 목록 private/songs.json, 받은 원본 private/.cache/, 변환본 private/.build/ — 모두 git 제외(저장소에 평문이 올라가지 않게).
- 곡 출처는 둘 중 하나:
    yt    — YouTube 영상 번호. yt-dlp(yt-tools와 같은 것)로 가장 좋은 소리만. from/to(초)로 앞뒤를 자를 수 있다.
    local — ~/Music/Album 아래 파일(tools/album/fetch.py가 받고 정식 태그를 붙인 앨범). 경로는 Album 기준.
- 표지: art(Album 기준 그림 경로) 또는 art_url(iTunes 그림 주소) → 1200 px JPEG → 암호문(언제나 web/music/p).
- 음량: 곡마다 EBU R128로 재서 −20 LUFS(기본 곡과 같음), 최대치 −1 dBFS 이하. AAC 112 kbps m4a.
- 암호: 비밀번호는 General Assistant와 같다(../general_assistant/_secret/password.txt, 출력·업로드 금지).
  열쇠 = PBKDF2-SHA256(비밀번호, salt, 310000회) → AES-256-GCM. salt는 _secret/salt.txt(공개해도 되는 값, k.json에 실림).
  같은 내용이면 같은 암호문(iv = HMAC(열쇠, 평문) 앞 12바이트) → 다시 돌려도 바뀐 곡만 새 파일이 된다(저장소가 불지 않게).
- 저장소 나누기(shard): GitHub Pages는 사이트마다 1 GB라 곡 암호문을 세 곳에 나눠 둔다.
    0 = 이 저장소 web/music/p (사이트 /music/music/p/), 1 = ../music-p1 (사이트 /music-p1/), 2 = ../music-p2 (/music-p2/).
  곡이 처음 만들어질 때 자리가 남은 가장 앞 저장소에 놓고 songs.json에 "shard"로 적어 둔다(다시 돌려도 안 옮겨 다님).
- 결과: web/music/p/k.json(salt·반복 수), c.bin(곡 목록 JSON gzip 암호문), <열쇠로 만든 이름>.bin(곡·표지 암호문).
  파일 이름도 열쇠로 만들어 곡 제목·영상 번호가 드러나지 않는다.
"""
from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import hmac
import io
import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

from cuts import measure

ROOT = Path(__file__).resolve().parent.parent
PRIV = ROOT / "private"
SONGS = PRIV / "songs.json"
CACHE = PRIV / ".cache"
BUILD = PRIV / ".build"
ARTS = PRIV / ".art"
ALBUM_ROOT = Path.home() / "Music" / "Album"
SHARDS = [ROOT / "web" / "music" / "p", ROOT.parent / "music-p1", ROOT.parent / "music-p2"]
# 저장소마다 내 곡 몫(MB). 0번은 기본 곡(약 565 MB)과 같은 사이트라 작게.
SHARD_MB = [300, 600, 950]
PWFILE = ROOT.parent / "general_assistant" / "_secret" / "password.txt"
SALTFILE = ROOT / "_secret" / "salt.txt"
ITER = 310000
TARGET_LUFS = -20.0
CEILING_DB = -1.0
BITRATE = "112k"
ART_PX = 1200  # 모던 표지가 화면에서 약 500 px → 레티나(2배)에서도 선명하게


def ffmpeg() -> str:
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def loudness(path: Path, extra: list[str]) -> tuple[float, float]:
    r = subprocess.run([ffmpeg(), "-hide_banner", "-nostats", *extra, "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    txt = r.stderr
    summ = txt[txt.rfind("Summary:"):]
    i = float(re.search(r"I:\s+(-?[\d.]+) LUFS", summ).group(1))
    m = re.search(r"Peak:\s+(-?[\d.]+) dBFS", summ)
    peak = float(m.group(1)) if m else 0.0
    return i, peak


def duration(path: Path) -> float:
    r = subprocess.run([ffmpeg(), "-hide_banner", "-i", str(path)], capture_output=True, text=True, encoding="utf-8", errors="replace")
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", r.stderr)
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)) if m else 0.0


def download(yt: str) -> tuple[Path, dict]:
    CACHE.mkdir(parents=True, exist_ok=True)
    have = [p for p in CACHE.glob(f"{yt}.*") if p.suffix not in (".json", ".part")]
    info_f = CACHE / f"{yt}.json"
    if have and info_f.exists():
        return have[0], json.loads(info_f.read_text(encoding="utf-8"))
    cmd = [sys.executable, "-m", "yt_dlp", "-f", "bestaudio", "--no-playlist", "--ffmpeg-location", ffmpeg(), "--js-runtimes", "node",
           "-o", str(CACHE / f"{yt}.%(ext)s"), "--print-to-file", "%(.{id,title,channel,uploader,duration,upload_date})j", str(info_f),
           "--no-simulate", "-q", "--no-warnings", f"https://www.youtube.com/watch?v={yt}"]
    subprocess.run(cmd, check=True)
    have = [p for p in CACHE.glob(f"{yt}.*") if p.suffix not in (".json", ".part")]
    return have[0], json.loads(info_f.read_text(encoding="utf-8"))


def key_material() -> tuple[bytes, bytes]:
    pw = PWFILE.read_text(encoding="utf-8").strip()
    if len(pw) < 8:
        sys.exit("비밀번호가 너무 짧습니다.")
    if SALTFILE.exists():
        salt = base64.b64decode(SALTFILE.read_text(encoding="utf-8").strip())
    else:
        salt = os.urandom(16)
        SALTFILE.parent.mkdir(parents=True, exist_ok=True)
        SALTFILE.write_text(base64.b64encode(salt).decode(), encoding="utf-8")
    return hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, ITER, 32), salt


def seal(key: bytes, data: bytes) -> bytes:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    iv = hmac.new(key, data, hashlib.sha256).digest()[:12]
    return iv + AESGCM(key).encrypt(iv, data, None)


def write_if_changed(p: Path, data: bytes) -> bool:
    if p.exists() and p.read_bytes() == data:
        return False
    p.write_bytes(data)
    return True


def track_id(s: dict) -> str:
    if s.get("id"):
        return s["id"]
    if s.get("local"):
        return "a-" + hashlib.sha256(s["local"].replace("\\", "/").encode("utf-8")).hexdigest()[:16]
    return s["yt"] + (f"-{s['from']}" if s.get("from") else "")


def encode(s: dict, out: Path) -> str:
    """원본 → 음량 맞춘 m4a. 출처 설명을 돌려준다."""
    cut = []
    if s.get("local"):
        src, note = ALBUM_ROOT / s["local"], "Album"
        if not src.exists():
            raise FileNotFoundError(src)
    else:
        src, info = download(s["yt"])
        note = info.get("channel") or info.get("uploader") or ""
        if s.get("from"):
            cut += ["-ss", str(s["from"])]
        if s.get("to"):
            cut += ["-to", str(s["to"])]
    lufs, peak = loudness(src, cut)
    gain = min(TARGET_LUFS - lufs, CEILING_DB - peak)
    subprocess.run([ffmpeg(), "-v", "error", "-y", *cut, "-i", str(src), "-vn", "-map_metadata", "-1",
                    "-af", f"volume={gain:.2f}dB", "-ac", "2", "-ar", "44100", "-c:a", "aac", "-b:a", BITRATE,
                    "-movflags", "+faststart", "-fflags", "+bitexact", "-flags:a", "+bitexact", str(out)], check=True)
    return f"{note} · {lufs:.1f} LUFS → {gain:+.1f} dB"


def art_bytes(s: dict) -> tuple[str, bytes] | None:
    """표지 그림(ART_PX JPEG). 같은 앨범은 같은 그림 하나."""
    from PIL import Image
    src = s.get("art") or s.get("art_url")
    if not src:
        return None
    ARTS.mkdir(parents=True, exist_ok=True)
    akey = hashlib.sha256(src.replace("\\", "/").encode("utf-8")).hexdigest()[:16]
    out = ARTS / f"{akey}-{ART_PX}.jpg"
    if not out.exists():
        if s.get("art"):
            raw = (ALBUM_ROOT / s["art"]).read_bytes()
        else:
            raw = urllib.request.urlopen(urllib.request.Request(s["art_url"], headers={"User-Agent": "Mozilla/5.0"}), timeout=60).read()
        im = Image.open(io.BytesIO(raw)).convert("RGB")
        im.thumbnail((ART_PX, ART_PX), Image.LANCZOS)
        b = io.BytesIO()
        im.save(b, "JPEG", quality=90, optimize=True, progressive=True)
        out.write_bytes(b.getvalue())
    return akey, out.read_bytes()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="받지 않고 이미 만든 것만으로 목록을 쓴다")
    args = ap.parse_args()
    doc = json.loads(SONGS.read_text(encoding="utf-8"))
    songs = doc["tracks"]
    tids = [track_id(s) for s in songs]
    dup = {x for x in tids if tids.count(x) > 1}
    if dup:
        sys.exit(f"같은 곡이 두 번: {dup}")
    key, salt = key_material()
    BUILD.mkdir(parents=True, exist_ok=True)
    for d in SHARDS:
        d.mkdir(parents=True, exist_ok=True)
    used = [set() for _ in SHARDS]
    size = [0] * len(SHARDS)
    # 이미 자리가 정해진 곡의 크기부터 센다(새 곡을 어디에 둘지 정하려고)
    for s, tid in zip(songs, tids):
        out = BUILD / f"{tid}.m4a"
        if "shard" in s and out.exists():
            size[s["shard"]] += out.stat().st_size + 28
    tracks, total, changed_songs = [], 0, False
    arts_done = {}
    # 소리가 시작하고 끝나는 자리(곡 사이 빈 시간 없애기): 한 번 잰 것은 .build/cuts.json에 둔다
    cut_file = BUILD / "cuts.json"
    cut = json.loads(cut_file.read_text(encoding="utf-8")) if cut_file.exists() else {}
    for n, (s, tid) in enumerate(zip(songs, tids)):
        out = BUILD / f"{tid}.m4a"
        if not out.exists():
            if args.check:
                print(f"  (아직 없음) {s['title']}")
                continue
            try:
                note = encode(s, out)
            except (subprocess.CalledProcessError, FileNotFoundError) as e:
                print(f"  만들지 못함(건너뜀): {s['title']} — {e}")
                continue
            print(f"  {s.get('artist', '')} — {s['title']} · {note}")
        if tid not in cut:
            cut[tid] = measure(out)
        nbytes = out.stat().st_size + 28
        if "shard" not in s:
            s["shard"] = next(i for i, mb in enumerate(SHARD_MB) if (size[i] + nbytes) / 1e6 <= mb or i == len(SHARDS) - 1)
            size[s["shard"]] += nbytes
            changed_songs = True
        sh = s["shard"]
        name = hmac.new(key, ("file:" + tid).encode(), hashlib.sha256).hexdigest()[:20] + ".bin"
        data = seal(key, out.read_bytes())
        write_if_changed(SHARDS[sh] / name, data)
        used[sh].add(name)
        total += len(data)
        art_name = None
        a = art_bytes(s)
        if a:
            akey, abytes = a
            art_name = hmac.new(key, ("art:" + akey).encode(), hashlib.sha256).hexdigest()[:20] + ".bin"
            if art_name not in arts_done:
                arts_done[art_name] = seal(key, abytes)
                write_if_changed(SHARDS[0] / art_name, arts_done[art_name])
            used[0].add(art_name)
        tracks.append({
            "id": hashlib.sha256(tid.encode()).hexdigest()[:12], "file": name, "shard": sh, "art": art_name, "title": s["title"],
            "composer": s.get("artist", ""), "performer": s.get("performer", ""), "album": s.get("album", ""),
            "albumArtist": s.get("albumartist", s.get("artist", "")), "disc": s.get("disc"), "trackNo": s.get("no") or 0,
            "genre": s.get("genre", ""), "songwriter": s.get("composer", ""),
            "category": s["category"], "year": s.get("year"), "duration": round(duration(out), 2), "cut": cut[tid], "order": n,
            "note": s.get("note", ""), "yt": s.get("yt"), "group": s.get("group", ""),
        })
    cut_file.write_text(json.dumps(cut), encoding="utf-8")
    if changed_songs:
        SONGS.write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding="utf-8")
    cat = seal(key, gzip.compress(json.dumps({"tracks": tracks, "playlists": doc.get("playlists", [])}, ensure_ascii=False).encode(), mtime=0))
    write_if_changed(SHARDS[0] / "c.bin", cat)
    write_if_changed(SHARDS[0] / "k.json", json.dumps({"salt": base64.b64encode(salt).decode(), "iter": ITER}).encode())
    for i, d in enumerate(SHARDS):  # 목록에서 뺀 곡
        for p in d.glob("*.bin"):
            if p.name not in ("c.bin", "s.bin") and p.name not in used[i]:  # s.bin = 순공 기록(study), 이 도구의 것이 아니다
                p.unlink()
                print(f"  지움 {d.name}/{p.name}")
    for i, d in enumerate(SHARDS):
        mb = sum(p.stat().st_size for p in d.glob("*.bin")) / 1e6
        print(f"  저장소 {i} ({d.name}): {mb:.0f} MB / 몫 {SHARD_MB[i]} MB")
    print(f"내 곡 {len(tracks)}개 · {total / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
