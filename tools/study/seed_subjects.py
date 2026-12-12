"""이번 학기 과목을 순공 기록(서버 study/log.json의 cfg.subjects)에 넣기.

과목은 사용자의 학점 관리 파일(경로는 git 밖 _secret/study.json의 "xlsx", '과목 목록' 시트: 학년·학기·년도·과목명·이수구분)에서
오늘 날짜의 학기(3~8월 = 1학기, 9~2월 = 2학기, 1·2월은 앞 해) 줄을 골라 정리한다 — "[진로·창업] " 같은 머리, "(영강)"·
"(외국어강의)" 꼬리를 떼고, 전공을 먼저. 이미 있는 이름은 건드리지 않고(사용자가 바꾼 이름·뺀 과목 그대로) 없는 것만 더한다.
과목 목록은 공개 코드에 넣지 않는다(서버에만).

  python -X utf8 tools\\study\\seed_subjects.py [--term 2027-1] [--dry-run]
"""
import argparse
import datetime as dt
import json
import re
import secrets
import time
import urllib.parse
import urllib.request
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parents[2]
XLSX = Path(json.loads((ROOT / "_secret" / "study.json").read_text(encoding="utf-8"))["xlsx"])  # 개인 경로라 공개 코드에 적지 않는다
STORE = ROOT.parent / "routine" / "_secret" / "store.json"
PATH = "study/log.json"


def term_now() -> tuple[int, int]:
    d = dt.date.today()
    if 3 <= d.month <= 8:
        return d.year, 1
    return (d.year if d.month >= 9 else d.year - 1), 2


def tidy(name: str) -> str:
    name = re.sub(r"^\[[^\]]*\]\s*", "", name.strip())
    name = re.sub(r"\((영강|외국어강의)\)$", "", name).strip()
    return name


def courses(year: int, sem: int) -> list[str]:
    ws = openpyxl.load_workbook(XLSX, data_only=True)["과목 목록"]
    head = [c.value for c in ws[1]]
    ix = {k: head.index(k) for k in ("학기", "년도", "과목명", "이수구분")}
    major, other = [], []
    for row in ws.iter_rows(min_row=2, values_only=True):
        if row[ix["년도"]] != year or row[ix["학기"]] != f"{sem}학기" or not row[ix["과목명"]]:
            continue
        n = tidy(str(row[ix["과목명"]]))
        (major if str(row[ix["이수구분"]] or "").startswith("전공") else other).append(n)
    seen, out = set(), []
    for n in major + other:
        if n not in seen:
            seen.add(n)
            out.append(n)
    return out


class Store:
    def __init__(self) -> None:
        self.s = json.loads(STORE.read_text(encoding="utf-8"))
        tok = self.call("POST", "/auth/v1/token?grant_type=password", {"email": self.s["email"], "password": self.s["password"]}, auth=False)
        self.at = tok["access_token"]

    def call(self, method, q, body=None, auth=True):
        h = {"apikey": self.s["anon"], "Content-Type": "application/json", "Prefer": "return=representation"}
        if auth:
            h["Authorization"] = "Bearer " + self.at
        req = urllib.request.Request(self.s["url"] + q, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
        with urllib.request.urlopen(req, timeout=30) as r:
            t = r.read()
            return json.loads(t) if t else []

    def row_q(self) -> str:
        return f"/rest/v1/user_files?user_id=eq.{self.s['uid']}&path=eq.{urllib.parse.quote(PATH, safe='')}"

    def read(self):
        rows = self.call("GET", self.row_q() + "&select=data,ver")
        return rows[0] if rows else None

    def write(self, data, ver):
        if ver is None:
            self.call("POST", "/rest/v1/user_files", {"user_id": self.s["uid"], "path": PATH, "data": data, "ver": 1})
            return True
        rows = self.call("PATCH", self.row_q() + f"&ver=eq.{ver}", {"data": data, "ver": ver + 1})
        return bool(rows)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--term", help="예: 2027-1")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    year, sem = map(int, a.term.split("-")) if a.term else term_now()
    names = courses(year, sem)
    print(f"{year}년 {sem}학기 과목 {len(names)}개: " + ", ".join(names))
    if a.dry_run or not names:
        return
    st = Store()
    for _ in range(4):
        row = st.read()
        data = row["data"] if row else {"v": 1, "segs": {}, "cfg": {"subjects": [], "goal": 0, "upd": 0}}
        cfg = data.setdefault("cfg", {"subjects": [], "goal": 0, "upd": 0})
        subs = cfg.setdefault("subjects", [])
        have = {x["name"] for x in subs}
        add = [n for n in names if n not in have]
        if not add:
            print("이미 모두 있습니다.")
            return
        for n in add:
            used = {x.get("slot") for x in subs if not x.get("hidden")}
            slot = next((i for i in range(8) if i not in used), -1)
            subs.append({"id": secrets.token_hex(5), "name": n, "slot": slot})
        cfg["upd"] = int(time.time() * 1000)
        data["upd"] = cfg["upd"]
        if st.write(data, row["ver"] if row else None):
            print(f"더함 {len(add)}개: " + ", ".join(add))
            return
    raise SystemExit("다른 기기와 동시에 저장하는 중이라 넣지 못했습니다. 다시 돌려 주십시오.")


if __name__ == "__main__":
    main()
