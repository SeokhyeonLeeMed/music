"""private/album_config.json의 앨범을 Music\\Album에 받고(또는 있는 파일을 고치고) 정식 정보로 태그한다.

  python fetch.py [--only <melonId>] [--dry-run]

- 음원: YouTube Music 앨범 곡(막힌 곡은 .cache/alt_ok.json의 확인된 대체 업로드) → mp3 192 kbps
- 제목·트랙·디스크·장르·작사·작곡·가사: 멜론(한국 곡). 일본 곡은 곡명·발매일을 iTunes JP, 가사·작사·작곡을 Uta-Net에서.
- 아트워크: iTunes(decoupled.app/itunes-artwork-finder와 같은 출처, 원본 크기) → 폴더에 <앨범>_Artwork.jpg + 파일에 넣음
- 파일: Album\\<가수>\\<앨범>\\NN 제목.mp3 (디스크가 둘 이상이면 D-NN)
- 결과 목록: .cache/library.json (사이트 올리기에 씀)
"""
import glob, io, json, os, re, subprocess, sys, time, unicodedata, urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import melon, utanet  # noqa: E402
import imageio_ffmpeg  # noqa: E402
from mutagen.id3 import ID3, ID3NoHeaderError, TIT2, TPE1, TPE2, TALB, TRCK, TPOS, TDRC, TCON, TCOM, TEXT, USLT, APIC  # noqa: E402
from PIL import Image  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
C = os.path.join(HERE, '.cache')
ROOT = os.path.join(os.path.expanduser('~'), 'Music', 'Album')
FF = imageio_ffmpeg.get_ffmpeg_exe()
import cfg as _cfg
UTANET = _cfg.load()['utanet']  # 가수 → Uta-Net 가수 번호

# 멜론 장르 → 영어(기존 파일 "Indie, Rock/Metal"과 같은 방식, 순서는 멜론 곡 정보 그대로)
GENRE = {'발라드': 'Ballad', '댄스': 'Dance', '랩/힙합': 'Rap/Hip-hop', 'R&B/Soul': 'R&B/Soul', '인디음악': 'Indie',
         '록/메탈': 'Rock/Metal', '트로트': 'Trot', '포크/블루스': 'Folk/Blues', '포크/블루스/컨트리': 'Folk/Blues/Country',
         '일렉트로니카': 'Electronica', 'J-POP': 'J-POP', '애니메이션/웹툰': 'Animation/Webtoon', 'POP': 'POP',
         '재즈': 'Jazz', '국내드라마': 'Korean Drama OST', '국외영화': 'Foreign Movie OST', '국내영화': 'Korean Movie OST',
         'OST': 'OST', '클래식': 'Classical', '뉴에이지': 'New Age', '록': 'Rock', '얼터너티브록': 'Alternative Rock'}

BADCH = str.maketrans({'/': '／', '\\': '＼', ':': '：', '*': '＊', '?': '？', '"': '＂', '<': '＜', '>': '＞', '|': '｜'})


def fname(s):
    s = s.translate(BADCH).strip().rstrip('.')
    return re.sub(r'\s+', ' ', s)


def norm(s):
    return re.sub(r'[\s\W_]+', '', unicodedata.normalize('NFKC', s or '').lower())


def base_title(s):
    s = re.sub(r'\s*[\(\[（].*?[\)\]）]\s*', ' ', s or '')
    s = re.sub(r'\s*feat\..*$', '', s, flags=re.I)
    return s.strip()


def genre_en(g):
    out = []
    for p in [x.strip() for x in (g or '').split(',') if x.strip()]:
        out.append(GENRE.get(p, p))
    return ', '.join(dict.fromkeys(out))


def jcache(name, fn):
    p = os.path.join(C, 'meta', name)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    if os.path.exists(p):
        return json.load(open(p, encoding='utf-8'))
    v = fn()
    json.dump(v, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    time.sleep(0.4)
    return v


def artwork(url, dest):
    """iTunes 원본 크기 그림 → JPEG(원본이 JPEG면 그대로)."""
    if os.path.exists(dest):
        return open(dest, 'rb').read()
    url = url.replace('100000x100000-999', '9999x9999bb')
    raw = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60).read()
    im = Image.open(io.BytesIO(raw))
    if im.format != 'JPEG':
        b = io.BytesIO()
        im.convert('RGB').save(b, 'JPEG', quality=95)
        raw = b.getvalue()
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    open(dest, 'wb').write(raw)
    return raw


