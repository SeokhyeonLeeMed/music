# 해·달·행성·별 자리를 천문 라이브러리 ephem과 대조한다: python tools/test/sky_check.py (pip install ephem 필요)
import subprocess, json, math, os, sys, datetime
import ephem
here = os.path.dirname(os.path.abspath(__file__)); js = os.path.join(here, '..', '..', 'web', 'js')
code = '''import { pathToFileURL } from 'url';
globalThis.localStorage = { getItem: () => null, setItem() {} };
const S = await import(pathToFileURL(process.argv[1] + '/sky-real.js')); const out = [];
for (let k = 0; k < 400; k++) { const d = new Date(Date.UTC(2026, 11, 1) + k * 3600e3 * 53.7); const s = S.starsNow(d); out.push({ t: d.toISOString(), sun: S.sunPos(d), moon: S.moonNow(d), planets: S.planetsNow(d), stars: [s[0], s[2], s[7], s[37]] }); }
console.log(JSON.stringify(out));'''
rows = json.loads(subprocess.run(['node', '--input-type=module', '-e', code, js], capture_output=True, text=True, check=True, encoding='utf8').stdout)
B = {'수성': ephem.Mercury, '금성': ephem.Venus, '화성': ephem.Mars, '목성': ephem.Jupiter, '토성': ephem.Saturn}; worst = {}
def sep(a, b): return math.degrees(ephem.separation((math.radians(a['az']), math.radians(a['alt'])), (b.az, b.alt)))
for r in rows:
    o = ephem.Observer(); o.lat, o.lon, o.pressure, o.elevation = '37.5665', '126.978', 0, 0; o.date = ephem.Date(datetime.datetime.fromisoformat(r['t'][:-1]))
    def note(k, v): worst[k] = max(worst.get(k, 0), v)
    note('해', sep(r['sun'], ephem.Sun(o))); m = ephem.Moon(o); note('달', sep(r['moon'], m)); note('달 밝은 비율(%)', abs(r['moon']['frac'] * 100 - m.phase))
    for p in r['planets']: note(p['name'], sep(p, B[p['name']](o)))
    for s, n in zip(r['stars'], ['Sirius', 'Arcturus', 'Betelgeuse', 'Polaris']): b = ephem.star(n); b.compute(o); note(n, sep(s, b))
bad = {k: v for k, v in worst.items() if v > (1.5 if '%' in k else 0.5)}
print('가장 큰 차이(도):', ', '.join(f'{k} {v:.2f}' for k, v in worst.items())); print('실패' if bad else '통과', bad or ''); sys.exit(bool(bad))
