"""내 곡(저작권 있는 곡, 나만 듣는 것) 만들기: private/songs.json → web/music/p/ (암호문만)

    .venv\\Scripts\\python.exe tools\\build_private.py              # 새 곡만 받고 변환, 목록·암호문 다시 씀
    .venv\\Scripts\\python.exe tools\\build_private.py --check      # 받기 없이 목록·크기만 확인

- 곡 목록 private/songs.json, 받은 원본 private/.cache/, 변환본 private/.build/ — 모두 git 제외(저장소에 평문이 올라가지 않게).
- 받기: yt-dlp(yt-tools와 같은 것)로 YouTube 영상의 가장 좋은 소리만. 곡마다 from/to(초)로 앞뒤를 자를 수 있다.
- 음량: 곡마다 EBU R128로 재서 −20 LUFS(기본 곡과 같음), 최대치 −1 dBFS 이하. AAC 112 kbps m4a.
- 암호: 비밀번호는 General Assistant와 같다(../general_assistant/_secret/password.txt, 출력·업로드 금지).
  열쇠 = PBKDF2-SHA256(비밀번호, salt, 310000회) → AES-256-GCM. salt는 _secret/salt.txt(공개해도 되는 값, k.json에 실림).
  같은 내용이면 같은 암호문(iv = HMAC(열쇠, 평문) 앞 12바이트) → 다시 돌려도 바뀐 곡만 새 파일이 된다(저장소가 불지 않게).
- 결과: web/music/p/k.json(salt·반복 수), c.bin(곡 목록 JSON gzip 암호문), <열쇠로 만든 이름>.bin(곡 암호문).
  파일 이름도 열쇠로 만들어 곡 제목·영상 번호가 드러나지 않는다.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import hmac
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PRIV = ROOT / "private"
SONGS = PRIV / "songs.json"
CACHE = PRIV / ".cache"
BUILD = PRIV / ".build"
OUT = ROOT / "web" / "music" / "p"
PWFILE = ROOT.parent / "general_assistant" / "_secret" / "password.txt"
SALTFILE = ROOT / "_secret" / "salt.txt"
ITER = 310000
TARGET_LUFS = -20.0
CEILING_DB = -1.0
BITRATE = "112k"
BUDGET_MB = 400  # Pages 1 GB 중 기본 곡(약 575 MB)을 뺀 몫


def ffmpeg() -> str:
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def loudness(path: Path, extra: list[str]) -> tuple[float, float, float]:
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
    cmd = [sys.executable, "-m", "yt_dlp", "-f", "bestaudio", "--no-playlist", "--ffmpeg-location", ffmpeg(),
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
        salt = __import__("base64").b64decode(SALTFILE.read_text(encoding="utf-8").strip())
    else:
        salt = os.urandom(16)
        SALTFILE.parent.mkdir(parents=True, exist_ok=True)
        SALTFILE.write_text(__import__("base64").b64encode(salt).decode(), encoding="utf-8")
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


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="받지 않고 이미 만든 것만으로 목록을 쓴다")
    args = ap.parse_args()
    songs = json.loads(SONGS.read_text(encoding="utf-8"))["tracks"]
    ids = [s["yt"] for s in songs]
    dup = {x for x in ids if ids.count(x) > 1 and not any(s.get("from") for s in songs if s["yt"] == x)}
    if dup:
        sys.exit(f"같은 영상이 두 번: {dup}")
    key, salt = key_material()
    BUILD.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    tracks, used, total = [], set(), 0
    for n, s in enumerate(songs):
        tid = s.get("id") or s["yt"] + (f"-{s['from']}" if s.get("from") else "")
        out = BUILD / f"{tid}.m4a"
        if not out.exists():
            if args.check:
                print(f"  (아직 없음) {s['title']}")
                continue
            try:
                src, info = download(s["yt"])
            except subprocess.CalledProcessError:
                print(f"  받지 못함(건너뜀): {s['title']} — 다른 영상으로 바꾸십시오")
                continue
            cut = []
            if s.get("from"):
                cut += ["-ss", str(s["from"])]
            if s.get("to"):
                cut += ["-to", str(s["to"])]
            lufs, peak = loudness(src, cut)
            gain = min(TARGET_LUFS - lufs, CEILING_DB - peak)
            subprocess.run([ffmpeg(), "-v", "error", "-y", *cut, "-i", str(src), "-vn", "-map_metadata", "-1",
                            "-af", f"volume={gain:.2f}dB", "-ac", "2", "-ar", "44100", "-c:a", "aac", "-b:a", BITRATE,
                            "-movflags", "+faststart", "-fflags", "+bitexact", "-flags:a", "+bitexact", str(out)], check=True)
            print(f"  {s['title']} — {info.get('channel') or info.get('uploader')} · {lufs:.1f} LUFS → {gain:+.1f} dB")
        name = hmac.new(key, ("file:" + tid).encode(), hashlib.sha256).hexdigest()[:20] + ".bin"
        data = seal(key, out.read_bytes())
        write_if_changed(OUT / name, data)
        used.add(name)
        total += len(data)
        tracks.append({
            "id": hashlib.sha256(tid.encode()).hexdigest()[:12], "file": name, "title": s["title"],
            "composer": s.get("artist", ""), "performer": s.get("performer", ""), "album": s.get("album", ""),
            "category": s["category"], "year": s.get("year"), "duration": round(duration(out), 2), "order": n,
            "note": s.get("note", ""), "yt": s["yt"],
        })
    cat = seal(key, gzip.compress(json.dumps({"tracks": tracks}, ensure_ascii=False).encode(), mtime=0))
    write_if_changed(OUT / "c.bin", cat)
    write_if_changed(OUT / "k.json", json.dumps({"salt": __import__("base64").b64encode(salt).decode(), "iter": ITER}).encode())
    for p in OUT.glob("*.bin"):  # 목록에서 뺀 곡
        if p.name != "c.bin" and p.name not in used:
            p.unlink()
            print(f"  지움 {p.name}")
    mb = total / 1e6
    print(f"내 곡 {len(tracks)}개 · {mb:.0f} MB (몫 {BUDGET_MB} MB)")
    if mb > BUDGET_MB:
        print("주의: 몫을 넘었습니다 — Pages 한도(1 GB)를 확인하십시오.")


if __name__ == "__main__":
    main()