def download(vid):
    d = os.path.join(C, 'audio')
    os.makedirs(d, exist_ok=True)
    got = [g for g in glob.glob(os.path.join(d, vid + '.*')) if not g.endswith('.part')]
    if got:
        return got[0]
    for src in (os.path.join(C, 'altaudio'),):
        g = glob.glob(os.path.join(src, vid + '.*'))
        if g:
            return g[0]
    r = subprocess.run([sys.executable, '-m', 'yt_dlp', '-q', '--no-warnings', '--js-runtimes', 'node', '-f', 'bestaudio',
                        '-o', os.path.join(d, '%(id)s.%(ext)s'), 'https://www.youtube.com/watch?v=' + vid], capture_output=True, text=True)
    got = [g for g in glob.glob(os.path.join(d, vid + '.*')) if not g.endswith('.part')]
    if not got:
        raise RuntimeError(f'{vid}: {r.stderr[-300:]}')
    return got[0]


def to_mp3(src, dest):
    tmp = dest + '.tmp.mp3'
    subprocess.run([FF, '-v', 'error', '-y', '-i', src, '-vn', '-map_metadata', '-1', '-ac', '2', '-ar', '44100',
                    '-c:a', 'libmp3lame', '-b:a', '192k', tmp], check=True)
    os.replace(tmp, dest)


def write_tags(path, t, art_bytes):
    try:
        ID3(path).delete(path)  # 기존 태그(유튜브 잔재 TXXX 등)를 모두 지우고 새로 쓴다
    except ID3NoHeaderError:
        pass
    tags = ID3()
    tags.add(TIT2(encoding=3, text=t['title']))
    tags.add(TPE1(encoding=3, text=t['artist']))
    tags.add(TPE2(encoding=3, text=t['albumartist']))
    tags.add(TALB(encoding=3, text=t['album']))
    tags.add(TRCK(encoding=3, text=str(t['no'])))
    tags.add(TPOS(encoding=3, text=str(t['disc'])))
    tags.add(TDRC(encoding=3, text=t['year']))
    if t.get('genre'):
        tags.add(TCON(encoding=3, text=t['genre']))
    if t.get('composer'):
        tags.add(TCOM(encoding=3, text=t['composer']))
    if t.get('lyricist'):
        tags.add(TEXT(encoding=3, text=t['lyricist']))
    if t.get('lyrics'):
        tags.add(USLT(encoding=3, lang='eng', desc='', text=t['lyrics'].replace('\n', '\r\n')))
    if art_bytes:
        tags.add(APIC(encoding=0, mime='image/jpeg', type=3, desc='', data=art_bytes))
    tags.save(path, v2_version=3)


def clean_melon_lyrics(s):
    s = (s or '').strip()
    if not s or '가사 준비중' in s or '가사가 없' in s:
        return ''
    return s


def album_meta(P):
    a = P['cfg']
    jp = a['itunes'][0] == 'JP'
    it = P['itunes']
    m = P['melon']
    album = a.get('title_ja') or (it['name'] if jp else m['title'])
    date = it['date'] if jp else m['date'].replace('.', '-')
    return {'album': album, 'year': date[:4], 'date': date, 'artist': a['artist'], 'jp': jp, 'art': it['art']}


def track_meta(P, A, row, uta):
    disc_count = max(r['disc'] for r in P['tracks'])
    s = jcache(f"melon_song_{row['songId']}.json", lambda: melon.song(row['songId']))
    t = {'title': row['title'], 'artist': A['artist'], 'albumartist': A['artist'], 'album': A['album'], 'year': A['year'],
         'disc': row['disc'], 'no': row['no'], 'discs': disc_count, 'genre': genre_en(s.get('genre') or P['melon']['genre'])}
    if A['jp']:
        u = None
        for key in (norm(row['title']), norm(base_title(row['title']))):
            u = uta.get(key)
            if u:
                break
        if u:
            t['lyricist'], t['composer'] = u['lyricist'], u['composer']
            t['lyrics'] = jcache(f"utanet_{u['id']}.json", lambda: {'l': utanet.lyrics(u['id'])})['l']
            t['lyrics_src'] = 'uta-net'
        elif row.get('it'):
            # 노래가 아닌 OST 배경음: Uta-Net에 없다 → iTunes 곡 아티스트를 작곡으로
            t['composer'] = row['it']['artist']
    else:
        cr = s.get('credits') or {}
        t['lyricist'] = ', '.join(cr.get('작사', []))
        t['composer'] = ', '.join(cr.get('작곡', []))
        t['lyrics'] = clean_melon_lyrics(s.get('lyrics'))
        t['lyrics_src'] = 'melon' if t['lyrics'] else ''
    return t


def out_name(t):
    num = f"{t['disc']:02d}-{t['no']:02d}" if t['discs'] > 1 else f"{t['no']:02d}"
    return f"{num} {fname(t['title'])}.mp3"


