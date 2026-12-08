"""Uta-Net(歌ネット) — 일본 곡 가사(후리가나 없는 원문)·작사·작곡."""
import html, re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from melon import get


def _t(s):
    s = re.sub(r'<br\s*/?>', '\n', s, flags=re.I)
    return html.unescape(re.sub(r'<[^>]+>', '', s)).strip()


def artist_songs(artist_id):
    out = {}
    for page in range(1, 2):  # 한 쪽에 모든 곡(200곡 안팎)이 나온다
        h = get(f'https://www.uta-net.com/artist/{artist_id}/')
        rows = re.findall(r'<tr class="border-bottom">(.*?)</tr>', h, re.S)
        n0 = len(out)
        for r in rows:
            m = re.search(r'href="/song/(\d+)/"[^>]*><span class="fw-bold songlist-title[^"]*">(.*?)</span>', r, re.S)
            if not m:
                continue
            tds = re.findall(r'<td[^>]*>(.*?)</td>', r, re.S)
            cells = [_t(x) for x in tds]
            def col(cls):
                mm = re.search(r'<a [^>]*href="/(%s)/\d+/"[^>]*>(.*?)</a>' % cls, r)
                return _t(mm.group(2)) if mm else ''
            out[m.group(1)] = {'id': m.group(1), 'title': _t(m.group(2)), 'lyricist': col('lyricist'), 'composer': col('composer'), 'arranger': col('arranger')}
        if len(out) == n0:
            break
    return list(out.values())


def lyrics(song_id):
    h = get(f'https://www.uta-net.com/song/{song_id}/')
    m = re.search(r'id="kashi_area"[^>]*>(.*?)</div>', h, re.S)
    return _t(m.group(1)) if m else ''
