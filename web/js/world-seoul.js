// 지금 서울: 응봉산에서 본 한강. 서쪽(남산타워, 노을)과 동쪽(롯데월드타워, 해돋이) 두 방향. 해·달은 실제 방위·고도, 날씨는 Open-Meteo.
// 자리는 실제 지형을 따르되 한 화면에 들어오게 남산은 남쪽으로 돌리고 잠실은 7.6km에서 5.4km로 당겼다. 두 타워의 높이와 굵기는 실물 치수·사진 비례.
import * as T from './three.js';
import { V3, C, clamp, lerp, smooth, dirOf, rng, noise, fbm, mat, makeEnv, Sky, Water, terrain, ridges, Drift, Lights, leafMesh, leafMat, rockGeo } from './world-kit.js';
import { weather, sunPos, describe } from './weather.js';
import { moonNow, planetsNow, starsNow, refract } from './sky-real.js';

const pol = (az, d) => { const v = dirOf(az); return [v.x * d, v.z * d]; };
// 강 가운데 줄과 반폭
const RIVER_W = [[120, 1300, 430], [170, 900, 400], [209, 1010, 430], [232, 1600, 450], [238.5, 2750, 480], [241.5, 4300, 530], [245, 6200, 570], [252, 8600, 640]].map(([a, d, w]) => [...pol(a, d), w]);
const RIVER_E = [[108.5, 11500, 470], [111.5, 7600, 470], [114, 5200, 450], [119, 3200, 450], [130, 1980, 440], [150, 1260, 420], [178, 900, 400], [209, 1010, 430]].map(([a, d, w]) => [...pol(a, d), w]);
const NAMSAN = pol(263, 3000), LOTTE = pol(123.2, 5400);
// 구도 때문에 돌린 만큼 하늘도 돌려, 타워에서 해·달까지의 방향이 실제와 같게(실제 방위: 남산타워 274.8도, 롯데월드타워 121.8도)
const OFF_W = 263 - 274.8, OFF_E = 123.2 - 121.8;
let RIVER = RIVER_W, HILLS; // 지금 짓는 쪽
/** 2D 무대가 쓰는 배치: 건물·다리·길·땅 높이를 3D와 같은 자리로 */
export function seoulPlan(face) {
  const w = new Seoul({ face }); RIVER = w.east ? RIVER_E : RIVER_W; HILLS = w.east ? HILLS_E : HILLS_W; w.planOnly = true; const R = rng(20261223); w.buildCity(null, null, R); w.buildRoads(null, null, R);
  const css = (c) => (typeof c === 'string' ? c : `#${c.getHexString()}`);
  return { east: w.east, B: w.B.map((b) => { b[7] = css(b[7]); return b; }), boxes: w.boxes.map((b) => { b[7] = css(b[7]); return b; }), lamps: w.LAMP.map((l) => { l[4] = css(l[4]); return l; }), paths: w.paths, tower: w.east ? LOTTE : NAMSAN, mast: pol(264.9, 3040), ground, river, park: (az, d) => w.park(az, d), occ: w.occ, occKey: w.occKey };
}
/** 어느 쪽을 볼까: 고정이 아니면 해 뜰 무렵은 동쪽, 해 질 무렵은 서쪽, 달이 한쪽 화면에 걸려 있으면 그쪽, 그 밖에는 10분마다 번갈아 */
export function seoulFace(want, now = new Date()) {
  if (want === 'west' || want === 'east') return want;
  const sp = sunPos(now); if (sp.alt > -8 && sp.alt < 9) return sp.az < 180 ? 'east' : 'west';
  if (sp.alt < -8) { const m = moonNow(now); if (m.alt > 0 && m.alt < 13 && m.frac > 0.04) { if (Math.abs(m.az + OFF_E - 117.5) < 20) return 'east'; if (Math.abs(m.az + OFF_W - 246.5) < 22) return 'west'; } }
  return Math.floor(now.getTime() / 600000) % 2 ? 'east' : 'west';
}
function river(x, z) { // 강가까지 거리(물 안이면 음수)
  let best = 1e9;
  for (let i = 0; i < RIVER.length - 1; i++) { const [ax, az, aw] = RIVER[i], [bx, bz, bw] = RIVER[i + 1], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)); const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - lerp(aw, bw, t); if (d < best) best = d; }
  return best;
}
const gauss = (x, z, [cx, cz], sx, h, rot = 0) => { const c = Math.cos(rot), s = Math.sin(rot), u = (x - cx) * c + (z - cz) * s, v = -(x - cx) * s + (z - cz) * c; return h * Math.exp(-(u * u) / (2 * sx * sx) - (v * v) / (2 * sx * sx * 0.42)); };
const HILLS_W = [[NAMSAN, 520, 232, 0.5], [pol(272, 2050), 420, 92, 0.2], [pol(283, 1500), 360, 80, 0], [pol(251, 2300), 330, 48, 0.4]];
const HILLS_E = [[pol(82, 6800), 900, 235, 0.3], [pol(94, 8200), 800, 150, 0]];
function ground(x, z) {
  const d = river(x, z); if (d < 0) return -14;
  let h = 5 + smooth(0, 60, d) * 3;
  for (const [c, s, hh, r] of HILLS) h += gauss(x, z, c, s, hh, r) * (0.72 + 0.42 * fbm(x * 0.0032 + 3, z * 0.0032, 4));
  const L = Math.hypot(x, z); h += 134 * Math.exp(-Math.pow(L / 185, 2.0)) * (0.9 + 0.2 * noise(x * 0.012, z * 0.012)); // 발밑의 응봉산
  return h * smooth(0, 26, d) + 1.5;
}
const SEASON = (m) => (m === 12 || m <= 2 ? 'winter' : m <= 4 ? 'spring' : m <= 9 ? 'summer' : 'autumn');
const LAND = { winter: ['#5b5142', '#6d614e'], spring: ['#5a6b3a', '#76804a'], summer: ['#274a22', '#38602c'], autumn: ['#7a4c22', '#8e6a2c'] };