def main():
    only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else None
    dry = '--dry-run' in sys.argv
    cfg = _cfg.load()
    alt = json.load(open(os.path.join(C, 'alt_ok.json'), encoding='utf-8')) if os.path.exists(os.path.join(C, 'alt_ok.json')) else {}
    lib_path = os.path.join(C, 'library.json')
    lib = json.load(open(lib_path, encoding='utf-8')) if os.path.exists(lib_path) else {}
    uta_all = {}
    jobs = []
    for a in cfg['albums']:
        if only and a['melon'] != only:
            continue
        P = json.load(open(os.path.join(C, 'plan', f"plan_{a['melon']}.json"), encoding='utf-8'))
        A = album_meta(P)
        uta = {}
        if A['jp']:
            if a['artist'] not in uta_all:
                uta_all[a['artist']] = jcache(f"utanet_artist_{UTANET[a['artist']]}.json", lambda: utanet.artist_songs(UTANET[a['artist']]))
            for u in uta_all[a['artist']]:
                uta.setdefault(norm(u['title']), u)
                uta.setdefault(norm(base_title(u['title'])), u)
        folder = os.path.join(ROOT, fname(a['artist']), fname(A['album'])) if not a.get('existing') else os.path.join(ROOT, *a['existing'].split('/'))
        art_path = os.path.join(folder, f"{fname(A['album'])}_Artwork.jpg")
        print(f"== {a['artist']} | {A['album']} ({A['date']}) -> {folder}")
        art = None if dry else artwork(A['art'], art_path)
        existing_files = {}
        if a.get('existing'):
            for f in glob.glob(os.path.join(folder, '*.mp3')):
                try:
                    tg = ID3(f)
                    existing_files[(int(str(tg.get('TPOS', '1')).split('/')[0] or 1), int(str(tg['TRCK']).split('/')[0]))] = f
                except Exception as e:
                    print('   ! 태그 못 읽음', f, e)
        for row in P['tracks']:
            if row['inst']:
                print(f"   - 뺌(Inst.): {row['title']}")
                continue
            t = track_meta(P, A, row, uta)
            dest = os.path.join(folder, out_name(t))
            src_vid = None
            if a.get('existing'):
                old = existing_files.get((row['disc'], row['no']))
                if not old:
                    print(f"   ! 기존 파일 없음: {row['disc']}-{row['no']} {t['title']}")
                    continue
                src = ('existing', old)
            else:
                vid = row['yt']['videoId']
                av = json.load(open(os.path.join(C, 'avail.json'), encoding='utf-8')).get(vid, {'ok': True})
                if not av['ok']:
                    b = (alt.get(vid) or {}).get('best')
                    if not b:
                        print(f"   ! 음원 없음(막힘, 대체 없음): {t['title']}")
                        continue
                    src_vid, t['source_note'] = b['id'], f"대체 업로드 {b['channel']} (iTunes 미리듣기 상관 {b['corr']})"
                else:
                    src_vid = vid
                src = ('yt', src_vid)
            lyr = t.get('lyrics_src') or '-'
            print(f"   {out_name(t)} | {t['genre']} | 작곡 {t.get('composer') or '-'} | 가사 {lyr}{' | ' + t['source_note'] if t.get('source_note') else ''}")
            jobs.append((a, A, t, dest, src, art, art_path))
    if dry:
        return

    def run(job):
        a, A, t, dest, src, art, art_path = job
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        if src[0] == 'existing':
            if os.path.abspath(src[1]) != os.path.abspath(dest):
                os.replace(src[1], dest)
        elif not os.path.exists(dest):
            to_mp3(download(src[1]), dest)
        write_tags(dest, t, art)
        from mutagen.mp3 import MP3
        dur = MP3(dest).info.length
        return dest, {'path': os.path.relpath(dest, ROOT), 'title': t['title'], 'artist': t['artist'], 'album': t['album'], 'year': t['year'],
                      'disc': t['disc'], 'no': t['no'], 'genre': t['genre'], 'composer': t.get('composer', ''), 'lyricist': t.get('lyricist', ''),
                      'lyrics': t.get('lyrics', ''), 'art': os.path.relpath(art_path, ROOT), 'dur': round(dur, 2), 'site': bool(a.get('site')),
                      'yt': src[1] if src[0] == 'yt' else None, 'source_note': t.get('source_note', '')}

    errs = []
    with ThreadPoolExecutor(4) as ex:
        futs = [ex.submit(run, j) for j in jobs]
        for f, j in zip(futs, jobs):
            try:
                k, v = f.result()
                lib[v['path']] = v
                if len(lib) % 10 == 0:  # 중간 저장(네트워크가 끊겨도 남게)
                    json.dump(lib, open(lib_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
            except Exception as e:
                errs.append((j[3], str(e)[-300:]))
                print('   ! 실패', j[3], str(e)[-300:])
    json.dump(lib, open(lib_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'완료 {len(jobs) - len(errs)} / {len(jobs)}')


if __name__ == '__main__':
    main()
