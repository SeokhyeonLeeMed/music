"""Melon(멜론) 앨범·곡 정보: 정식 제목·트랙 번호·디스크·발매일·장르·작사/작곡·가사."""
import html, re, time, urllib.parse, urllib.request

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'


def get(url, tries=7):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Referer': 'https://www.melon.com/', 'Accept-Language': 'ko-KR,ko'})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode('utf-8', 'replace')
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(min(60, 3 * 2 ** i))  # 멜론이 잠깐 끊을 때가 있다


def text(s):
    s = re.sub(r'<br\s*/?>', '\n', s, flags=re.I)
    s = re.sub(r'<[^>]+>', '', s)
    return html.unescape(s).replace(chr(160), " ").strip()


def search_artist(q):
    h = get('https://www.melon.com/search/artist/index.htm?q=' + urllib.parse.quote(q))
    out = []
    for m in re.finditer(r"goArtistDetail\('(\d+)'\)[^>]*title=\"([^\"]+?) - 페이지 이동\"", h):
        if m.group(1) not in [o[0] for o in out]:
            out.append((m.group(1), html.unescape(m.group(2))))
    return out


def artist_albums(artist_id):
    out = []
    for start in range(1, 400, 100):
        h = get(f'https://www.melon.com/artist/albumPaging.htm?startIndex={start}&pageSize=100&listType=0&orderBy=ISSUE_DATE&artistId={artist_id}')
        items = re.findall(r'<li class="album11_li">(.*?)</li>\s*(?=<li class="album11_li">|</ul>)', h, re.S)
        for it in items:
            aid = re.search(r"goAlbumDetail\('(\d+)'\)", it)
            title = re.search(r'class="ellipsis album_name"[^>]*>(.*?)</a>', it, re.S) or re.search(r'title="([^"]+?) - 페이지 이동"', it)
            typ = re.search(r'<span class="vdo_name">\[(.*?)\]</span>', it)
            date = re.search(r'<span class="cnt_view">([\d.]+)</span>', it)
            cnt = re.search(r'<span class="tot_song">(\d+)곡</span>', it)
            out.append({'id': aid.group(1) if aid else None, 'title': text(title.group(1)) if title else '?',
                        'type': typ.group(1) if typ else '', 'date': date.group(1) if date else '', 'n': int(cnt.group(1)) if cnt else None})
        if len(items) < 100:
            break
    return out


def album(album_id):
    h = get(f'https://www.melon.com/album/detail.htm?albumId={album_id}')
    info = {}
    for k, v in re.findall(r'<dt>(.*?)</dt>\s*<dd>(.*?)</dd>', h, re.S):
        info[text(k)] = text(v)
    title = text(re.search(r'<div class="song_name">\s*<strong class="none">앨범명</strong>(.*?)</div>', h, re.S).group(1))
    typ = re.search(r'<span class="gubun">\s*\[(.*?)\]\s*</span>', h)
    artist = re.search(r'<div class="artist">(.*?)</div>', h, re.S)
    artists = [text(a) for a in re.findall(r'<span>(.*?)</span>', artist.group(1))] if artist else []
    tracks = []
    disc = 1
    # 디스크 구분 + 곡 줄
    for m in re.finditer(r'<strong class="title">CD(\d+)</strong>|<tr class="lst50"[^>]*data-group-items="cd\d+"[^>]*>(.*?)</tr>|<tr[^>]*data-group-items="cd(\d+)"[^>]*>(.*?)</tr>', h, re.S):
        pass
    for m in re.finditer(r'<tr[^>]*data-group-items="cd(\d+)"[^>]*>(.*?)</tr>', h, re.S):
        disc = int(m.group(1)); row = m.group(2)
        sid = re.search(r"goSongDetail\('(\d+)'\)", row)
        no = re.search(r'<span class="rank ">\s*(\d+)\s*</span>', row) or re.search(r'class="rank[^"]*">\s*(\d+)', row)
        tt = re.search(r'title="([^"]*?) 재생"', row)
        ttl = re.search(r'<div class="ellipsis">\s*<span class="disabled">(.*?)</span>', row, re.S)
        name = None
        dis = re.search(r'<span class="disabled">(.*?)</span>', row, re.S)
        a2 = re.search(r'<a [^>]*title="([^"]+?) 재생"[^>]*>(.*?)</a>', row, re.S)
        if a2:
            name = text(a2.group(2))
        elif ttl:
            name = text(ttl.group(1))
        elif dis:
            name = text(dis.group(1))
        arts = [text(a) for a in re.findall(r'goArtistDetail\(\'\d+\'\);"[^>]*>(.*?)</a>', row)]
        title_track = '타이틀' in row
        tracks.append({'disc': disc, 'no': int(no.group(1)) if no else None, 'songId': sid.group(1) if sid else None,
                       'title': name, 'unavailable': 'class="rank disabled"' in row or 'play disabled' in row, 'artists': list(dict.fromkeys(arts)), 'titleTrack': title_track})
    img = re.search(r'(https://cdnimg\.melon\.co\.kr/cm2?/album/images/[^"?]+?_500\.jpg)', h)
    return {'id': album_id, 'title': title, 'type': typ.group(1) if typ else '', 'artists': artists,
            'date': info.get('발매일', ''), 'genre': info.get('장르', ''), 'label': info.get('발매사', ''),
            'agency': info.get('기획사', ''), 'img': img.group(1) if img else None, 'tracks': tracks}


def song(song_id):
    h = get(f'https://www.melon.com/song/detail.htm?songId={song_id}')
    lyr = re.search(r'id="d_video_summary"[^>]*>(?:<!--.*?-->)?(.*?)</div>', h, re.S)
    lyrics = text(lyr.group(1)) if lyr else ''
    lyrics = '\n'.join(l.strip() for l in lyrics.split('\n')).strip()
    credits = {}
    for m in re.finditer(r'<div class="entry">(.*?)</div>\s*</li>', h, re.S):
        blk = m.group(1)
        nm = re.search(r'class="artist_name"[^>]*>(.*?)</a>', blk, re.S)
        role = re.search(r'<span class="type">(.*?)</span>', blk, re.S)
        if nm and role:
            credits.setdefault(text(role.group(1)), []).append(text(nm.group(1)))
    genre = re.search(r'<dt>장르</dt>\s*<dd>(.*?)</dd>', h, re.S)
    return {'lyrics': lyrics, 'credits': credits, 'genre': text(genre.group(1)) if genre else ''}
