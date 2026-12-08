"""막힌 곡의 대체 음원 후보: 같은 곡 제목 + 길이 ±2초 + 받을 수 있음. → .cache/alt.json"""
import json, glob, os, re, unicodedata
from concurrent.futures import ThreadPoolExecutor
import yt_dlp
HERE = os.path.dirname(os.path.abspath(__file__))
av = json.load(open(os.path.join(HERE, '.cache', 'avail.json'), encoding='utf-8'))
def norm(s): return re.sub(r'[\s\W_]+', '', unicodedata.normalize('NFKC', s or '').lower())
todo = []
for p in glob.glob(os.path.join(HERE, '.cache', 'plan', 'plan_*.json')):
    P = json.load(open(p, encoding='utf-8'))
    for t in P['tracks']:
        if t.get('yt') and not t['inst'] and not av[t['yt']['videoId']]['ok']:
            todo.append((P['cfg']['artist'], t['title'], t['it']['dur'], t['yt']['videoId']))
def look(job):
    artist, title, dur, vid = job
    out = []
    for q in (f'{artist} {title}', f'{artist} {title} topic', f'{title} n-buna'):
        with yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True, 'extract_flat': True}) as y:
            r = y.extract_info(f'ytsearch12:{q}', download=False)
        for e in r.get('entries', []):
            if e['id'] == vid or any(o['id'] == e['id'] for o in out):
                continue
            d = e.get('duration') or 0
            if abs(d - dur) <= 2 and norm(title) in norm(e.get('title')):
                out.append({'id': e['id'], 'title': e.get('title'), 'channel': e.get('channel'), 'dur': d})
    # 받을 수 있는지
    good = []
    for o in out:
        try:
            with yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True, 'skip_download': True, 'js_runtimes': {'node': {}}}) as y:
                i = y.extract_info('https://www.youtube.com/watch?v=' + o['id'], download=False)
            fm = [f for f in i['formats'] if f.get('vcodec') == 'none' and f.get('acodec') not in (None, 'none')]
            if fm:
                o['abr'] = max(f.get('abr') or 0 for f in fm)
                good.append(o)
        except Exception:
            pass
    return vid, {'artist': artist, 'title': title, 'dur': dur, 'cands': good}
with ThreadPoolExecutor(5) as ex:
    res = dict(ex.map(look, todo))
json.dump(res, open(os.path.join(HERE, '.cache', 'alt.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
for v, r in res.items():
    print(r['title'], r['dur'], '->', [(c['channel'], c['title'][:40], c['dur'], round(c['abr'])) for c in r['cands']][:4])
