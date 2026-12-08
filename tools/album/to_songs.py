"""fetch.py·jazz.py 결과(.cache/library.json) → private/songs.json 의 local 곡으로 옮긴다.

    .venv\\Scripts\\python.exe tools\\album\\to_songs.py

- library.json에서 site가 참인 곡만(설정에서 site: false인 앨범은 안 올라감).
- 분류: 일본 가수(설정 jpop) = jpop, 한국 가수 = kpop, 재즈 = jazz. 재즈 아닌 새 곡은 group "casual"(사이트 Casual 재생 목록).
- 순서: 가수 → 앨범(발매 연도) → 디스크·트랙, 재즈는 맨 뒤.
- 이미 있던 yt 곡 중 새 앨범과 겹치는 곡(설정 drop_yt)은 지우고, 같은 가수의 남은 곡은 Casual에 넣는다.
- 기존 곡에는 iTunes 앨범 표지(art_url, 설정 art)를 붙인다.
여러 번 돌려도 같은 결과(local 곡은 매번 library.json에서 다시 만든다).
"""
import json
import os
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SONGS = os.path.join(HERE, '..', '..', 'private', 'songs.json')
LIB = os.path.join(HERE, '.cache', 'library.json')

import cfg as _cfg
_C = _cfg.load()['to_songs']
JPOP = set(_C['jpop'])  # 일본 가수(나머지는 한국 가수 = kpop)
ARTIST_ORDER = _C['artist_order']
DROP_YT = set(_C['drop_yt'])  # 새 앨범 파일과 겹치는 옛 yt 곡
ART = {k: tuple(v) for k, v in _C['art'].items()}  # yt 곡 → (iTunes 나라, 앨범 번호[, 앨범 이름 바로잡기])


def art_url(country, cid):
    u = f'https://itunes.apple.com/lookup?id={cid}&country={country}'
    r = json.load(urllib.request.urlopen(u, timeout=20))['results']
    return r[0]['artworkUrl100'].replace('100x100bb', '1200x1200bb') if r else None


def main():
    d = json.load(open(SONGS, encoding='utf-8'))
    lib = json.load(open(LIB, encoding='utf-8'))
    old = [s for s in d['tracks'] if not s.get('local') and s.get('yt') not in DROP_YT]
    for s in old:
        a = ART.get(s.get('yt'))
        if a and not s.get('art_url'):
            s['art_url'] = art_url(a[0], a[1])
            if len(a) > 2:
                s['album'] = a[2]
        if s.get('artist') in JPOP:
            s['group'] = 'casual'
    new = []
    for v in lib.values():
        if not v.get('site'):
            continue
        jazz = bool(v.get('jazz'))
        e = {'local': v['path'], 'art': v['art'], 'title': v['title'], 'artist': v['artist'],
             'albumartist': v.get('albumartist') or v['artist'], 'album': v['album'],
             'year': int(v['year']) if str(v.get('year', '')).isdigit() else v.get('year'),
             'disc': v.get('disc'), 'no': v.get('no'), 'genre': v.get('genre', ''), 'composer': v.get('composer', ''),
             'category': 'jazz' if jazz else ('jpop' if v['artist'] in JPOP else 'kpop')}
        if not jazz:
            e['group'] = 'casual'
        new.append(e)

    def key(e):
        if e['category'] == 'jazz':
            return (1, 0, e.get('year') or 0, e['album'], e.get('disc') or 1, e.get('no') or 0)
        ai = ARTIST_ORDER.index(e['artist']) if e['artist'] in ARTIST_ORDER else 99
        return (0, ai, e.get('year') or 0, e['album'], e.get('disc') or 1, e.get('no') or 0)
    new.sort(key=key)
    # 옛 곡은 원래 순서대로 뒤에
    d['tracks'] = new + old
    json.dump(d, open(SONGS, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    from collections import Counter
    print('local', len(new), Counter(e['category'] for e in new), '| 기존', len(old))


if __name__ == '__main__':
    main()
