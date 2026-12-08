"""private/album_config.json → 앨범마다 멜론·iTunes·YouTube Music 정보를 모아 트랙을 맞춘다(.cache/plan/<melon>.json).
   python plan.py [--refresh]"""
import json, os, re, sys, unicodedata
sys.path.insert(0, os.path.dirname(__file__))
import melon, itunes

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '.cache', 'plan')
os.makedirs(CACHE, exist_ok=True)
INST = re.compile(r'\b(inst\.?|instrumental|mr)\b', re.I)


def cached(name, fn, refresh=False):
    p = os.path.join(CACHE, name)
    if os.path.exists(p) and not refresh:
        return json.load(open(p, encoding='utf-8'))
    v = fn()
    json.dump(v, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return v


def yt_album(bid):
    """앨범 재생목록(OLAK5uy…)을 yt-dlp로 읽는다(ytmusicapi는 곡 번호를 못 읽음)."""
    from ytmusicapi import YTMusic
    import yt_dlp
    d = YTMusic(language='ko', location='KR').get_album(bid)
    pl = d.get('audioPlaylistId')
    with yt_dlp.YoutubeDL({'extract_flat': True, 'quiet': True, 'skip_download': True}) as ydl:
        info = ydl.extract_info('https://music.youtube.com/playlist?list=' + pl, download=False)
    return {'title': d.get('title'), 'year': d.get('year'), 'playlist': pl,
            'tracks': [{'title': e.get('title'), 'videoId': e.get('id'), 'dur': e.get('duration')} for e in info.get('entries', [])]}


def itunes_album(country, cid):
    import urllib.request, urllib.parse
    q = {'id': cid, 'entity': 'song', 'country': country, 'limit': 200}
    if country == 'JP':
        q['lang'] = 'ja_jp'
    res = json.load(urllib.request.urlopen('https://itunes.apple.com/lookup?' + urllib.parse.urlencode(q)))['results']
    col = res[0]
    tr = [r for r in res[1:] if r.get('wrapperType') == 'track']
    tr.sort(key=lambda r: (r.get('discNumber', 1), r.get('trackNumber', 0)))
    return {'name': col['collectionName'], 'artist': col['artistName'], 'date': col['releaseDate'][:10], 'genre': col.get('primaryGenreName'),
            'art': itunes.artwork_url(col['artworkUrl100']), 'copyright': col.get('copyright'),
            'tracks': [{'disc': r.get('discNumber', 1), 'no': r.get('trackNumber'), 'title': r['trackName'], 'artist': r['artistName'], 'dur': round(r.get('trackTimeMillis', 0) / 1000)} for r in tr]}


def norm(s):
    s = unicodedata.normalize('NFKC', s or '').lower()
    return re.sub(r'[\s\W_]+', '', s)


def build(a, refresh=False):
    m = cached(f"melon_{a['melon']}.json", lambda: melon.album(a['melon']), refresh)
    it = cached(f"itunes_{a['itunes'][1]}.json", lambda: itunes_album(*a['itunes']), refresh)
    y = cached(f"yt_{a['yt']}.json", lambda: yt_album(a['yt']), refresh) if a.get('yt') else None
    return m, it, y


def align(a, m, it, y):
    """멜론 곡 순서를 기준으로 iTunes·YouTube 트랙을 붙인다. Inst. 곡은 뺀다."""
    out, warn = [], []
    ytr = list(y['tracks']) if y else []
    for i, t in enumerate(m['tracks']):
        if t.get('unavailable'):
            warn.append('멜론에서 들을 수 없는 곡(CD 전용 등) 뺌: ' + str(t['title']))
            continue
        row = {'disc': t['disc'], 'no': t['no'], 'songId': t['songId'], 'melon_title': t['title'], 'artists': t['artists'], 'titleTrack': t['titleTrack']}
        # iTunes 같은 자리(디스크·번호), 없으면 순서
        cand = [x for x in it['tracks'] if x['disc'] == t['disc'] and x['no'] == t['no']]
        if not cand and i < len(it['tracks']):
            cand = [it['tracks'][i]]
        row['it'] = cand[0] if cand else None
        out.append(row)
    # YouTube: 제목·길이로 짝
    used = set()
    for row in out:
        best, bs = None, -1
        it_t = row['it']['title'] if row['it'] else ''
        dur = row['it']['dur'] if row['it'] else None
        for j, x in enumerate(ytr):
            if j in used or not x.get('videoId'):
                continue
            score = 0
            nx = norm(x['title'])
            for cand in (row['melon_title'], it_t):
                c = norm(cand)
                if c and (c == nx or c in nx or nx in c):
                    score = max(score, 3)
                # 일본어 원제 "原題 / English" 처럼 나뉜 제목
                for part in re.split(r'\s*/\s*|\s+-\s+', cand or ''):
                    pc = norm(part)
                    if pc and len(pc) >= 2 and (pc == nx or pc in nx or nx.startswith(pc)):
                        score = max(score, 2)
            if dur and x.get('dur') and abs(x['dur'] - dur) <= 3:
                score += 2
            if j == out.index(row):
                score += 1
            if score > bs:
                best, bs = j, score
        if best is not None and bs >= 3:
            used.add(best)
            row['yt'] = ytr[best]
            row['yt_score'] = bs
        else:
            row['yt'] = None
    for row in out:
        title = row['it']['title'] if (a['itunes'][0] == 'JP' and row['it']) else row['melon_title']
        row['inst'] = bool(INST.search(row['melon_title'] or '')) or bool(INST.search(title or ''))
        row['title'] = title
    return out, warn


if __name__ == '__main__':
    refresh = '--refresh' in sys.argv
    import cfg as _cfg
    cfg = _cfg.load()
    allp = []
    for a in cfg['albums']:
        m, it, y = build(a, refresh)
        rows, warn = align(a, m, it, y)
        p = {'cfg': a, 'melon': {k: v for k, v in m.items() if k != 'tracks'}, 'itunes': {k: v for k, v in it.items() if k != 'tracks'}, 'tracks': rows}
        json.dump(p, open(os.path.join(CACHE, f"plan_{a['melon']}.json"), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print(f"== {a['artist']} | {a.get('title_ja') or m['title']} | melon {len(m['tracks'])} itunes {len(it['tracks'])} yt {len(y['tracks']) if y else '-'} | {m['date']} {m['genre']}")
        for w in warn:
            print('   !', w)
        for r in rows:
            flag = 'INST ' if r['inst'] else ''
            yt = f"{r['yt']['title'][:28]} ({r['yt']['dur']}s,{r['yt_score']})" if r['yt'] else 'NO-YT'
            itd = r['it']['dur'] if r['it'] else '?'
            print(f"   {r['disc']}-{r['no']:>2} {flag}{r['title'][:40]} [{itd}s] <- {yt}")
