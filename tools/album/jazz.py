"""재즈 곡(곡 단위): iTunes US에서 정식 곡·앨범·발매일·아트워크, YouTube에서 같은 길이의 공식 음원(- Topic)을 찾는다.
   python jazz.py plan   → .cache/jazz_plan.json (사람이 확인)
   python jazz.py fetch  → Music\\Album\\<가수>\\<앨범>\\NN 제목.mp3 + library.json
"""
import json, os, re, sys, unicodedata, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch as F  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
C = os.path.join(HERE, '.cache')
# (iTunes 검색어, 곡명에 들어 있어야 할 말, 앨범에 들어 있어야 할 말, 작곡)
import cfg as _cfg
SONGS = [tuple(x) for x in _cfg.load()['jazz']['songs']]  # (iTunes 검색어, 곡 제목, 앨범, 작곡)


LIVE_OK = set(_cfg.load()['jazz']['live_ok'])  # 원래 라이브 음반인 곡


def norm(s):
    return re.sub(r'[\s\W_]+', '', unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower())


def itunes_song(q, want_title, want_album):
    url = 'https://itunes.apple.com/search?' + urllib.parse.urlencode({'term': q, 'entity': 'song', 'country': 'US', 'limit': 50})
    res = json.load(urllib.request.urlopen(url))['results']
    for r in res:
        bad = any(w in r['trackName'].lower() for w in ('alternate', 'take 2', 'rehearsal') + (() if want_title in LIVE_OK else ('live',)))
        if norm(want_title) in norm(r['trackName']) and norm(want_album) in norm(r['collectionName']) and not bad:
            return r
    return None


def yt_find(artist, title, dur, preview, album=''):
    """길이 ±3초 후보를 받아 iTunes 미리듣기와 맞대어(상관 ≥ 0.5) 같은 녹음만. Topic 채널을 먼저."""
    import yt_dlp, audiomatch
    cands = {}
    for q in (f'{artist} {title} topic', f'{artist} {title}', f'{artist} {title} {album}'):
        with yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True, 'extract_flat': True}) as y:
            r = y.extract_info(f'ytsearch15:{q}', download=False)
        for e in r.get('entries', []):
            d = e.get('duration') or 0
            if abs(d - dur) > 6 or norm(title.split('(')[0]) not in norm(e.get('title')):
                continue
            cands[e['id']] = {'id': e['id'], 'title': e['title'], 'channel': e.get('channel') or '', 'dur': d}
    order = sorted(cands.values(), key=lambda c: (not c['channel'].endswith('- Topic'), abs(c['dur'] - dur)))
    for c in order[:8]:
        c['corr'] = round(audiomatch.score(preview, C, c['id']), 3)
        if c['corr'] >= 0.5:
            return c
    return None


def plan():
    out = []
    prev = {}
    pp = os.path.join(C, 'jazz_plan.json')
    if os.path.exists(pp):  # 이미 맞춘 곡은 다시 찾지 않는다
        prev = {(r['title'], r['album']): r for r in json.load(open(pp, encoding='utf-8')) if r.get('yt')}
    for q, wt, wa, comp in SONGS:
        r = itunes_song(q, wt, wa)
        if not r:
            print('!! iTunes 없음', q)
            continue
        dur = round(r['trackTimeMillis'] / 1000)
        artist = r['artistName']
        old = prev.get((r['trackName'], r['collectionName']))
        y = old['yt'] if old else yt_find(artist.split(' & ')[0].split(',')[0].split(' Trio')[0], r['trackName'], dur, r['previewUrl'], r['collectionName'])
        row = {'title': r['trackName'], 'artist': artist, 'album': r['collectionName'], 'albumartist': r.get('collectionArtistName') or artist,
               'date': r['releaseDate'][:10], 'disc': r.get('discNumber', 1), 'discs': r.get('discCount', 1), 'no': r['trackNumber'],
               'genre': r['primaryGenreName'], 'composer': comp, 'dur': dur, 'art': r['artworkUrl100'].replace('100x100bb', '9999x9999bb'),
               'collectionId': r['collectionId'], 'yt': y}
        out.append(row)
        print(f"{artist} | {r['trackName']} | {r['collectionName']} {row['date']} [{dur}s] <- {y['channel'] + ' | ' + y['title'] + ' | corr ' + str(y['corr']) if y else 'NO-YT'}")
    json.dump(out, open(os.path.join(C, 'jazz_plan.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


def fetch_all():
    from concurrent.futures import ThreadPoolExecutor
    rows = json.load(open(os.path.join(C, 'jazz_plan.json'), encoding='utf-8'))
    lib_path = os.path.join(C, 'library.json')

    def run(r):
        folder = os.path.join(F.ROOT, F.fname(r['albumartist']), F.fname(r['album']))
        art_path = os.path.join(folder, f"{F.fname(r['album'])}_Artwork.jpg")
        art = F.artwork(r['art'], art_path)
        num = f"{r['disc']:02d}-{r['no']:02d}" if r['discs'] > 1 else f"{r['no']:02d}"
        dest = os.path.join(folder, f"{num} {F.fname(r['title'])}.mp3")
        if not os.path.exists(dest):
            F.to_mp3(F.download(r['yt']['id']), dest)
        t = {'title': r['title'], 'artist': r['artist'], 'albumartist': r['albumartist'], 'album': r['album'], 'year': r['date'][:4],
             'disc': r['disc'], 'no': r['no'], 'genre': r['genre'], 'composer': r['composer']}
        F.write_tags(dest, t, art)
        from mutagen.mp3 import MP3
        return {'path': os.path.relpath(dest, F.ROOT), **t, 'lyricist': '', 'lyrics': '', 'art': os.path.relpath(art_path, F.ROOT),
                'dur': round(MP3(dest).info.length, 2), 'site': True, 'yt': r['yt']['id'], 'jazz': True}

    with ThreadPoolExecutor(4) as ex:
        res = list(ex.map(run, [r for r in rows if r.get('yt')]))
    lib = json.load(open(lib_path, encoding='utf-8')) if os.path.exists(lib_path) else {}
    for v in res:
        lib[v['path']] = v
        print('  ', v['path'])
    json.dump(lib, open(lib_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    plan() if sys.argv[1:] == ['plan'] else fetch_all()
