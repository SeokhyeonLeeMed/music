"""막힌 곡 대체 후보를 iTunes 30초 미리듣기(정식 음원)와 맞대어 같은 녹음인지 확인한다.
   상관 봉우리(정규화) ≥ 0.5 이고 길이 ±2초인 것 중 비트레이트가 높은 것 → .cache/alt_ok.json"""
import json, os, re, subprocess, sys, glob, urllib.request, urllib.parse
import numpy as np
import imageio_ffmpeg
HERE = os.path.dirname(os.path.abspath(__file__))
C = os.path.join(HERE, '.cache')
FF = imageio_ffmpeg.get_ffmpeg_exe()
SR = 8000
BAD = re.compile(r'cover|piano|guitar|bass|弾いてみた|歌ってみた|live|ライブ|mad|432hz|music box|orgel|オルゴール|tab|楽譜|vlog|animation|instrumental|karaoke|カラオケ|remix|slowed|sped|nightcore|8d', re.I)

def pcm(path, start=None, dur=None):
    cmd = [FF, '-v', 'quiet']
    if start is not None: cmd += ['-ss', str(start)]
    cmd += ['-i', path]
    if dur: cmd += ['-t', str(dur)]
    cmd += ['-ac', '1', '-ar', str(SR), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True).stdout, dtype=np.float32)

def xcorr(full, clip):
    # 정규화 상호상관 최대값(대략): FFT 상관 / (|clip| * 이동 창 |full|)
    n = len(full) + len(clip)
    N = 1 << (n - 1).bit_length()
    c = np.fft.irfft(np.fft.rfft(full, N) * np.conj(np.fft.rfft(clip, N)), N)[:len(full) - len(clip) + 1]
    cs = np.concatenate([[0.0], np.cumsum(full.astype(np.float64) ** 2)])
    e = np.sqrt(np.maximum(cs[len(clip):] - cs[:-len(clip)], 1e-12))  # 이동 창 에너지(누적합)
    r = c / (e * np.linalg.norm(clip) + 1e-9)
    i = int(np.argmax(np.abs(r)))
    return float(abs(r[i])), i / SR

def dl(vid, outdir):
    os.makedirs(outdir, exist_ok=True)
    got = glob.glob(os.path.join(outdir, vid + '.*'))
    if got: return got[0]
    subprocess.run([sys.executable, '-m', 'yt_dlp', '-q', '--no-warnings', '--js-runtimes', 'node', '-f', 'bestaudio', '-o', os.path.join(outdir, '%(id)s.%(ext)s'), 'https://www.youtube.com/watch?v=' + vid], capture_output=True)
    got = glob.glob(os.path.join(outdir, vid + '.*'))
    return got[0] if got else None

def previews(cid):
    q = urllib.parse.urlencode({'id': cid, 'entity': 'song', 'country': 'JP', 'lang': 'ja_jp'})
    res = json.load(urllib.request.urlopen('https://itunes.apple.com/lookup?' + q))['results'][1:]
    return {r['trackName']: r.get('previewUrl') for r in res if r.get('wrapperType') == 'track'}

alt = json.load(open(os.path.join(C, 'alt.json'), encoding='utf-8'))
plans = {}
for p in glob.glob(os.path.join(C, 'plan', 'plan_*.json')):
    P = json.load(open(p, encoding='utf-8'))
    for t in P['tracks']:
        if t.get('yt'): plans[t['yt']['videoId']] = (P['cfg']['itunes'][1], t)
prev_cache = {}
ok = json.load(open(os.path.join(C, 'alt_ok.json'), encoding='utf-8')) if os.path.exists(os.path.join(C, 'alt_ok.json')) else {}
for vid, a in alt.items():
    cid, t = plans[vid]
    if cid not in prev_cache: prev_cache[cid] = previews(cid)
    url = prev_cache[cid].get(t['it']['title'])
    pv = os.path.join(C, 'preview', f'{vid}.m4a')
    os.makedirs(os.path.dirname(pv), exist_ok=True)
    if not os.path.exists(pv): urllib.request.urlretrieve(url, pv)
    clip = pcm(pv, 3, 20)  # 앞뒤 페이드를 피해 가운데 20초
    res = []
    for c in a['cands']:
        if BAD.search(c['title'] or ''): continue
        f = dl(c['id'], os.path.join(C, 'altaudio'))
        if not f: continue
        r, off = xcorr(pcm(f), clip)
        res.append({**c, 'corr': round(r, 3), 'offset': round(off, 2)})
    res.sort(key=lambda x: (x['corr'] >= 0.85, x.get('abr', 0), x['corr']), reverse=True)  # 거의 같은 녹음(0.85↑) 중 음질 좋은 것
    best = res[0] if res and res[0]['corr'] >= 0.85 else None
    ok[vid] = {'title': t['title'], 'best': best, 'all': res}
    print(t['title'], '->', (best['channel'], best['title'][:40], best['corr'], round(best['abr'])) if best else 'NONE', [ (x['corr'], x['title'][:20]) for x in res])
json.dump(ok, open(os.path.join(C, 'alt_ok.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
