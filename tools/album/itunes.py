"""iTunes Search API — decoupled.app/itunes-artwork-finder가 쓰는 것과 같은 출처(정식 표기·아트워크)."""
import json, time, urllib.parse, urllib.request

def _get(url):
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=30) as r:
                return json.loads(r.read().decode('utf-8'))
        except Exception:
            if i == 3: raise
            time.sleep(3 + 5 * i)

def search_albums(term, country):
    q = urllib.parse.urlencode({'term': term, 'entity': 'album', 'country': country, 'limit': 50})
    return _get('https://itunes.apple.com/search?' + q)['results']

def lookup(collection_id, country):
    q = urllib.parse.urlencode({'id': collection_id, 'entity': 'song', 'country': country, 'limit': 200})
    res = _get('https://itunes.apple.com/lookup?' + q)['results']
    return res[0], [r for r in res[1:] if r.get('wrapperType') == 'track']

def artwork_url(art100):
    # 파인더와 같은 방식: 가장 큰 원본(무압축에 가까운) 그림
    # 100000x100000-999(파인더의 '무압축')는 이제 400을 준다 → 원본 크기 그대로 주는 9999x9999bb
    return art100.replace('100x100bb', '9999x9999bb')
