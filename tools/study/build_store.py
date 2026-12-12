"""순공 기록 저장 계정을 사이트에 잠가 넣기: web/music/p/s.bin

순공 시간(web/js/study.js)은 루틴 점검 사이트와 같은 저장 계정(그 사이트 전용, user_files 본인 줄만)의
study/log.json 줄에 둔다. 계정 정보는 ../routine/_secret/store.json에 있고, 사이트에는 내 곡 목록(c.bin)과 같은 열쇠
(비밀번호 → PBKDF2 → AES-256-GCM, build_private.py의 key_material)로 잠근 s.bin으로만 올라간다.
비밀번호·계정 정보는 출력하지 않는다. 비밀번호(GA)나 salt가 바뀌면 build_private.py와 함께 다시 돌린다.

  .venv\\Scripts\\python.exe tools\\study\\build_store.py
"""
import gzip
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from build_private import key_material, seal, write_if_changed  # noqa: E402

STORE = ROOT.parent / "routine" / "_secret" / "store.json"
OUT = ROOT / "web" / "music" / "p" / "s.bin"
PATH = "study/log.json"


def main() -> None:
    st = json.loads(STORE.read_text(encoding="utf-8"))
    doc = {k: st[k] for k in ("url", "anon", "email", "password", "uid")}
    doc["path"] = PATH
    key, _ = key_material()
    # 같은 내용이면 같은 암호문이 나오게(iv = HMAC) — seal이 그렇게 만든다
    blob = seal(key, gzip.compress(json.dumps(doc, ensure_ascii=False).encode(), mtime=0))
    changed = write_if_changed(OUT, blob)
    print(f"s.bin {'새로 씀' if changed else '그대로'} ({len(blob)} B) → {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