export class Seoul {
  constructor(o = {}) { this.o = o; this.name = 'live'; this.east = o.face === 'east'; this.a0 = this.east ? 67 : 200; }
  build(ctx) {
    RIVER = this.east ? RIVER_E : RIVER_W; HILLS = this.east ? HILLS_E : HILLS_W; const a0 = this.a0;
    const env = this.env = makeEnv(), S = this.scene = new T.Scene(), R = rng(20261223);
    this.cam = new T.PerspectiveCamera(36, 1.6, 2, 42000);
    this.sky = new Sky(env); S.add(this.sky.mesh);
    this.sky.u.moonR.value = 0.0085; this.buildStars(S, env);
    this.night = { value: 0 }; this.lit = { value: 0.6 };
    const now = this.now(), sea = this.season = SEASON(now.getMonth() + 1);
    const [g1, g2] = LAND[sea];
    // 땅: 가까울수록 촘촘한 극좌표 격자
    const land = this.polar(ground, 200, 320, a0 + 5, 40, this.east ? 13500 : 11000, a0 + 105);
    S.add(new T.Mesh(land, mat(env, { side: T.DoubleSide, u: { g1: { value: C(g1) }, g2: { value: C(g2) }, uN: this.night }, decl: 'uniform vec3 g1,g2; uniform float uN;',
      frag: `float hill=smoothstep(16.,36.,vP.y); float t=fbm(vP.xz*.022); float tr=vn(vP.xz*.09)*.6+vn(vP.xz*.21)*.4; vec3 city=mix(vec3(.10,.10,.10),vec3(.19,.185,.175),t); vec3 wood=mix(g1,g2,t)*(.35+.95*tr); vec3 alb=mix(city,wood,hill);
        float park=smoothstep(12.,9.,vP.y)*smoothstep(3.,6.,vP.y); alb=mix(alb,mix(g1,g2,.7)*(.7+.5*t),park*.8);
        alb=mix(alb,vec3(.86,.9,.97),uSnow*smoothstep(.2,.7,n.y+t*.4-.2)); alb*=mix(1.,.6,uWet); col=alb*light(normalize(n+vec3(tr-.5,0.,vn(vP.zx*.09)-.5)*hill*.9),1.);
        col+=vec3(1.,.62,.3)*uN*(1.-hill)*(.035+.12*smoothstep(.62,.9,vn(vP.xz*.03)))*.7;` })));
    S.children.at(-1).frustumCulled = false;
    this.mounts = ridges(env, this.east ? [[15800, 420, 0.06, '#4a5550', (a) => 330 * Math.exp(-Math.pow((a - 137) / 8, 2)) + 260 * Math.exp(-Math.pow((a - 112) / 9, 2))], [12500, 190, 0.09, '#46503f', (a) => 150 * Math.exp(-Math.pow((a - 150) / 9, 2))]] : [[15500, 760, 0.055, '#4a5550', (a) => 620 * Math.exp(-Math.pow((a - 214) / 7, 2)) + 330 * Math.exp(-Math.pow((a - 229) / 5, 2))], [11500, 300, 0.09, '#46503f']], { az0: a0 - 30, az1: a0 + 130, seed: 4 });
    S.add(this.mounts);
    this.buildCity(S, env, R);
    this.east ? this.buildLotte(S, env) : this.buildTower(S, env);
    this.lights = new Lights(env, 4200, { min: 3.4 });
    this.buildRoads(S, env, R);
    S.add(this.lights.mesh);
    // 강
    const rg = this.polar(() => 0, 90, 340, this.east ? 60 : 110, 300, 12500, this.east ? 250 : 305);
    this.water = new Water(env, rg, { level: 0, rough: 0.8, scale: 0.16, streak: 2.6, deep: '#10303c', res: 0.6 });
    S.add(this.water.mesh);
    this.buildFront(S, env, R, sea);
    this.rain = new Drift(env, 'rain', 2600, { box: [46, 30, 46] }); this.snow = new Drift(env, 'snow', 2200, { box: [50, 32, 50], size: 0.085 });
    this.rain.u.amt.value = this.snow.u.amt.value = 0;
    S.add(this.rain.mesh, this.snow.mesh);
    S.userData.noReflect = [this.rain.mesh, this.snow.mesh, this.front];
    this.at = -1e9; this.apply(true);
  }
  /** 별과 행성: 실제 자리. 도시 하늘이라 밝은 것만 보인다 */
  buildStars(S, env) {
    const n = 90, g = new T.BufferGeometry(); this.stA = new T.BufferAttribute(new Float32Array(n * 3), 3); this.stB = new T.BufferAttribute(new Float32Array(n * 4), 4); g.setAttribute('position', this.stA); g.setAttribute('sc', this.stB);
    this.stU = { on: { value: 0 }, px: { value: 1 } };
    const m = this.starMesh = new T.Points(g, new T.ShaderMaterial({ uniforms: { ...env, ...this.stU }, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: 'uniform float uTime,px; attribute vec4 sc; varying vec3 vC; void main(){ gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); float b=exp2(-(sc.w-1.)*.62); float low=1.-smoothstep(.0,9000.,position.y); vC=sc.rgb*min(b,3.2)*(1.+.22*low*sin(uTime*(3.+fract(sc.w*37.)*3.)+sc.w*91.))*smoothstep(-200.,2400.,position.y); gl_PointSize=px*clamp(1.7+b*.85,1.8,5.6); }',
      fragmentShader: 'uniform float on; varying vec3 vC; void main(){ float r=length(gl_PointCoord*2.-1.); gl_FragColor=vec4(vC*on*(exp(-r*r*5.)*1.3),1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
    m.frustumCulled = false; m.renderOrder = -9; S.add(m);
  }
  setStars(now, off, on) {
    this.stU.on.value = on; this.starMesh.visible = on > 0.01; if (on <= 0.01) return;
    const D = 34000; let i = 0; const put = (p, c) => { const d = dirOf(p.az + off, p.alt); this.stA.setXYZ(i, d.x * D, p.alt > -1 ? d.y * D : -D, d.z * D); this.stB.setXYZW(i++, c.r, c.g, c.b, p.mag); };
    for (const s of starsNow(now)) put(s, C(s.c < 0 ? '#dfe9ff' : '#ffffff').lerp(C(s.c < 0 ? '#a9c4ff' : '#ffb37a'), Math.abs(s.c)));
    for (const p of planetsNow(now)) put(p, C(p.col));
    while (i < 90) { this.stA.setXYZ(i, 0, -D, 0); this.stB.setXYZW(i++, 0, 0, 0, 9); }
    this.stA.needsUpdate = this.stB.needsUpdate = true;
  }
  now() { return this.o.date ? new Date(this.o.date) : new Date(); }
  /** 카메라 둘레 부채꼴 격자(방위 a0~a1, 거리 d0~d1을 지수로) */
  polar(h, nr, na, a0, d0, d1, a1 = 305) {
    const pos = new Float32Array((nr + 1) * (na + 1) * 3), idx = []; let o = 0;
    for (let i = 0; i <= nr; i++) { const d = d0 * Math.pow(d1 / d0, i / nr); for (let j = 0; j <= na; j++, o += 3) { const [x, z] = pol(lerp(a0, a1, j / na), d); pos[o] = x; pos[o + 1] = h(x, z); pos[o + 2] = z; } }
    for (let i = 0; i < nr; i++) for (let j = 0; j < na; j++) { const a = i * (na + 1) + j, b = a + 1, c = a + na + 1; idx.push(a, b, c, b, c + 1, c); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('uv', new T.BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  buildCity(S, env, R) {
    const B = []; // [x, z, w, h, d, rot, type, 색]
    const occ = new Map(), key = (x, z) => `${Math.floor(x / 34)},${Math.floor(z / 34)}`;
    const free = (x, z, r) => { for (let i = -r; i <= r; i += 34) for (let j = -r; j <= r; j += 34) if (occ.has(key(x + i, z + j))) return false; return true; };
    const take = (x, z, r) => { for (let i = -r; i <= r; i += 34) for (let j = -r; j <= r; j += 34) occ.set(key(x + i, z + j), 1); };
    const APT = ['#d9d5cb', '#cfd2d3', '#e0dccf', '#c8c3ba', '#d5cfc6'], OFF = ['#5d7386', '#4a5f70', '#7c8b96', '#3f5262', '#8d9aa2'], LOW = ['#9a6f58', '#a88a72', '#8f8a84', '#b3a596', '#7d5b4b', '#a5a29b'];
    const pick = (a) => C(a[R() * a.length | 0]).multiplyScalar(0.72 + R() * 0.22);
    // 아파트 단지: 같은 동을 나란히
    const complex = (az, dist, rows, cols, H, rot, gap = 62) => {
      const [cx, cz] = pol(az, dist), col = pick(APT), c = Math.cos(rot), s = Math.sin(rot), W = 46 + R() * 18;
      for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const u = (j - (cols - 1) / 2) * (W + 16) + (i % 2) * 14, v = (i - (rows - 1) / 2) * gap, x = cx + u * c - v * s, z = cz + u * s + v * c; if (river(x, z) < 46 || !free(x, z, 17)) continue; if (Math.hypot(x, z) < 620) continue; const g = ground(x, z); if (g > 75) continue; B.push([x, z, W, H * (0.88 + 0.2 * R()), 12.5, rot, 0, col, g]); take(x, z, 26); }
    };
    if (this.east) this.eastCity(complex, B, take, R, pick, OFF); else {
    // 강남 쪽 강변(압구정·반포)
    for (let k = 0; k < 15; k++) { const az = lerp(200, 236, k / 14), base = az < 226 ? lerp(1830, 2320, (az - 200) / 26) : lerp(2500, 4700, (az - 226) / 10); for (let r = 0; r < 3; r++) complex(az + R() * 2, base + r * 330 + R() * 90, 3, 4, r === 0 ? 42 + R() * 60 : 38 + R() * 35, (225 - 90) * Math.PI / 180 + (R() - 0.5) * 0.3); }
    // 옥수·한남 쪽 언덕 아파트
    for (const [az, d, r, c, H, a] of [[262, 1010, 3, 3, 62, 0.5], [271, 1180, 3, 4, 72, 0.4], [280, 1000, 3, 4, 66, 0.7], [255, 1330, 2, 4, 58, 0.55], [266, 1560, 3, 3, 54, 0.4], [247, 1580, 2, 3, 95, 0.7], [276, 1700, 3, 4, 50, 0.2], [249, 2050, 2, 3, 48, 0.8], [287, 1350, 3, 3, 74, 0.1], [243, 2700, 2, 4, 70, 0.8]]) complex(az, d, r, c, H, a, 56);
    // 높은 건물: 강남·용산·여의도·성수
    }
    const tower = (az, d, w, h, dd, t = 1) => { const [x, z] = pol(az, d); if (river(x, z) < 30) return; B.push([x, z, w, h, dd, R() * 0.6, t, pick(OFF), ground(x, z)]); take(x, z, 40); };
    if (this.east) this.eastTowers(tower, R); else {
    for (let k = 0; k < 95; k++) { const az = 200 + R() * 28; tower(az, 3000 + R() * 3600, 34 + R() * 26, 70 + Math.pow(R(), 3) * 170, 30 + R() * 20); }
    for (let k = 0; k < 34; k++) tower(244.5 + R() * 6, 4600 + R() * 1500, 34 + R() * 26, 90 + R() * 130, 34);
    for (const [a, h] of [[240.4, 265], [240.9, 320], [241.5, 330], [242.2, 250], [242.8, 285]]) tower(a, 8300, 60, h, 50);
    for (let k = 0; k < 46; k++) tower(264 + R() * 22, 4300 + R() * 1500, 34 + R() * 20, 70 + R() * 90, 30);
    }
    // 낮은 집들
    let tries = 0, n = 0; this.occ = occ; this.occKey = key;
    while (n < 5200 && tries++ < 26000) { const az = this.a0 - 4 + R() * 100, d = 700 + Math.pow(R(), 1.2) * 5200, [x, z] = pol(az, d); if (river(x, z) < 42 || occ.has(key(x, z)) || this.park(az, d)) continue; const g = ground(x, z); if (g > 52 && !(g < 80 && R() < 0.25)) continue; const w = 11 + R() * 12; B.push([x, z, w, 7 + R() * 9 + (R() < 0.07 ? 18 : 0), 10 + R() * 9, R() * 3.1, 2, pick(LOW), g]); if (R() < 0.35) occ.set(key(x, z), 1); n++; }
    this.B = B; if (this.planOnly) return;
    const g = new T.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0);
    const N = B.length, size = new Float32Array(N * 4), col = new Float32Array(N * 3), M = new T.Matrix4(), q = new T.Quaternion();
    const m = mat(env, { u: { uN: this.night, uLit: this.lit }, decl: 'uniform float uN,uLit; varying vec3 vC; varying vec4 vS; varying vec3 vQ; varying vec3 vO;', vdecl: 'attribute vec4 iS; attribute vec3 iC;',
      vert: 'vC=iC; vS=iS; vQ=position*vec3(iS.x,iS.y,iS.z); vO=normal;',
      frag: `float ty=floor(vS.w*4.); float seed=fract(vS.w*4.)*97.; vec3 A=abs(vO); vec3 L=light(n,1.); float ao=.5+.5*smoothstep(0.,26.,vQ.y); vec3 V=normalize(vP-cameraPosition);
        if(A.y>.5){ float e=h21(floor(vQ.xz/5.)+seed); col=vC*.62*(.75+.35*e)*L; col=mix(col,vec3(.86,.9,.97)*L,uSnow*.9); }
        else { float u=(A.x>.5?vQ.z:vQ.x)+300.; float sid=(A.x>.5?1.:0.)+(vO.x+vO.z>0.?2.:0.); bool endw=ty<.5&&A.x>.5; vec2 cell=ty<.5?vec2(4.4,2.9):ty<1.5?vec2(3.2,3.9):vec2(3.4,3.1);
          vec2 g=vec2(u,vQ.y)/cell; vec2 id=floor(g),f=fract(g); vec2 fw=fwidth(g); float blur=smoothstep(.16,.62,max(fw.x,fw.y));
          vec2 lo=ty<.5?vec2(.10,.30):ty<1.5?vec2(.05,.10):vec2(.26,.32),hi=ty<.5?vec2(.90,.86):ty<1.5?vec2(.95,.92):vec2(.74,.80);
          vec2 s=smoothstep(lo-fw*.7,lo+fw*.7,f)*(1.-smoothstep(hi-fw*.7,hi+fw*.7,f)); float win=s.x*s.y; float fade=mix(1.,.42,blur); float area=(hi.x-lo.x)*(hi.y-lo.y); win=mix(win,area,blur); if(endw) win*=.0;
          if(vQ.y>vS.y-1.6) win=0.;
          vec3 wall=vC; if(ty<.5){ wall*=.94+.06*step(.12,f.y); if(endw&&vQ.y>vS.y*.80&&abs(vQ.z)<3.2) wall=mix(wall,vec3(.16,.27,.42)+.25*h11(seed)*vec3(1.,-.4,-.8),.75); }
          vec3 r=reflect(V,n); vec3 skyR=mix(uFog,uSky*1.5,clamp(r.y*1.6+.25,0.,1.))+uSunCol*pow(max(dot(r,uSun),0.),40.)*1.6;
          vec3 glass=mix(vec3(.05,.07,.09),skyR,ty<.5?.22:ty<1.5?.52:.18);
          col=mix(wall*L*ao*(1.-.35*uWet),glass*(.55+.45*ao),win);
          float hsh=h21(id+seed+sid*13.7), on=ty<1.5?uLit*(ty<.5?1.:.8):uLit*.75; float row=ty>.5&&ty<1.5?step(h21(vec2(id.y,seed)),uLit*.5):0.;
          float lit=max(step(hsh,on),row); lit=mix(lit,on*(ty>.5&&ty<1.5?1.4:1.),blur); float warm=mix(h21(id*1.3+seed+5.),.45,blur); vec3 lc=mix(vec3(1.,.52,.20),vec3(1.,.80,.55),smoothstep(.15,.8,warm)); if(warm>.86) lc=vec3(.86,.95,1.); if(ty>.5&&ty<1.5) lc=mix(lc,vec3(.78,.90,1.),.45);
          col+=lc*lit*win*uN*mix(.12+1.35*pow(h21(id+seed*2.),1.7),.08+1.5*pow(h21(floor(g/3.)+seed),3.5),blur)*1.55*fade; col*=mix(1.,.80+.42*exp(-vQ.y*.09),uN); col+=vC*vec3(1.,.60,.30)*uN*.20*exp(-vQ.y*.085);
          if(ty<.5&&vQ.y>vS.y-1.6) col+=vec3(1.,.75,.45)*uN*.10; }` });
    const mesh = new T.InstancedMesh(g, m, N); mesh.frustumCulled = false;
    B.forEach(([x, z, w, h, d, rot, t, c, gy], i) => { mesh.setMatrixAt(i, M.compose(V3(x, gy - 4, z), q.setFromAxisAngle(V3(0, 1, 0), -rot), V3(w, h + 4, d))); size.set([w, h + 4, d, (t + 0.02 + R() * 0.96) / 4], i * 4); c.toArray(col, i * 3); });
    g.setAttribute('iS', new T.InstancedBufferAttribute(size, 4)); g.setAttribute('iC', new T.InstancedBufferAttribute(col, 3));
    S.add(mesh);
    this.tops = B.filter((b) => b[6] === 1 && b[3] > 120 && b[3] < 900).map((b) => [b[0], b[8] + b[3] + 3, b[1]]);
  }
  /** 서울숲(동쪽 풍경에서 강 왼쪽의 숲) */
  park(az, d) { return this.east && az > 97 && az < 113 && d > 1050 && d < 2050; }
  /** 성수·자양(왼쪽), 압구정·청담·잠실(강 건너) 아파트 */
  eastCity(complex, B, take, R) {
    for (const [az, d, r, c, H, a] of [[72, 960, 3, 4, 62, 0.3], [82, 900, 3, 4, 74, 0.5], [91, 960, 3, 4, 64, 0.4], [76, 1300, 3, 5, 58, 0.3], [87, 1420, 3, 5, 70, 0.5], [94, 1750, 2, 4, 62, 0.4], [70, 1700, 3, 5, 60, 0.4], [101, 870, 3, 5, 54, 0.45], [112, 850, 3, 4, 50, 0.35], [122, 860, 2, 4, 46, 0.5], [131, 830, 2, 3, 40, 0.4], [96, 2500, 3, 4, 72, 0.4], [102, 2900, 3, 4, 78, 0.5], [106, 3700, 3, 5, 84, 0.4], [107, 4700, 3, 5, 88, 0.4]]) complex(az, d, r, c, H, az * Math.PI / 180 - a, 58);
    for (let k = 0; k < 17; k++) { const az = lerp(124, 166, k / 16), base = az < 138 ? lerp(3550, 2200, (az - 124) / 14) : lerp(2200, 1750, (az - 138) / 28); for (let r = 0; r < 3; r++) complex(az + R() * 2, base + r * 330 + R() * 90, 3, 4, r === 0 ? 44 + R() * 30 : 40 + R() * 45, (az - 25) * Math.PI / 180 + (R() - 0.5) * 0.3); }
    // 잠실: 타워 앞 강변의 고층 단지
    for (const [az, d, H] of [[120.2, 5050, 108], [121.4, 5250, 100], [124.6, 5000, 112], [126.2, 5150, 104], [127.8, 4950, 96], [129.6, 5100, 100], [119, 5700, 92], [131.6, 4900, 88]]) complex(az, d, 3, 4, H, 1.75, 60);
  }
  eastTowers(tower, R) {
    // 서울숲 옆 초고층 셋과 성수
    for (const [a, d, w, h] of [[95.4, 2120, 42, 172], [96.9, 2200, 42, 172], [98.4, 2280, 42, 172], [91.6, 1980, 46, 196], [93.4, 2050, 46, 196], [89.4, 2300, 50, 160]]) tower(a, d, w, h, w * 0.8);
    for (let k = 0; k < 46; k++) tower(74 + R() * 30, 2300 + R() * 2400, 34 + R() * 24, 50 + R() * 70, 32);
    for (let k = 0; k < 80; k++) tower(126 + R() * 36, 3700 + R() * 2600, 34 + R() * 26, 66 + Math.pow(R(), 3) * 150, 30 + R() * 20);
    for (let k = 0; k < 40; k++) tower(103 + R() * 9, 5600 + R() * 2600, 40 + R() * 26, 80 + R() * 60, 34);
  }
  /** 롯데월드타워: 555m. 모서리가 둥근 네모가 위로 가며 휘어 좁아지고, 마주 보는 두 모서리의 홈이 꼭대기에서 벌어져 두 갈래가 된다 */
  buildLotte(S, env) {
    const [x, z] = LOTTE, y = ground(x, z) - 4, H = 555, NS = 128, NV = 96, SEAM = [0, NS / 2];
    // 높이별 반폭(사진에서 잰 비례, 바닥 모서리 쪽 폭 = 1)
    const P = [[0, 1], [0.12, 1], [0.24, 0.985], [0.36, 0.95], [0.48, 0.87], [0.58, 0.775], [0.68, 0.665], [0.77, 0.56], [0.85, 0.455], [0.905, 0.385], [0.95, 0.335], [1, 0.29]];
    const wid = (v) => { let i = 0; while (i < P.length - 2 && P[i + 1][0] < v) i++; const a = P[Math.max(0, i - 1)][1], b = P[i][1], c = P[i + 1][1], d = P[Math.min(P.length - 1, i + 2)][1], t = (v - P[i][0]) / (P[i + 1][0] - P[i][0]); return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); };
    const pos = [], uv = [], idx = [], face = Math.atan2(-z, -x); // 홈 하나가 이쪽(북서)을 본다
    for (let j = 0; j <= NV; j++) { const v = j / NV, r = 47 * wid(v); for (let i = 0; i <= NS; i++) { const a = (i / NS) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), n = 2.9, u = a - Math.PI / 4, q = Math.pow(Math.pow(Math.abs(Math.cos(u)), n) + Math.pow(Math.abs(Math.sin(u)), n), -1 / n) / 1.19; pos.push(c * q * r, v * H, s * q * r); uv.push(i / NS, v); } }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NS; i++) { const a = j * (NS + 1) + i, b = a + 1, c = a + NS + 1; idx.push(a, c, b, b, c, c + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = mat(env, { side: T.DoubleSide, u: { uN: this.night, uLit: this.lit }, decl: 'uniform float uN,uLit;', frag: `
      float h=vL.y, R=length(vL.xz); float su=min(vU.x,1.-vU.x), sd=min(su,abs(vU.x-.5)); float dS=sd*6.2832*R; // 홈까지의 거리(m)
      float crown=smoothstep(498.,500.,h), gap=mix(1.7,5.2,smoothstep(470.,505.,h)); if(h>503.&&dS<gap+1.2) discard;
      vec3 V=normalize(vP-cameraPosition), L=light(n,1.), r=reflect(V,n); float fr=pow(1.-max(dot(-V,n),0.),3.);
      vec3 sk=mix(uFog*1.05,uSky*1.7,clamp(r.y*1.5+.3,0.,1.))+uSunCol*pow(max(dot(r,uSun),0.),24.)*1.1;
      vec3 glass=mix(vec3(.20,.24,.28)*L,sk,.52+.35*fr);
      // 세로 살(1.6m)과 층(4.5m)
      float px=fwidth(vU.x*6.2832*R), fin=vU.x*112.; float ff=fwidth(fin); float fl=smoothstep(.62,.80,abs(fract(fin)-.5)*2.)*(1.-smoothstep(.35,.9,ff)); fl=mix(fl,.28,smoothstep(.35,.9,ff));
      vec3 metal=vec3(.66,.66,.65)*L; col=mix(glass*.68,metal,fl*.66);
      float fy=h/4.5, fw=fwidth(fy), slab=smoothstep(.78,.86,fract(fy))*(1.-smoothstep(.3,.9,fw)); col*=1.-.16*slab;
      // 기계층: 짧은 가로 살창 묶음
      float seg=floor(vU.x*8.), sx=fract(vU.x*8.), zone=floor(h/55.); float off=h21(vec2(seg,zone)); float yy=h-(zone*55.+14.+off*22.); float lou=step(0.,yy)*step(yy,13.5)*step(.30,fract(yy/4.5))*step(.32,sx)*step(sx,.68)*step(h,470.); col*=1.-.42*lou;
      col*=1.-.5*(1.-smoothstep(gap*.55,gap,dS)); // 홈
      float edge=smoothstep(gap+2.6,gap+1.6,dS)*smoothstep(gap*.8,gap+.3,dS); col=mix(col,vec3(.86)*L,edge*.7);
      if(h>503.){ // 왕관: 비스듬한 철골 사이로 하늘이 비친다
        float q=(vU.x*8.), w=h/13.; float d1=abs(fract(q+w*.5)-.5), d2=abs(fract(q-w*.5)-.5); float bar=max(smoothstep(.42,.46,max(d1,d2)),smoothstep(.36,.5,abs(fract(h/6.5)-.5))); float bl=smoothstep(.25,.8,fwidth(h/6.5)); bar=mix(bar,.62,bl); col=mix(sk*.72+.04*L,vec3(.84,.84,.82)*L,bar); }
      // 밤: 층마다 켜진 창, 환한 층 띠, 홈을 따라 오르는 흰 선, 왕관 조명
      vec2 id=vec2(floor(vU.x*56.),floor(fy)); float bl=smoothstep(.4,1.4,max(fw,fwidth(vU.x*56.))); float on=step(h21(id+7.),uLit*.30); float run=step(h21(vec2(floor(vU.x*13.),id.y+3.)),uLit*.13); float band=max(step(abs(id.y-51.),1.)*.75,max(step(abs(id.y-68.),1.),step(abs(id.y-104.),3.)*step(.3,h21(vec2(id.y,2.))))); 
      float lit=max(max(on*.55,run*.8),band); lit=mix(lit,max(band*.7,uLit*.22+run*.35),bl); vec3 lc=mix(vec3(1.,.86,.66),vec3(.86,.93,1.),h21(vec2(id.y,9.))); if(h<500.) col+=lc*lit*uN*.95*(1.-.5*fl)*(1.-slab*.7)*smoothstep(gap,gap+1.,dS);
      col+=vec3(.92,.96,1.)*uN*edge*1.25; col+=vec3(.07,.10,.17)*uN*(.35+fl*.6); if(h>498.) col+=mix(vec3(.55,.75,1.),vec3(1.,.96,.9),smoothstep(505.,555.,h))*uN*.62;` });
    const me = new T.Mesh(g, m), G = new T.Group(); me.rotation.y = -face; G.add(me);
    const std = (c, k = 0) => mat(env, { u: { uN: this.night, cc: { value: C(c) } }, decl: 'uniform float uN; uniform vec3 cc;', frag: `col=cc*light(n,1.)+cc*vec3(1.,.85,.6)*uN*${(0.18 + k).toFixed(2)};` });
    const roof = new T.Mesh(new T.CylinderGeometry(15, 16, 9, 24), std('#8d9296', 0.3)); roof.position.y = 498; G.add(roof);
    // 아래 롯데월드몰
    for (const [mx, mz, w, h, d, r] of [[-105, 40, 150, 48, 100, 0.2], [70, 105, 170, 42, 110, 0.6]]) { const b = new T.Mesh(new T.BoxGeometry(w, h, d), std('#c9cbc9', 0.25)); b.position.set(mx, h / 2, mz); b.rotation.y = r; G.add(b); }
    G.position.set(x, y, z); G.traverse((o) => { o.frustumCulled = false; }); S.add(G); this.focus = [x, y, z, H];
    this.towerLights = []; for (const v of [0.12, 0.27, 0.42, 0.57, 0.72, 0.88, 0.995]) { const r = 47 * wid(v) * (v > 0.9 ? 0.8 : 1.0); for (const k of [-1, 1]) this.towerLights.push([x + Math.cos(face + k * Math.PI / 2) * r, y + v * H, z + Math.sin(face + k * Math.PI / 2) * r]); }
  }
  /** 남산서울타워: 236.7m(콘크리트 기둥, 두 단 전망대, 붉은색·흰색 철탑)와 옆의 송신탑 */
  buildTower(S, env) {
    const G = new T.Group(), [x, z] = NAMSAN, y = ground(x, z) + 3, s = 1.12;
    this.tw = { value: C('#7fb4ff') };
    const conc = mat(env, { u: { uN: this.night, tw: this.tw }, decl: 'uniform float uN; uniform vec3 tw;', frag: 'vec3 a=vec3(.84,.83,.79)*(.94+.06*vn(vL.xy*.3))*(1.-.05*step(.93,fract(vL.y/3.))); col=a*light(n,1.); col+=tw*uN*.62*(.55+.45*smoothstep(180.,0.,vL.y))*(.6+.4*max(n.x,0.));' });
    // 전망대: 가로 창 띠 rows줄, 세로 창살 48개
    const pod = (y0, y1, rows) => mat(env, { u: { uN: this.night, tw: this.tw }, decl: 'uniform float uN; uniform vec3 tw;', frag: `float a=atan(vL.z,vL.x)*24./3.1416; float fa=fwidth(a); float mul=mix(smoothstep(.10,.20,fract(a)),.85,smoothstep(.3,.8,fa)*1.); float t=(vL.y-${y0.toFixed(1)})/${(y1 - y0).toFixed(1)}*${rows}.; float ft=fwidth(t); float w=smoothstep(.30,.30+max(.06,ft),fract(t))*step(0.,t)*step(t,${rows}.)*step(-.4,n.y); w=mix(w,.62*step(0.,t),smoothstep(.45,1.,ft)); w*=mul;
      vec3 V=normalize(vP-cameraPosition), r=reflect(V,n); vec3 shell=vec3(.70,.71,.67)*light(n,1.); vec3 gl=vec3(.10,.14,.16)*light(n,1.)+uSky*(.25+.25*max(r.y,0.)); if(n.y<-.4){ shell*=.42*(.7+.3*step(.4,fract(length(vL.xz)*.6))); w=0.; } col=mix(shell,gl,w);
      col+=mix(vec3(1.,.80,.52),tw,.25)*uN*w*(.35+.75*h11(floor(a/3.)+floor(t)*17.)); col+=tw*uN*(1.-w)*(n.y<-.4?.34:.20);` });
    const plain = mat(env, { u: { uN: this.night, tw: this.tw }, decl: 'uniform float uN; uniform vec3 tw;', frag: 'col=vec3(.62,.63,.61)*light(n,1.)*(.85+.15*step(.5,fract(vL.y*.5)))+tw*uN*.18;' });
    // 철탑: 붉은색·흰색 띠, 안이 비치는 격자. 아래 몸통에서 위 은색 안테나까지
    const mast = (y0, tilt, bands) => mat(env, { side: T.DoubleSide, u: { uN: this.night }, decl: 'uniform float uN;', frag: `float h=vL.y, a=atan(vL.z,vL.x)/1.5708; float q=h/5.; float d1=abs(fract(a+q)-.5), d2=abs(fract(a-q)-.5); float bar=max(smoothstep(.34,.42,max(d1,d2)),max(smoothstep(.36,.46,abs(fract(a)-.5)),smoothstep(.40,.47,abs(fract(q)-.5)))); float bl=smoothstep(.12,.45,fwidth(q)); if(bl<.6&&bar<.3) discard; float rd=0.; ${bands.map(([a, b]) => `rd=max(rd,step(${a.toFixed(1)},h)*step(h,${b.toFixed(1)}));`).join('')} vec3 alb=mix(vec3(.84,.83,.79),vec3(.74,.10,.09),rd); col=alb*light(n,1.)*mix(1.,.86,bl)+alb*uN*.30;` });
    const lathe = (pts, m) => { const me = new T.Mesh(new T.LatheGeometry(pts.map(([r, h]) => new T.Vector2(r, h)), 40), m); G.add(me); return me; };
    const ring = (r, h, t = 0.8, m = plain) => lathe([[r * 0.5, h - t], [r, h - t], [r, h + t], [r * 0.5, h + t]], m);
    lathe([[17, -8], [17, 7], [12, 7.5], [12, 13]], plain); ring(11.5, 14.5, 1.1); // 밑동과 둘레 난간
    lathe([[6.3, 0], [6.3, 16], [6.0, 60], [6.0, 84]], conc);
    const lower = pod(88.5, 103, 4), upper = pod(105, 118.5, 3);
    lathe([[6, 82.5], [7.5, 83], [15.6, 87.6], [17.2, 88.5]], lower); lathe([[17.2, 88.5], [17.3, 95], [17.2, 103]], lower); lathe([[17.2, 103], [16.6, 104], [14.6, 104.6]], plain);
    lathe([[14.6, 105], [14.7, 112], [14.6, 118.5]], upper); lathe([[14.6, 118.5], [14, 119.6], [10, 120.4]], plain);
    lathe([[9.6, 120], [9.4, 123.5], [10.4, 124], [10.4, 125], [8.2, 125.6], [7.8, 129.5], [8.6, 130], [8.6, 131], [4, 131.4]], plain);
    lathe([[4.4, 131], [3.7, 146], [3.3, 158], [2.7, 170]], mast(0, 0, [[131, 146], [160, 171]])); ring(4.8, 146.5, 0.6); ring(4.5, 171, 0.7);
    lathe([[2.5, 171], [2.0, 196]], mast(0, 0, [[183, 197]])); ring(3.6, 197, 0.7);
    const sil = mat(env, { u: { uN: this.night }, decl: 'uniform float uN;', frag: 'col=mix(vec3(.62,.66,.70),vec3(.34,.38,.44),step(.5,fract(vL.y/4.))*.6)*light(n,1.)+vec3(.3,.36,.45)*uN*.4;' });
    lathe([[1.5, 197], [1.6, 214], [1.1, 214.5], [0.85, 236.7]], sil);
    // 옆 송신탑(실물도 타워 오른쪽 비탈에 선다)
    { const [mx, mz] = pol(264.9, 3040), my = ground(mx, mz) - y; const m = lathe([[3.6, 0], [3.0, 40], [2.0, 84], [1.1, 86], [0.9, 112]], mast(0, 0, [[34, 62], [88, 112]])); m.position.set((mx - x) / s, my / s, (mz - z) / s); }
    G.position.set(x, y, z); G.scale.setScalar(s);
    G.traverse((o) => { o.frustumCulled = false; });
    S.add(G); this.focus = [x, y, z, 237 * s]; this.towerLights = [[x, y + 236.7 * s, z], [x, y + 197 * s, z], [x, y + 171 * s, z]];
  }
  buildRoads(S, env, R) {
    // 다리: 강 가운데 줄의 자리와 건너는 방향
    const boxes = [], add = (x, y, z, w, h, d, rot, c, em = 0) => boxes.push([x, y, z, w, h, d, rot, C(c), em]);
    this.paths = [];
    const at = (i, t) => { const [a, b] = [RIVER[i], RIVER[i + 1]]; return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), Math.atan2(b[1] - a[1], b[0] - a[0]), lerp(a[2], b[2], t)]; };
    const LAMP = [];
    const bridge = (i, t, kind) => {
      const [cx, cz, dir, hw] = at(i, t), rot = dir + Math.PI / 2, L = hw * 2 + 130, c = Math.cos(rot), s = Math.sin(rot), H = kind === 'truss' ? 19 : 17;
      const P = (u, v = 0) => [cx + u * c - v * s, cz + u * s + v * c];
      add(cx, H, cz, L, 2.6, kind === 'truss' ? 24 : 27, rot, kind === 'truss' ? '#7d8a86' : '#a9aaa6', 0.05);
      const step = kind === 'truss' ? 76 : 58;
      for (let u = -L / 2 + 40; u < L / 2 - 20; u += step) { const [x, z] = P(u); add(x, H / 2 - 4, z, 6, H + 6, 19, rot, '#b0aea6', 0.1); }
      if (kind === 'truss') { // 동호대교: 가운데 지하철이 지나는 붉은 트러스
        for (const v of [-6, 6]) { const [x, z] = P(0, v); add(x, H + 11, z, L * 0.84, 0.9, 0.9, rot, '#c2532e'); add(x, H + 2.2, z, L * 0.84, 0.9, 0.9, rot, '#c2532e'); for (let u = -L * 0.42; u < L * 0.42; u += 9) { const [px, pz] = P(u, v); add(px, H + 6.6, pz, 0.6, 9, 0.6, rot, '#b84c2a'); const [qx, qz] = P(u + 4.5, v); boxes.push([qx, H + 6.6, qz, 0.55, 12.4, 0.55, rot, C('#b84c2a'), 0, (Math.round(u / 9) % 2 ? 1 : -1) * 0.8]); } }
      }
      for (let u = -L / 2; u <= L / 2; u += 34) for (const v of [-12, 12]) { const [x, z] = P(u, v); LAMP.push([x, H + 9.5, z, 3.4, '#ffc27a', 0.9]); }
      if (kind === 'banpo') for (let u = -L / 2 + 60; u < L / 2 - 60; u += 11) { const [x, z] = P(u, 14); LAMP.push([x, H - 3, z, 2.6, new T.Color().setHSL(((u / L + 0.5) * 0.85 + 0.55) % 1, 0.75, 0.55), 0.8]); }
      const A = P(-L / 2), Bp = P(L / 2);
      for (const v of [-8.5, -4.5, 4.5, 8.5]) this.paths.push({ pts: [P(-L / 2 + 4, v), P(L / 2 - 4, v)], y: () => H + 2.6, top: H + 1.3, dir: v < 0 ? 1 : -1, n: 11, v: 13 });
      return [A, Bp];
    };
    if (this.east) { bridge(4, 0.42, 'truss'); bridge(3, 0.35, 'girder'); bridge(2, 0.35, 'girder'); bridge(1, 0.75, 'girder'); bridge(1, 0.3, 'girder'); } else { bridge(2, 0.62, 'truss'); bridge(3, 0.55, 'girder'); bridge(4, 0.42, 'banpo'); bridge(5, 0.35, 'girder'); bridge(1, 0.75, 'girder'); }
    // 강변도로: 양쪽 강가를 따라
    const bank = (side, off) => { const pts = []; for (let i = 0; i < RIVER.length - 1; i++) for (let k = 0; k < 12; k++) { const [x, z, dir, hw] = at(i, k / 12); const nx = -Math.sin(dir) * side, nz = Math.cos(dir) * side; pts.push([x + nx * (hw + off), z + nz * (hw + off)]); } return pts; };
    for (const side of [-1, 1]) {
      const mid = bank(side, 24);
      for (let i = 0; i < mid.length - 1; i++) { const [ax, az] = mid[i], [bx, bz] = mid[i + 1], L = Math.hypot(bx - ax, bz - az), rot = Math.atan2(bz - az, bx - ax); if (Math.hypot(ax, az) > 6500) continue; add((ax + bx) / 2, 8.4, (az + bz) / 2, L + 8, 1.6, 30, rot, '#55565a', 0.02); for (let u = 0; u < L; u += 42) { const t = u / L; LAMP.push([lerp(ax, bx, t), 19, lerp(az, bz, t), 3.6, '#ffbe72', 0.85]); } }
      for (const off of [14, 18, 22, 27, 31, 35]) this.paths.push({ pts: bank(side, off), y: () => 10.2, top: 9.2, dir: (off < 24 ? 1 : -1) * side, n: 78, v: 19 });
    }
    this.boxes = boxes; this.LAMP = LAMP; if (this.planOnly) return;
    const g = new T.BoxGeometry(1, 1, 1), N = boxes.length, col = new Float32Array(N * 3), em = new Float32Array(N), M = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler();
    const mesh = new T.InstancedMesh(g, mat(env, { u: { uN: this.night }, decl: 'uniform float uN; varying vec3 vC; varying float vE;', vdecl: 'attribute vec3 iC; attribute float iE;', vert: 'vC=iC; vE=iE;', frag: 'vec3 a=mix(vC,vec3(.85,.88,.94),uSnow*step(.5,n.y)*.8); col=a*light(n,1.)*(1.-.35*uWet)+vC*vec3(1.,.72,.42)*uN*(.22+vE*2.);' }), N);
    boxes.forEach(([x, y, z, w, h, d, rot, c, k, tilt = 0], i) => { mesh.setMatrixAt(i, M.compose(V3(x, y, z), q.setFromEuler(e.set(0, -rot, tilt, 'YXZ')), V3(w, h, d))); c.toArray(col, i * 3); em[i] = k; });
    g.setAttribute('iC', new T.InstancedBufferAttribute(col, 3)); g.setAttribute('iE', new T.InstancedBufferAttribute(em, 1)); mesh.frustumCulled = false;
    S.add(mesh);
    // 빛점 배치: 앞쪽은 고정(가로등·항공등), 뒤쪽은 차
    let i = 0; const L = this.lights;
    for (const [x, y, z, s, c, k] of LAMP) if (i < 2300) L.set(i++, x, y, z, s, typeof c === 'string' ? C(c) : c, k);
    // 동네 가로등
    for (let k = 0; k < 900 && i < 3100; k++) { const [x, z] = pol(this.a0 + R() * 95, 600 + Math.pow(R(), 1.4) * 4300); if (river(x, z) < 50) continue; const gy = ground(x, z); if (gy > 110) continue; L.set(i++, x, gy + 7, z, 1.5, C(R() < 0.7 ? '#ffb469' : '#dfeaff'), 0.55); }
    this.air = i; for (const p of [...this.towerLights, ...this.tops.slice(0, 40)]) L.set(i++, ...p, 3, C('#ff2a18'), 1);
    this.airN = i - this.air; this.car0 = i; this.cars = [];
    for (const p of this.paths) { const len = [0]; for (let k = 1; k < p.pts.length; k++) len.push(len[k - 1] + Math.hypot(p.pts[k][0] - p.pts[k - 1][0], p.pts[k][1] - p.pts[k - 1][1])); p.len = len; const tot = len.at(-1); for (let k = 0; k < p.n && i < L.n; k++, i++) this.cars.push({ p, s: R() * tot, v: p.v * (0.8 + R() * 0.45), i, tot }); }
    for (; i < L.n; i++) L.set(i, 0, -500, 0, 0, C('#000'));
    // 차 모양: 몸통과 유리창이 있는 지붕. 멀어서 작게 보이므로 실제의 1.7배. 건물에 가리는 것은 깊이 검사가 맡는다
    { const A = new T.BoxGeometry(1, 0.55, 1).toNonIndexed().translate(0, 0.275, 0), B = new T.BoxGeometry(0.56, 0.45, 0.86).toNonIndexed().translate(-0.05, 0.775, 0), cg = new T.BufferGeometry(), cn = this.cars.length, cc = new Float32Array(cn * 3), PAINT = ['#eceae4', '#eceae4', '#2a2d31', '#b9bdc0', '#8f9498', '#8a2a22', '#2f4f7a', '#d98a2b'].map(C), BUS = ['#2b62b0', '#3f8a4a'].map(C);
      for (const k of ['position', 'normal']) cg.setAttribute(k, new T.BufferAttribute(Float32Array.of(...A.attributes[k].array, ...B.attributes[k].array), 3)); A.dispose(); B.dispose();
      this.cars.forEach((k, j) => { const bus = R() < 0.08; k.sz = bus ? [13, 4, 3.6] : [7.8, 2.6, 3.2]; (bus ? BUS[R() * 2 | 0] : PAINT[R() * PAINT.length | 0]).toArray(cc, j * 3); });
      cg.setAttribute('iC', new T.InstancedBufferAttribute(cc, 3)); const cm = this.carMesh = new T.InstancedMesh(cg, mat(env, { u: { uN: this.night }, decl: 'uniform float uN; varying vec3 vC;', vdecl: 'attribute vec3 iC;', vert: 'vC=iC;', frag: 'vec3 a=vC; if(vL.y>.56&&n.y<.5) a=vec3(.05,.07,.09); col=a*light(n,1.)+a*vec3(1.,.72,.42)*uN*.12;' }), cn); cm.instanceMatrix.setUsage(T.DynamicDrawUsage); cm.frustumCulled = false; S.add(cm); }
    this.W = C('#fff0d2'); this.Rd = C('#ff2412'); this.dayCar = C('#c9d2da');
  }
  buildFront(S, env, R, sea) { // 발밑 비탈: 개나리(봄)·잎·마른 가지, 난간
    const G = this.front = new T.Group(), list = [];
    const cs = { spring: ['#f0c419', '#e2b10e', '#f7d64a', '#7f9a3c'], summer: ['#2f5a27', '#3f6f30', '#264d22'], autumn: ['#b5531d', '#c98a26', '#8c3a1a', '#6d6a2c'], winter: ['#5d4b3a', '#6b5743', '#4f4234'] }[sea].map(C);
    const n = sea === 'winter' ? 1500 : 2100;
    for (let i = 0; i < n; i++) { const az = this.a0 + R() * 100, d = 9 + R() * 15, [x, z] = pol(az, d), top = -d * (0.325 - 0.085 * noise(az * 0.16, 3) - 0.03 * noise(az * 0.9, 8)), y = this.eye() + top - R() * R() * 1.6, s = 0.42 + R() * 0.5;
      list.push({ m: new T.Matrix4().compose(V3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(R() * 1.4 - 0.7, R() * 6.28, R() * 6.28)), V3(s, s, s)), col: cs[R() * cs.length | 0].clone().multiplyScalar(0.7 + R() * 0.5), nor: V3((R() - 0.5) * 0.9, 0.8, (R() - 0.5) * 0.9).normalize() }); }
    G.add(leafMesh(list, leafMat(env, sea === 'autumn' ? 'maple' : 'bush', { sway: 0.5, cut: sea === 'winter' ? 0.62 : 0.42 })));
    S.add(G);
    // 숲: 응봉산 비탈과 남산
    const wood = [], wc = { spring: ['#56702e', '#6d8238', '#c9a7a4'], summer: ['#1f4420', '#2c5728', '#28502a'], autumn: ['#8a4a1c', '#a8741f', '#5e5a26', '#743218'], winter: ['#4d4335', '#5c4e3c', '#2c3d2a', '#453a2e'] }[sea].map(C);
    const plant = (x, z, s, lo = 22) => { const y = ground(x, z); if (y < lo) return; const q = new T.Quaternion().setFromEuler(new T.Euler((R() - 0.5) * 0.9, R() * 6.28, R() * 6.28)); const c = wc[R() * wc.length | 0].clone().multiplyScalar(0.65 + R() * 0.6);
      for (let k = 0; k < 2; k++) { const dy = s * (0.15 + 0.32 * k); wood.push({ m: new T.Matrix4().compose(V3(x + (R() - 0.5) * s * 0.5, y + dy, z + (R() - 0.5) * s * 0.5), q, V3(s, s, s)), col: c, nor: V3((R() - 0.5) * 1.1, 0.7, (R() - 0.5) * 1.1).normalize() }); } };
    for (let i = 0; i < 3300; i++) { const [x, z] = pol(this.a0 - 2 + R() * 102, 330 + R() * 430); if (river(x, z) > 44 && !(R() < 0.55 && Math.hypot(x, z) > 640)) plant(x, z, 8 + R() * 6, 4); }
    if (this.east) { for (let i = 0; i < 3400; i++) { const [x, z] = pol(97 + R() * 16, 1050 + R() * 1000); if (river(x, z) > 70 && !this.occ.has(this.occKey(x, z))) plant(x, z, 9 + R() * 8, 3); } }
    else for (let i = 0; i < 9000; i++) { const x = NAMSAN[0] + (R() - 0.5) * 2100, z = NAMSAN[1] + (R() - 0.5) * 1500; if (ground(x, z) > 34) plant(x, z, 15 + R() * 13); }
    const wm = leafMesh(wood, leafMat(env, sea === 'winter' ? 'bush' : 'broad', { sway: 0, cut: 0.35 })); S.add(wm);
  }
  eye() { return 152; }
  /** 날씨·시각을 하늘과 빛에 반영 */
  apply(force) {
    const now = this.now(), t = now.getTime(); if (!force && Math.abs(t - this.at) < 20000) return; this.at = t;
    const w = this.o.wx || weather(), d = describe(w?.code), off = this.east ? OFF_E : OFF_W, sp = sunPos(now), mp = moonNow(now); sp.az += off; mp.az += off; sp.alt = refract(sp.alt); mp.alt = refract(mp.alt);
    const cloud = clamp((w?.cloud ?? 25) / 100), wet = d.kind === 'rain' || d.kind === 'storm' ? d.amount : 0, sn = d.kind === 'snow' ? d.amount : 0, fog = d.kind === 'fog' ? 1 : 0;
    const gloom = clamp((cloud - 0.7) * 1.5 + wet * 0.55 + sn * 0.4 + fog * 0.5);
    this.sky.set({ alt: sp.alt, az: sp.az, cover: 0.08 + cloud * 0.8, gloom, moon: { alt: mp.alt, az: mp.az, frac: mp.frac, lit: dirOf(sp.az, sp.alt) }, stars: 0, fogK: 0.000055 + wet * 0.00011 + sn * 0.00016 + fog * 0.0009 });
    const N = 1 - smooth(-6, 2.5, sp.alt), hr = now.getHours() + now.getMinutes() / 60;
    this.setStars(now, off, smooth(-5, -11, sp.alt) * (1 - cloud * 0.85) * (1 - gloom));
    // 도시 불빛이 하늘에 번진다
    if (N > 0) { const gl = C('#6a4a3c').multiplyScalar(N * (0.16 + 0.42 * cloud)); this.sky.u.zen.value.add(C('#0a1430').multiplyScalar(N * 0.7)); this.sky.u.hor.value.add(C('#1c2c50').multiplyScalar(N * 0.8)); this.sky.u.hor.value.add(gl); this.env.uFog.value.add(gl.clone().multiplyScalar(0.8)); this.sky.u.cloudLit.value.add(gl.clone().multiplyScalar(1.5)).add(C('#2a3a60').multiplyScalar(N * 0.7)); this.sky.u.cloudDark.value.add(gl.clone().multiplyScalar(0.35)); this.env.uSky.value.add(gl.clone().multiplyScalar(0.35)); this.env.uGnd.value.add(gl.clone().multiplyScalar(0.5)); }
    this.night.value = N; this.lit.value = hr >= 1 && hr < 5.5 ? 0.17 : hr < 7 && hr >= 5.5 ? 0.24 : hr >= 23 || hr < 1 ? 0.32 : 0.42;
    this.lights.u.on.value = N * 2.6; this.traffic = hr >= 1 && hr < 5 ? 0.35 : 1;
    this.env.uWet.value = wet ? 1 : 0; this.env.uSnow.value = sn ? 0.85 : (w?.temp ?? 5) < -4 && this.season === 'winter' ? 0.25 : 0;
    this.rain.u.amt.value = wet; this.snow.u.amt.value = sn; this.water.u.drops.value = 0;
    this.wind = clamp((w?.wind ?? 5) / 40, 0.05, 1.2); this.rain.u.wind.value.set(this.wind * 3, 0, this.wind); this.snow.u.wind.value.set(this.wind * 3, 0, this.wind);
    this.sky.u.wind.value = 0.6 + this.wind * 3; this.thunder = d.kind === 'storm';
  }
  frameCam(asp) {
    // 가로로 넓으면 강과 남산을 함께, 세로면 남산타워와 강 끝을 가운데로
    const t = smooth(0.5, 1.5, asp); this.cam.fov = lerp(46, 33, t); this.az = this.east ? lerp(122.6, 117.5, t) : lerp(255, 246.5, t); this.pitch = lerp(-1.2, -1.6, t); if (this.east) { this.cam.fov = lerp(40, 29, t); this.pitch += 0.5; } this.cam.aspect = asp; this.cam.updateProjectionMatrix();
  }
  update(dt, st, time) {
    this.apply(); this.env.uTime.value = time;
    const c = this.cam, az = this.az + Math.sin(time * 0.021) * 0.9, d = dirOf(az, this.pitch + Math.sin(time * 0.027) * 0.15);
    c.position.set(Math.sin(time * 0.05) * 0.5, this.eye() + Math.sin(time * 0.07) * 0.2, 0); c.lookAt(c.position.clone().add(d)); c.updateMatrixWorld();
    this.rain.update(c, d); this.snow.update(c, d);
    const L = this.lights, N = this.night.value;
    { const im = this.carMesh.instanceMatrix.array; let j = 0;
      for (const k of this.cars) { k.s = (k.s + k.v * dt * k.p.dir + k.tot) % k.tot; const { pts, len } = k.p; let i = k.k || 0; if (len[i] > k.s || len[i + 1] < k.s) { i = 0; while (i < len.length - 2 && len[i + 1] < k.s) i++; k.k = i; } const t = (k.s - len[i]) / (len[i + 1] - len[i]), a = pts[i], b = pts[i + 1], x = lerp(a[0], b[0], t), z = lerp(a[1], b[1], t);
        // 이쪽으로 오면 전조등, 가면 후미등
        const toward = ((b[0] - a[0]) * -x + (b[1] - a[1]) * -z) * k.p.dir > 0; const o = k.i / L.n, go = (o * 977 % 1) < this.traffic;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, f = k.p.dir * (go ? clamp(Math.min(k.s, k.tot - k.s) / 14) : 0), ux = (b[0] - a[0]) / l * f, uz = (b[1] - a[1]) / l * f, [sx, sy, sz] = k.sz, q = j++ * 16; im[q] = ux * sx; im[q + 2] = uz * sx; im[q + 5] = sy * Math.abs(f); im[q + 8] = -uz * sz; im[q + 10] = ux * sz; im[q + 12] = x; im[q + 13] = k.p.top; im[q + 14] = z; im[q + 15] = 1;
        if (N > 0.02) L.set(k.i, x, k.p.y(), z, toward ? 3.2 : 2.6, toward ? this.W : this.Rd, go ? (toward ? 1.15 : 0.95) : 0); }
      this.carMesh.instanceMatrix.needsUpdate = true;
    }
    if (N > 0.02) {
      const bl = Math.sin(time * 2.1) > 0.2 ? 1 : 0.08; for (let i = this.air; i < this.air + this.airN; i++) { L.c[i * 3] = bl; L.c[i * 3 + 1] = 0.1 * bl; L.c[i * 3 + 2] = 0.05 * bl; }
      L.flush();
    }
    L.mesh.visible = N > 0.02;
    let f = 0; if (this.thunder) { const p = time % 17; f = p < 0.12 ? 1 : p > 0.2 && p < 0.42 ? 0.7 * (1 - (p - 0.2) / 0.22) : 0; } this.env.uFlash.value = f * 0.8;
  }
  waters() { return [this.water]; }
}
