"""두 녹음이 같은 음원인지: iTunes 30초 미리듣기와 후보 전체를 정규화 상호상관으로 맞댄다."""
import glob, os, subprocess, sys, urllib.request
import numpy as np
import imageio_ffmpeg
FF = imageio_ffmpeg.get_ffmpeg_exe()
SR = 8000


def pcm(path, start=None, dur=None):
    cmd = [FF, '-v', 'quiet']
    if start is not None:
        cmd += ['-ss', str(start)]
    cmd += ['-i', path]
    if dur:
        cmd += ['-t', str(dur)]
    cmd += ['-ac', '1', '-ar', str(SR), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True).stdout, dtype=np.float32)


def xcorr(full, clip):
    if len(full) <= len(clip) or not len(clip):
        return 0.0, 0.0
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
    got = [g for g in glob.glob(os.path.join(outdir, vid + '.*')) if not g.endswith('.part')]
    if got:
        return got[0]
    subprocess.run([sys.executable, '-m', 'yt_dlp', '-q', '--no-warnings', '--js-runtimes', 'node', '-f', 'bestaudio',
                    '-o', os.path.join(outdir, '%(id)s.%(ext)s'), 'https://www.youtube.com/watch?v=' + vid], capture_output=True)
    got = [g for g in glob.glob(os.path.join(outdir, vid + '.*')) if not g.endswith('.part')]
    return got[0] if got else None


def score(preview_url, cache_dir, vid):
    """미리듣기와 YouTube 영상 vid의 상관(0~1)."""
    pv = os.path.join(cache_dir, 'preview', f'pv_{abs(hash(preview_url)) % 10**12}.m4a')
    os.makedirs(os.path.dirname(pv), exist_ok=True)
    if not os.path.exists(pv):
        urllib.request.urlretrieve(preview_url, pv)
    f = dl(vid, os.path.join(cache_dir, 'audio'))
    if not f:
        return 0.0
    return xcorr(pcm(f), pcm(pv, 3, 20))[0]
