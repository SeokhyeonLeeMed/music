"""plan의 YouTube 곡마다 받을 수 있는지(오디오 형식이 있는지) 확인 → .cache/avail.json"""
import json, os, glob, sys
from concurrent.futures import ThreadPoolExecutor
import yt_dlp
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '.cache', 'avail.json')
av = json.load(open(OUT, encoding='utf-8')) if os.path.exists(OUT) else {}
ids = []
for p in glob.glob(os.path.join(HERE, '.cache', 'plan', 'plan_*.json')):
    for t in json.load(open(p, encoding='utf-8'))['tracks']:
        if t.get('yt') and not t['inst'] and t['yt']['videoId'] not in av:
            ids.append(t['yt']['videoId'])
for a in sys.argv[1:]:
    ids.append(a)
def chk(v):
    opts = {'quiet': True, 'no_warnings': True, 'skip_download': True, 'js_runtimes': {'node': {}}}
    try:
        with yt_dlp.YoutubeDL(opts) as y:
            i = y.extract_info('https://www.youtube.com/watch?v=' + v, download=False)
        fm = [f for f in i.get('formats', []) if f.get('vcodec') == 'none' and f.get('acodec') not in (None, 'none')]
        best = max((f.get('abr') or 0 for f in fm), default=0)
        return v, {'ok': bool(fm), 'abr': best, 'channel': i.get('channel'), 'dur': i.get('duration')}
    except Exception as e:
        return v, {'ok': False, 'err': str(e)[-120:]}
with ThreadPoolExecutor(6) as ex:
    for v, r in ex.map(chk, ids):
        av[v] = r
json.dump(av, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
bad = {k: v for k, v in av.items() if not v['ok']}
print('checked', len(av), 'bad', len(bad))
