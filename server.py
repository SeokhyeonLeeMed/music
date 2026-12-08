"""공부용 음악 플레이어 — 로컬 서버.

    python server.py               # 서버 + Chrome 앱 창(창을 닫으면 서버도 끝남)
    python server.py --no-browser  # 서버만(개발·시험용, 끝내려면 Ctrl+C)

127.0.0.1에만 열린다. 보관함 폴더의 음악 파일을 읽어 목록을 주고, 파일을 Range 요청으로 흘려 주고,
플레이리스트·설정(data/state.json)을 저장한다. 화면은 web/ 폴더의 정적 파일이다.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import logging
import mimetypes
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP_ID = "study-player"
ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
DATA = Path(os.environ.get("STUDY_PLAYER_DATA") or ROOT / "data")  # 시험할 때는 다른 폴더를 쓴다
CONFIG_FILE = DATA / "config.json"
STATE_FILE = DATA / "state.json"
CACHE_FILE = DATA / "library_cache.json"
AUDIO_EXT = {".mp3", ".m4a", ".aac", ".flac", ".ogg", ".oga", ".opus", ".wav", ".webm"}
DEFAULT_PORT = 47821  # 흔한 8000번대는 다른 도구와 겹친다

DATA.mkdir(exist_ok=True)
logging.basicConfig(filename=DATA / "server.log", level=logging.INFO, encoding="utf-8",
                    format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger(APP_ID)

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("audio/mpeg", ".mp3")
mimetypes.add_type("audio/mp4", ".m4a")
mimetypes.add_type("audio/flac", ".flac")
mimetypes.add_type("audio/ogg", ".opus")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/manifest+json", ".webmanifest")


# ───────────────────────── 설정 ─────────────────────────

def default_config() -> dict:
    music = Path.home() / "Music" / "공부용"
    return {"libraryFolders": [str(music)], "importFolder": str(music / "가져온 곡")}


def load_config() -> dict:
    cfg = default_config()
    if CONFIG_FILE.exists():
        try:
            cfg.update(json.loads(CONFIG_FILE.read_text(encoding="utf-8")))
        except Exception:
            log.exception("config.json을 읽지 못함 — 기본값 사용")
    return cfg


def save_json(path: Path, obj) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")
    if path.exists():
        shutil.copyfile(path, path.with_suffix(path.suffix + ".bak"))
    os.replace(tmp, path)


# ───────────────────────── 보관함 ─────────────────────────

def track_id(path: Path) -> str:
    return hashlib.sha1(os.path.normcase(str(path.resolve())).encode("utf-8")).hexdigest()[:16]


def _first(tags, *keys) -> str:
    for k in keys:
        if tags is None:
            return ""
        v = tags.get(k)
        if v is None:
            continue
        text = getattr(v, "text", v)
        if isinstance(text, (list, tuple)):
            text = text[0] if text else ""
        text = str(text).strip()
        if text:
            return text
    return ""


def read_meta(path: Path) -> dict:
    """mutagen으로 태그·길이를 읽는다. 태그가 없으면 파일 이름에서 짐작한다."""
    import mutagen
    from mutagen.id3 import ID3

    meta = {"title": "", "composer": "", "artist": "", "performer": "", "album": "",
            "trackNo": 0, "duration": 0.0, "hasArt": False, "category": ""}
    try:
        f = mutagen.File(path)
    except Exception:
        f = None
    if f is not None:
        meta["duration"] = round(float(getattr(f.info, "length", 0) or 0), 3)
        tags = f.tags
        if isinstance(tags, ID3):
            meta["title"] = _first(tags, "TIT2")
            meta["composer"] = _first(tags, "TCOM")
            meta["artist"] = _first(tags, "TPE1")
            meta["album"] = _first(tags, "TALB")
            meta["performer"] = _first(tags, "TXXX:PERFORMER", "TPE3")
            meta["category"] = _first(tags, "TXXX:CATEGORY").lower()
            trk = _first(tags, "TRCK")
            meta["hasArt"] = bool(tags.getall("APIC"))
        elif tags is not None:  # flac/ogg/mp4 — vorbis 형식이나 mp4 원자
            meta["title"] = _first(tags, "title", "\xa9nam")
            meta["composer"] = _first(tags, "composer", "\xa9wrt")
            meta["artist"] = _first(tags, "artist", "\xa9ART")
            meta["album"] = _first(tags, "album", "\xa9alb")
            meta["performer"] = _first(tags, "performer")
            meta["category"] = _first(tags, "category").lower()
            trk = _first(tags, "tracknumber")
            if not trk and "trkn" in tags:
                trk = str(tags["trkn"][0][0])
            meta["hasArt"] = bool(getattr(f, "pictures", None)) or "covr" in tags
        else:
            trk = ""
        m = re.match(r"\d+", trk or "")
        meta["trackNo"] = int(m.group()) if m else 0
    stem = path.stem
    if not meta["title"]:
        m = re.match(r"^(\d{1,3})[\s._-]+(.*)$", stem)
        if m:
            meta["trackNo"] = meta["trackNo"] or int(m.group(1))
            stem = m.group(2)
        if " - " in stem and not meta["composer"]:
            meta["composer"], _, stem = stem.partition(" - ")
        meta["title"] = stem
    if not meta["album"]:
        meta["album"] = path.parent.name
    meta["category"] = meta["category"] or "other"
    return meta


class Library:
    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.lock = threading.Lock()
        self.tracks: dict[str, dict] = {}
        self.paths: dict[str, Path] = {}
        self.cache: dict[str, dict] = {}
        if CACHE_FILE.exists():
            try:
                self.cache = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
            except Exception:
                self.cache = {}

    def folders(self) -> list[Path]:
        out = []
        for f in self.cfg.get("libraryFolders", []):
            p = Path(os.path.expandvars(os.path.expanduser(f)))
            out.append(p)
        imp = Path(self.cfg["importFolder"])
        if not any(_is_within(imp, p) for p in out):
            out.append(imp)
        return out

    def scan(self) -> None:
        t0 = time.time()
        found: dict[str, Path] = {}
        hidden: set[str] = set()
        for root in self.folders():
            if not root.is_dir():
                continue
            for dirpath, dirnames, filenames in os.walk(root):
                dirnames[:] = [d for d in dirnames if not d.startswith((".", "_"))]
                if "_source.json" in filenames:  # split_mix.py가 만든 폴더: 원본 믹스는 숨긴다
                    try:
                        src = json.loads((Path(dirpath) / "_source.json").read_text(encoding="utf-8"))
                        hidden.add(os.path.normcase(str(Path(src["sourceAudio"]).resolve())))
                    except Exception:
                        log.exception("_source.json 읽기 실패: %s", dirpath)
                for name in filenames:
                    p = Path(dirpath) / name
                    if p.suffix.lower() in AUDIO_EXT:
                        found[os.path.normcase(str(p.resolve()))] = p
        tracks, paths, cache = {}, {}, {}
        now = time.time()
        for key, p in found.items():
            if key in hidden:
                continue
            try:
                st = p.stat()
            except OSError:
                continue
            c = self.cache.get(key)
            if not c or c.get("mtime") != st.st_mtime or c.get("size") != st.st_size or "category" not in c:
                c = {"mtime": st.st_mtime, "size": st.st_size, "added": (c or {}).get("added", now),
                     **read_meta(p)}
            cache[key] = c
            tid = track_id(p)
            tracks[tid] = track_record(p, c)
            paths[tid] = p
        with self.lock:
            self.tracks, self.paths, self.cache = tracks, paths, cache
        save_json(CACHE_FILE, cache)
        log.info("보관함 스캔: %d곡, %.2f초", len(tracks), time.time() - t0)

    def as_json(self) -> dict:
        with self.lock:
            items = sorted(self.tracks.values(),
                           key=lambda t: (t["album"].lower(), t["trackNo"] or 9999, t["title"].lower()))
        return {"tracks": items, "folders": [str(p) for p in self.folders()],
                "configFolders": self.cfg.get("libraryFolders", []), "importFolder": self.cfg["importFolder"]}

    def path(self, tid: str) -> Path | None:
        with self.lock:
            return self.paths.get(tid)

    def refresh_one(self, p: Path) -> dict:
        key = os.path.normcase(str(p.resolve()))
        st = p.stat()
        meta = read_meta(p)
        with self.lock:
            old = self.cache.get(key, {})
            self.cache[key] = {"mtime": st.st_mtime, "size": st.st_size, "added": old.get("added", time.time()),
                               **meta}
            c = self.cache[key]
            tid = track_id(p)
            self.tracks[tid] = track_record(p, c)
            self.paths[tid] = p
            snapshot = dict(self.cache)
        save_json(CACHE_FILE, snapshot)
        return self.tracks[tid]


TRACK_FIELDS = ("title", "composer", "artist", "performer", "album", "trackNo", "duration", "hasArt", "size", "added", "category")


def track_record(p: Path, c: dict) -> dict:
    return {"id": track_id(p), "path": str(p), "folder": p.parent.name, "ext": p.suffix.lower()[1:], "source": "local",
            **{k: c.get(k, "" if k == "category" else 0) for k in TRACK_FIELDS}}


def _is_within(child: Path, parent: Path) -> bool:
    try:
        child.resolve().relative_to(parent.resolve())
        return True
    except ValueError:
        return False


def write_tags(p: Path, fields: dict) -> None:
    """곡 정보 편집: 제목·작곡가·연주자·앨범을 파일 태그에 쓴다."""
    import mutagen
    from mutagen.id3 import ID3, ID3NoHeaderError, TIT2, TPE1, TCOM, TALB, TXXX

    if p.suffix.lower() == ".mp3":
        try:
            tags = ID3(p)
        except ID3NoHeaderError:
            tags = ID3()
        if "title" in fields:
            tags.setall("TIT2", [TIT2(encoding=3, text=fields["title"])])
        if "composer" in fields:
            tags.setall("TCOM", [TCOM(encoding=3, text=fields["composer"])])
            tags.setall("TPE1", [TPE1(encoding=3, text=fields["composer"])])
        if "album" in fields:
            tags.setall("TALB", [TALB(encoding=3, text=fields["album"])])
        for key, desc in (("performer", "PERFORMER"), ("category", "CATEGORY")):
            if key in fields:
                tags.delall(f"TXXX:{desc}")
                if fields[key]:
                    tags.add(TXXX(encoding=3, desc=desc, text=fields[key]))
        tags.save(p, v2_version=3)
        return
    f = mutagen.File(p, easy=True)
    if f is None:
        raise ValueError("태그를 쓸 수 없는 형식")
    if f.tags is None:
        f.add_tags()
    for k in ("title", "composer", "album", "performer", "category"):
        if k in fields:
            try:
                f.tags[k] = fields[k]
            except Exception:
                pass
    if "composer" in fields:
        f.tags["artist"] = fields["composer"]
    f.save()


def embedded_art(p: Path) -> tuple[bytes, str] | None:
    import mutagen
    try:
        f = mutagen.File(p)
    except Exception:
        return None
    if f is None or f.tags is None:
        return None
    if hasattr(f.tags, "getall"):
        pics = f.tags.getall("APIC")
        if pics:
            return pics[0].data, pics[0].mime or "image/jpeg"
    if getattr(f, "pictures", None):
        return f.pictures[0].data, f.pictures[0].mime
    if "covr" in f.tags:
        return bytes(f.tags["covr"][0]), "image/jpeg"
    return None


# ───────────────────────── 폴더 고르기(윈도 대화상자) ─────────────────────────

def pick_folder(initial: str) -> str:
    base = Path(sys.base_prefix)  # venv에서는 Tcl/Tk 경로를 못 찾는 경우가 있다
    for env, sub in (("TCL_LIBRARY", "tcl/tcl8.6"), ("TK_LIBRARY", "tcl/tk8.6")):
        if not os.environ.get(env) and (base / sub).exists():
            os.environ[env] = str(base / sub)
    import tkinter
    from tkinter import filedialog
    root = tkinter.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    try:
        return filedialog.askdirectory(parent=root, initialdir=initial, title="보관함에 넣을 폴더") or ""
    finally:
        root.destroy()


# ───────────────────────── HTTP ─────────────────────────

class App:
    def __init__(self, port: int):
        self.port = port
        self.cfg = load_config()
        self.lib = Library(self.cfg)
        self.lib.scan()
        self.last_beat = time.time()
        self.state_lock = threading.Lock()

    def save_config(self) -> None:
        save_json(CONFIG_FILE, self.cfg)


class Handler(BaseHTTPRequestHandler):
    app: App
    server_version = "StudyPlayer/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # 요청마다 남기면 너무 많다
        pass

    # ── 보조 ──
    def _host_ok(self) -> bool:
        host = (self.headers.get("Host") or "").split(":")[0]
        return host in ("127.0.0.1", "localhost")

    def _send(self, code: int, body: bytes = b"", ctype: str = "application/json; charset=utf-8",
              extra: dict | None = None) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, obj, code: int = 200) -> None:
        self._send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"))

    def _err(self, code: int, msg: str) -> None:
        self._json({"error": msg}, code)

    def _body(self) -> bytes:
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def _mutating_ok(self) -> bool:
        # 다른 사이트가 이 서버에 요청을 보내지 못하게: 사용자 정의 헤더는 교차 출처에서 붙일 수 없다
        return self._host_ok() and self.headers.get("X-Study-Player") == "1"

    # ── 라우팅 ──
    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self._host_ok():
            return self._err(403, "host")
        url = urllib.parse.urlsplit(self.path)
        path = urllib.parse.unquote(url.path)
        a = self.app
        if path == "/api/ping":
            return self._json({"app": APP_ID})
        if path == "/api/library":
            return self._json(a.lib.as_json())
        if path == "/api/state":
            with a.state_lock:
                st = json.loads(STATE_FILE.read_text(encoding="utf-8")) if STATE_FILE.exists() else {}
            return self._json(st)
        if path.startswith("/audio/"):
            p = a.lib.path(path[7:])
            return self._file(p, ranged=True) if p else self._err(404, "곡 없음")
        if path.startswith("/art/"):
            p = a.lib.path(path[5:])
            art = embedded_art(p) if p else None
            return self._send(200, art[0], art[1], {"Cache-Control": "max-age=3600"}) if art else self._err(404, "그림 없음")
        # 내 곡 보조 저장소(사이트에서는 /music-p1/ 같은 형제 Pages 사이트, 여기서는 형제 폴더)
        m = re.match(r"^/(music-p\d+)/([0-9a-f]{20}\.bin)$", path)
        if m:
            target = (ROOT.parent / m.group(1) / m.group(2)).resolve()
            return self._file(target, ranged=False) if target.is_file() else self._err(404, "없음")
        # 정적 파일
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        target = (WEB / rel).resolve()
        if not _is_within(target, WEB) or not target.is_file():
            return self._err(404, "없음")
        return self._file(target, ranged=target.suffix.lower() in AUDIO_EXT)  # 기본 곡(web/music)도 탐색되게

    def do_PUT(self):
        if not self._mutating_ok():
            return self._err(403, "forbidden")
        if urllib.parse.urlsplit(self.path).path == "/api/state":
            try:
                st = json.loads(self._body() or b"{}")
            except json.JSONDecodeError:
                return self._err(400, "JSON 아님")
            with self.app.state_lock:
                save_json(STATE_FILE, st)
            return self._json({"ok": True})
        return self._err(404, "없음")

    def do_PATCH(self):
        if not self._mutating_ok():
            return self._err(403, "forbidden")
        path = urllib.parse.urlsplit(self.path).path
        if path.startswith("/api/track/"):
            p = self.app.lib.path(path[11:])
            if not p:
                return self._err(404, "곡 없음")
            fields = {k: str(v).strip() for k, v in json.loads(self._body() or b"{}").items()
                      if k in ("title", "composer", "performer", "album", "category")}
            try:
                write_tags(p, fields)
            except Exception as e:
                log.exception("태그 쓰기 실패")
                return self._err(500, f"태그를 쓰지 못했습니다: {e}")
            return self._json(self.app.lib.refresh_one(p))
        return self._err(404, "없음")

    def do_POST(self):
        if not self._mutating_ok():
            return self._err(403, "forbidden")
        url = urllib.parse.urlsplit(self.path)
        path = url.path
        a = self.app
        if path == "/api/heartbeat":
            a.last_beat = time.time()
            return self._json({"ok": True})
        if path == "/api/rescan":
            a.lib.scan()
            return self._json(a.lib.as_json())
        if path == "/api/import":
            name = urllib.parse.parse_qs(url.query).get("name", [""])[0]
            name = Path(name).name
            if Path(name).suffix.lower() not in AUDIO_EXT:
                return self._err(400, "음악 파일이 아닙니다")
            dest_dir = Path(a.cfg["importFolder"])
            dest_dir.mkdir(parents=True, exist_ok=True)
            dest = dest_dir / name
            k = 2
            while dest.exists():
                dest = dest_dir / f"{Path(name).stem} ({k}){Path(name).suffix}"
                k += 1
            n = int(self.headers.get("Content-Length") or 0)
            with open(dest, "wb") as out:
                left = n
                while left > 0:
                    chunk = self.rfile.read(min(left, 1 << 20))
                    if not chunk:
                        break
                    out.write(chunk)
                    left -= len(chunk)
            return self._json(a.lib.refresh_one(dest))
        if path == "/api/folders":
            body = json.loads(self._body() or b"{}")
            folders = list(a.cfg.get("libraryFolders", []))
            p = str(body.get("path", "")).strip()
            if body.get("action") == "add":
                if not p or not Path(p).is_dir():
                    return self._err(400, "폴더가 없습니다")
                if p not in folders:
                    folders.append(p)
            elif body.get("action") == "remove":
                folders = [f for f in folders if f != p]
            a.cfg["libraryFolders"] = folders
            a.save_config()
            a.lib.scan()
            return self._json(a.lib.as_json())
        if path == "/api/pick-folder":
            try:
                chosen = pick_folder(str(Path.home() / "Music"))
            except Exception as e:
                log.exception("폴더 대화상자 실패")
                return self._err(500, f"폴더 대화상자를 열지 못했습니다: {e}")
            return self._json({"path": chosen})
        if path.startswith("/api/reveal/"):
            p = a.lib.path(path[12:])
            if p and sys.platform == "win32":
                subprocess.Popen(["explorer", "/select,", str(p)])
            return self._json({"ok": bool(p)})
        if path == "/api/quit":
            self._json({"ok": True})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        return self._err(404, "없음")

    # ── 파일 전송(Range 지원: 오디오 탐색에 필요) ──
    def _file(self, p: Path, ranged: bool) -> None:
        try:
            size = p.stat().st_size
            fh = open(p, "rb")
        except OSError:
            return self._err(404, "파일을 열 수 없음")
        ctype = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype.endswith(("javascript", "json", "svg+xml")):
            ctype += "; charset=utf-8"
        start, end = 0, size - 1
        rng = self.headers.get("Range") if ranged else None
        code = 200
        if rng:
            m = re.match(r"bytes=(\d*)-(\d*)", rng)
            if m:
                if m.group(1):
                    start = int(m.group(1))
                    if m.group(2):
                        end = min(int(m.group(2)), size - 1)
                elif m.group(2):
                    start = max(0, size - int(m.group(2)))
                if start > end or start >= size:
                    fh.close()
                    return self._send(416, b"", ctype, {"Content-Range": f"bytes */{size}"})
                code = 206
        length = end - start + 1
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-cache")
        if code == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        if self.command == "HEAD":
            fh.close()
            return
        try:
            with fh:
                fh.seek(start)
                left = length
                while left > 0:
                    chunk = fh.read(min(left, 256 * 1024))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            pass  # 탐색하면 브라우저가 이전 요청을 끊는다 — 정상


# ───────────────────────── 실행 ─────────────────────────

def ours(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/ping", timeout=0.8) as r:
            return json.loads(r.read()).get("app") == APP_ID
    except Exception:
        return False


def free(port: int) -> bool:
    with socket.socket() as s:
        try:
            s.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def find_browser() -> str | None:
    cands = [
        os.path.expandvars(r"%ProgramFiles%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%LocalAppData%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"),
        os.path.expandvars(r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"),
    ]
    return next((c for c in cands if os.path.isfile(c)), None)


def open_window(url: str) -> subprocess.Popen | None:
    exe = find_browser()
    if not exe:
        import webbrowser
        webbrowser.open(url)
        return None
    args = [exe, f"--app={url}", f"--user-data-dir={DATA / 'browser-profile'}", "--window-size=1320,860",
            "--autoplay-policy=no-user-gesture-required", "--no-first-run", "--no-default-browser-check",
            "--disable-features=Translate,MediaRouter", "--disable-background-mode"]
    return subprocess.Popen(args)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=DEFAULT_PORT)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()

    port = args.port
    if ours(port):  # 이미 켜져 있으면 창만 하나 더 연다
        if not args.no_browser:
            open_window(f"http://127.0.0.1:{port}/")
        return
    while not free(port):
        port += 1

    app = App(port)
    Handler.app = app
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    httpd.daemon_threads = True
    url = f"http://127.0.0.1:{port}/"
    log.info("서버 시작 %s", url)
    print(f"공부용 음악 플레이어: {url}", flush=True)

    if not args.no_browser:
        proc = open_window(url)

        def watchdog():
            # 앱 창(브라우저 프로세스)이 닫히고 화면의 신호도 끊기면 서버를 끝낸다
            while True:
                time.sleep(5)
                quiet = time.time() - app.last_beat
                if proc is not None and proc.poll() is not None and quiet > 20:
                    break
                if proc is None and quiet > 600:
                    break
            log.info("창이 닫혀 서버를 끝냄")
            httpd.shutdown()

        threading.Thread(target=watchdog, daemon=True).start()
    try:
        httpd.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
