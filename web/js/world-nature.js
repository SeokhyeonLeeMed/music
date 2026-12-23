// 자연 풍경 둘.
//  Lake(계절): 같은 호숫가를 봄(벚꽃 저녁)·여름(은하수와 반딧불)·가을(단풍 오후)·겨울밤(눈)·겨울 아침(언 호수)으로.
//  Cove: 소리 풍경. 바다·개울·모닥불·풀밭·숲이 한곳에 있고, 켠 소리의 것만 나타나며 카메라가 그쪽으로 다가간다.
import * as T from './three.js';
import { WaveClock } from './wave-clock.js';
import { V3, C, clamp, lerp, smooth, dirOf, rng, noise, fbm, mat, makeEnv, Sky, Water, terrain, ridges, Drift, Lights, tree, spruces, grass, rockGeo, rockMat, leafMat, leafMesh } from './world-kit.js';

const pol = (az, d) => { const v = dirOf(az); return [v.x * d, v.z * d]; };
const rocks = (env, list, color) => { const G = new T.Group(), m = rockMat(env, color); list.forEach(([x, y, z, s, sx = 1], i) => { const r = new T.Mesh(rockGeo(i * 7 + 3), m); r.position.set(x, y, z); r.scale.set(s * sx, s, s); r.rotation.y = i * 2.1; G.add(r); }); return G; };

// ═════════ 호숫가(사계절) ═════════
const LAKES = {
  spring: { title: '봄', alt: 2.6, az: 14, cover: 0.34, grass: ['#5c7f34', '#7d9a45'], tip: '#b9c878', ground: ['#4c5c2a', '#6c7440'], far: ['#7d6d7c', '#8a7480'], hillTree: ['#6f7f42', '#c99aa8', '#d9b0b8', '#7f8e4a'], wind: 0.5 },
  summer: { title: '여름', alt: -20, az: 330, cover: 0.05, grass: ['#2f5a2a', '#426f35'], tip: '#7a9a52', ground: ['#22381c', '#31492a'], far: ['#1f3040', '#22343a'], hillTree: ['#1d3a24', '#2a4c2e'], milky: 1, wind: 0.35 },
  autumn: { title: '가을', alt: 11, az: 48, cover: 0.3, grass: ['#8a7a3a', '#a58c44'], tip: '#d6bd72', ground: ['#5b4a26', '#7a6031'], far: ['#7a5c40', '#80664a'], hillTree: ['#a8481c', '#c77a22', '#d49a2e', '#7c3418', '#6a6a30'], wind: 0.6 },
  winter: { title: '겨울밤', alt: -16, az: 300, cover: 0.42, grass: null, ground: ['#dfe6f0', '#cfd8e6'], far: ['#46566e', '#4b5b70'], hillTree: ['#22342c', '#2b3d34'], snow: 1, moon: [22, 21, 0.86], wind: 0.5 },
  winterClear: { title: '겨울 아침', alt: 7, az: 24, cover: 0.16, grass: ['#a58a58', '#8f7646'], tip: '#d9c290', ground: ['#d8dee8', '#c6cfdb'], far: ['#6f7c8c', '#7b8896'], hillTree: ['#5e5248', '#6e6056', '#7d6f64'], snow: 0.55, ice: 1, wind: 0.3 },
};
export class Lake {
  constructor(id) { this.id = id; this.p = LAKES[id] || LAKES.spring; this.name = id; }
  title() { return this.p.title; }
  ground(x, z) { // 앞쪽 둔덕 → 호수 → 건너편 숲
    const shore = -9 + 3.4 * Math.sin(x * 0.09 + 1) + 2 * Math.sin(x * 0.23) - 11 * smooth(4.2, 8.2, x), back = -178 - 24 * noise(x * 0.014 + 5, 2) - Math.abs(x) * 0.12;
    const near = smooth(shore - 5, shore + 9, z), side = smooth(66, 118, Math.abs(x + 8 + z * 0.10)) * smooth(-12, -70, z);
    const far = smooth(back + 12, back - 30, z), h = -1.6 + near * (2.5 + 1.1 * noise(x * 0.11, z * 0.13)) + Math.max(far, side) * (3 + 26 * fbm(x * 0.006 + 2, z * 0.006, 4));
    return h;
  }
  build() {
    const p = this.p, env = this.env = makeEnv(), S = this.scene = new T.Scene(), R = rng(77);
    this.cam = new T.PerspectiveCamera(42, 1.6, 0.1, 6000);
    this.sky = new Sky(env); this.sky.seed = { spring: 6, summer: 9, autumn: 21, winter: 34, winterClear: 47 }[this.id]; S.add(this.sky.mesh);
    const moon = p.moon ? { az: p.moon[0], alt: p.moon[1], frac: p.moon[2], lit: dirOf(p.moon[0] + 130, 8) } : null;
    this.sky.set({ alt: p.alt, az: p.az, cover: p.cover, moon, stars: 1, milky: p.milky || 0, fogK: ({ winterClear: 0.0005, autumn: 0.00032, spring: 0.0005, summer: 0.0004 })[this.id] || 0.0008 });
    if (this.id === 'spring') { this.sky.u.zen.value.set('#5a6ba6'); this.sky.u.hor.value.set('#f0b3a6'); this.sky.u.glow.value.set('#d9745a'); this.sky.u.cloudLit.value.set('#f6c3bf'); this.sky.u.cloudDark.value.set('#a58aa8'); env.uFog.value.set('#d9a6a4'); env.uGlow.value.set('#a34f3a'); env.uSky.value.set('#a195b8'); env.uSunCol.value.set('#ffb48a').multiplyScalar(1.9); env.uGnd.value.set('#5a4a4a'); }
    if (this.id === 'summer') { env.uSky.value.set('#4c6ea4'); env.uGnd.value.set('#1c2a40'); env.uFog.value.set('#1c3050'); this.sky.u.hor.value.set('#2b4a70'); this.sky.u.zen.value.set('#060d20'); }
    if (this.id === 'winter') { env.uSky.value.set('#3a5080'); env.uGnd.value.set('#1c2740'); env.uFog.value.set('#22304e'); this.sky.u.hor.value.set('#2b3c60'); this.sky.u.zen.value.set('#0a1430'); this.sky.u.cloudLit.value.set('#5d72a2'); this.sky.u.cloudDark.value.set('#1b2747'); this.sky.u.moonR.value = 0.02; env.uSunCol.value.set('#9db8ee').multiplyScalar(0.62); }
    if (this.id === 'winterClear') { env.uSky.value.set('#9fb8d8').multiplyScalar(0.9); this.sky.u.hor.value.set('#f0dcc6'); this.sky.u.zen.value.set('#5b8fc8'); env.uFog.value.set('#dcd3cc'); }
    env.uSnow.value = p.snow || 0;
    const snowy = !!p.snow, h = (x, z) => this.ground(x, z);
    S.add(terrain(env, h, { x0: -260, x1: 260, z0: 14, z1: -360, nx: 190, nz: 190, warpZ: (t) => t * t, u: { g1: { value: C(p.ground[0]) }, g2: { value: C(p.ground[1]) }, sp: { value: this.id === 'spring' ? 1 : this.id === 'autumn' ? 2 : 0 } }, decl: 'uniform vec3 g1,g2; uniform float sp;',
      paint: `float t=fbm(vP.xz*.35), t2=vn(vP.xz*4.); alb=mix(g1,g2,t)*(.6+.6*t2); float wet=smoothstep(.55,.0,vP.y); alb=mix(alb,alb*.4,wet*(1.-uSnow));
        if(sp>.5){ vec2 id=floor(vP.xz*13.); vec2 r=h22(id); float d=length(fract(vP.xz*13.)-.25-.5*r); float on=step(h21(id+3.),smoothstep(.35,.75,fbm3(vP.xz*.5+4.))*.75)*smoothstep(.24,.12,d)*smoothstep(60.,12.,length(vP-cameraPosition)); alb=mix(alb,sp>1.5?mix(vec3(.72,.24,.05),vec3(.9,.58,.12),r.x):vec3(.95,.66,.72),on); }
        ${snowy ? 'float sn=smoothstep(.15,.6,n.y+.5*t-.25+uSnow*.35); alb=mix(vec3(.26,.22,.17),vec3(.80,.86,.96)*(.92+.08*t2),sn); n=normalize(n+vec3(vn(vP.xz*1.7)-.5,0.,vn(vP.zx*1.7)-.5)*.22);' : ''}` }));
    S.add(ridges(env, [[2600, 460, 0.045, p.far[0]], [1500, 210, 0.07, p.far[1]]], { az0: -80, az1: 80, seed: 11, snow: snowy ? 1 : 0 }));
    // 물
    const wg = new T.PlaneGeometry(900, 900); wg.rotateX(-Math.PI / 2); wg.translate(0, 0, -330);
    this.water = new Water(env, wg, { level: 0, rough: this.id === 'summer' ? 0.35 : 0.55, scale: 0.9, deep: this.id === 'autumn' ? '#24302a' : '#16303a', ice: p.ice || 0, res: 0.5 });
    S.add(this.water.mesh);
    // 건너편 숲
    const conif = this.id === 'winter', far = [], farS = [];
    const cs = p.hillTree.map(C), bare = this.id === 'winterClear';
    for (let i = 0; i < 5200; i++) { const x = (R() - 0.5) * 480, z = -30 - R() * 300, y = h(x, z); if (y < 0.9) continue; const s = 3.2 + R() * 3.4, front = R(); if (conif) { if (farS.length < 420) farS.push([x, y - 0.3, z, 7 + R() * 9]); continue; }
      const c = cs[R() * cs.length | 0].clone().multiplyScalar(0.7 + R() * 0.5); if (bare) { const H = s * 1.9; far.push({ m: new T.Matrix4().compose(V3(x, y + H * 0.48, z), new T.Quaternion(), V3(H * (R() < 0.5 ? -0.9 : 0.9), H, H)), col: c, nor: V3(0, 0.4, 1).normalize() }); if (far.length > 3600) break; continue; }
      for (let k = 0; k < 3; k++) far.push({ m: new T.Matrix4().compose(V3(x + (R() - 0.5) * s, y + s * (0.25 + 0.38 * k), z + (R() - 0.5) * s), new T.Quaternion().setFromEuler(new T.Euler((R() - 0.5) * 0.8, R() * 6.28, R() * 6.28)), V3(s, s, s).multiplyScalar(1 - k * 0.16)), col: c, nor: V3((R() - 0.5) * 1.2, 0.3 + 0.45 * k, (R() - 0.5) * 1.2 + 0.3).normalize() }); if (far.length > 7500) break; }
    if (far.length) S.add(leafMesh(far, leafMat(env, bare ? 'bare' : 'broad', { sway: 0, cut: bare ? 0.2 : 0.35 })));
    if (farS.length) S.add(spruces(env, farS, { seed: 8, layers: 8, per: 5 }));
    // 가까운 나무
    const N = this.near = new T.Group();
    const put = (g, x, z, dy = -0.15, rot = 0) => { g.position.set(x, h(x, z) + dy, z); g.rotation.y = rot; N.add(g); };
    if (this.id === 'spring') {
      const cols = ['#ffd3dc', '#f9b9c8', '#ffe4e8', '#f3a3b7'], o = { kind: 'blossom', cols, bark: '#3a2a28', h: 9.5, spread: 0.72, levels: 6, r0: 0.34, trunk: 0.2, droop: 0.55, size: 0.62, leaves: 4 };
      put(tree(env, { ...o, seed: 11 }), -5.6, -5.4); put(tree(env, { ...o, seed: 23, h: 8.8 }), 9.4, -7.4, -0.15, 1); put(tree(env, { ...o, seed: 35, h: 8, leaves: 2.5 }), -21, -10, -0.2, 2); put(tree(env, { ...o, seed: 47, h: 8, leaves: 2.5 }), 24, -12, -0.2, 3);
    } else if (this.id === 'summer') {
      const o = { kind: 'broad', cols: ['#2f5c2c', '#3d6d35', '#28512a'], bark: '#2a221c', h: 11, spread: 0.62, levels: 6, r0: 0.42, trunk: 0.22, size: 0.8, leaves: 3 };
      put(tree(env, { ...o, seed: 5 }), -6.2, -5.4); put(tree(env, { ...o, seed: 19, h: 9, leaves: 2.5 }), 17, -9.5, -0.2, 2);
    } else if (this.id === 'autumn') {
      const o = { kind: 'maple', cols: ['#d1491b', '#e2732a', '#b8321a', '#f0a03a'], bark: '#33261f', h: 9.6, spread: 0.68, levels: 6, r0: 0.34, trunk: 0.21, size: 0.66, leaves: 4 };
      put(tree(env, { ...o, seed: 14 }), -5.7, -5.4); put(tree(env, { ...o, seed: 26, kind: 'ginkgo', cols: ['#f2c12e', '#f7d553', '#e3a91f'], h: 11, spread: 0.42, droop: 0, up: 0.3 }), 9.2, -7.4, -0.2, 1); put(tree(env, { ...o, seed: 52, h: 8, leaves: 2.5, cols: ['#c25a1e', '#d98a2c', '#8c3a1a'] }), -20, -11, -0.2, 2);
    } else if (this.id === 'winter') {
      const sp = [[-9.5, -6.5, 14], [-14, -10, 17], [-6.6, -9.8, 6.5], [10.6, -8, 13], [15.5, -11.5, 19], [8.4, -11, 5], [-19, -9, 15], [21, -9, 14], [4.9, -9.8, 2.4], [-3.9, -10.2, 2.2]].map(([x, z, s]) => [x, h(x, z) - 0.2, z, s]);
      N.add(spruces(env, sp, { seed: 4, layers: 24, per: 11, col: ['#20382c', '#2a4636'] }));
    } else {
      const o = { leaves: 0, bark: '#4d4038', frost: 0.75, h: 10.5, spread: 0.58, levels: 8, r0: 0.34, trunk: 0.22, up: 0.16 };
      put(tree(env, { ...o, seed: 9 }), -5.8, -5.4); put(tree(env, { ...o, seed: 31, h: 9.4 }), 8.4, -7.8, -0.15, 1); put(tree(env, { ...o, seed: 44, h: 8, levels: 7 }), -19, -10, -0.2, 2);
    }
    S.add(N);
    S.add(rocks(env, [[-3.6, 0.15, -10.2, 0.75, 1.5], [-2.3, 0.0, -11, 0.42], [4.4, 0.1, -10.8, 0.95, 1.4], [5.9, 0.05, -11.7, 0.5], [2.9, 0, -12.2, 0.3], [-6.2, 0.1, -11.5, 0.5, 1.6]], this.id === 'spring' ? '#7c706c' : '#6d6a66'));
    if (p.grass) { const gs = []; const n = this.id === 'winterClear' ? 900 : 5200; for (let i = 0; i < n * 3 && gs.length < n; i++) { const x = (R() - 0.5) * 44, z = 3 - R() * 15.5, y = h(x, z); if (y < 0.12) continue; const d = noise(x * 0.5 + 3, z * 0.5); if (R() > d * (this.id === 'winterClear' ? 0.8 : 1.5)) continue; gs.push([x, y - 0.03, z, (y < 0.6 ? 0.75 : 0.36) * (0.7 + R() * 0.7)]); } S.add(this.gr = grass(env, gs, { cols: p.grass, tip: p.tip, wind: p.wind * 1.4 })); }
    const D = this.drift = [];
    if (this.id === 'spring') D.push(new Drift(env, 'petal', 420, { box: [34, 12, 30], col: '#ffc4d2', size: 0.075 }));
    if (this.id === 'autumn') D.push(new Drift(env, 'petal', 130, { box: [34, 12, 30], col: '#e0702a', size: 0.12 }));
    if (this.id === 'winter') D.push(new Drift(env, 'snow', 2600, { box: [42, 26, 42], size: 0.075 }));
    if (this.id === 'summer') D.push(new Drift(env, 'fly', 170, { box: [34, 4.2, 26], col: '#c8ff6a', size: 0.22, center: V3(0, 2.4, -8) }));
    if (this.id === 'winterClear') D.push(new Drift(env, 'dust', 240, { box: [24, 9, 22], col: '#fff', size: 0.03 }));
    D.forEach((d) => { S.add(d.mesh); d.u.wind.value.set(0.7 * p.wind, 0, 0.3 * p.wind); });
    S.userData.noReflect = D.filter((d) => this.id !== 'summer').map((d) => d.mesh); if (this.gr) S.userData.noReflect.push(this.gr);
    this.az0 = this.id === 'summer' ? 4 : 2;
  }
  frameCam(asp) { const t = smooth(0.5, 1.5, asp); this.cam.fov = lerp(60, 44, t); this.cam.aspect = asp; this.cam.updateProjectionMatrix(); this.pitch = this.id === 'summer' ? lerp(12, 9, t) : lerp(5, 3.2, t); }
  update(dt, st, time) {
    this.env.uTime.value = time; const c = this.cam;
    c.position.set(Math.sin(time * 0.043) * 0.55, 2.75 + Math.sin(time * 0.06) * 0.08, 4.6); const d = dirOf(this.az0 + Math.sin(time * 0.031) * 1.6, this.pitch + Math.sin(time * 0.041) * 0.3); c.lookAt(c.position.clone().add(d)); c.updateMatrixWorld();
    for (const x of this.drift) x.update(c, d, 12);
  }
  waters() { return [this.water]; }
}

// ═════════ 소리 풍경(바닷가 야영지) ═════════
const FIRE = V3(2.6, 0, -9.2);
const coast = (z) => 9.5 + 4.2 * Math.sin(z * 0.045 + 0.6) + 1.4 * Math.sin(z * 0.13); // 이 x보다 오른쪽이 바다
const brook = (z) => -7.6 + 2.9 * Math.sin(z * 0.11 + 2.2) + 1.1 * Math.sin(z * 0.27); // 개울 가운데 x
const VIEW = { // 소리마다 [자리, 볼 곳, 화각]
  wide: [[-1.4, 3.3, 5.6], [2.6, 1.75, -16], 46], fire: [[1.55, 2.0, -5.75], [2.78, 1.42, -9.2], 41], waves: [[6.3, 1.65, -2.6], [23, 0.9, -30], 44], stream: [[-5.6, 2.35, -0.6], [-7.2, 0.35, -10.5], 46],
  wind: [[-3.4, 2.05, -0.4], [-1.6, 1.55, -30], 44], night: [[-4.2, 1.6, 1.6], [-6, 3.4, -20], 46], rain: [[0.4, 2.0, 1.2], [4.4, 1.9, -17], 42], storm: [[3.4, 2.4, 1.4], [26, 5.4, -48], 48], noise: [[-1.4, 4.4, 5.6], [8, 3.6, -30], 44],
};
export class Cove {
  constructor() { this.name = 'mix'; this.amt = {}; }
  title() { return '소리 풍경'; }
  ground(x, z) {
    const c = coast(z), b = brook(z), toSea = smooth(c + 7, c - 7, x), dune = smooth(c - 3, c - 12, x);
    let h = -2.4 + toSea * 2.75 + dune * (0.55 + 0.5 * noise(x * 0.16, z * 0.16)) + smooth(-15, -48, x) * (4 + 15 * fbm(x * 0.012 + 4, z * 0.012, 4)) * smooth(6, -30, z);
    const db = Math.abs(x - b), W = 1.15 + 0.35 * Math.sin(z * 0.5); h = lerp(h, 0.02, (1 - smooth(W * 0.75, W + 1.25, db)) * smooth(-66, -44, z));
    const f = Math.hypot(x - FIRE.x, z - FIRE.z); return lerp(h, 0.98, 1 - smooth(1.4, 4, f));
  }
  build(ctx) {
    const env = this.env = makeEnv(), S = this.scene = new T.Scene(), R = rng(4242), h = (x, z) => this.ground(x, z);
    this.cam = new T.PerspectiveCamera(46, 1.6, 0.08, 6000); this.sky = new Sky(env); this.sky.seed = 25; S.add(this.sky.mesh);
    this.fireL = { value: 0 }; this.fireP = { value: V3(FIRE.x, 1.55, FIRE.z) }; const fu = { uFire: this.fireL, uFP: this.fireP }, fd = 'uniform float uFire; uniform vec3 uFP;';
    const warm = 'vec3 fv=uFP-vP; float fl=length(fv); col+=ALB*vec3(1.,.40,.11)*uFire*2.7*max(dot(n,fv/fl)*.75+.25,0.)/(1.+fl*fl*.32);';
    this.withFire = (m) => { if (m.fragmentShader.includes('uniform float uFire')) return m; m.uniforms.uFire = this.fireL; m.uniforms.uFP = this.fireP; m.fragmentShader = m.fragmentShader.replace('varying vec3 vP', `${fd} varying vec3 vP`).replace('col=haze(col,vP);', `{ vec3 fv=uFP-vP; float fl=length(fv); col+=(col/max(dot(light(n,1.),vec3(.33)),.02))*vec3(1.,.42,.12)*uFire*3.4/(1.+fl*fl*.30); } col=haze(col,vP);`); return m; };
    const fireAll = (o) => { o.traverse((x) => { if (x.material?.isShaderMaterial && !x.material.uniforms.uFire) this.withFire(x.material); }); return o; };
    S.add(terrain(env, h, { x0: -90, x1: 70, z0: 16, z1: -190, nx: 260, nz: 220, warpZ: (t) => Math.pow(t, 1.7), 
      paint: `float t=fbm(vP.xz*.6), g=vn(vP.xz*9.); float sand=smoothstep(.98,.62,vP.y+(t-.5)*.5); vec3 gr=mix(vec3(.10,.13,.055),vec3(.19,.20,.085),t)*(.6+.7*g); vec3 sd=mix(vec3(.46,.39,.30),vec3(.56,.48,.38),t)*(.86+.2*g); alb=mix(gr,sd,sand); float bed=smoothstep(.55,.25,vP.y)*step(vP.x,0.); float pb=vn(vP.xz*13.)*vn(vP.xz*7.+3.); alb=mix(alb,mix(vec3(.10,.09,.08),vec3(.42,.38,.33),smoothstep(.08,.5,pb)),bed);
        float w=smoothstep(.62,.15,vP.y)*step(0.,vP.x); alb*=mix(1.,.5,max(w,uWet*.75)); float fr=length(vP.xz-vec2(2.6,-9.2)); float cd=length(vP-cameraPosition), nr=smoothstep(14.,3.,cd); float g2=vn(vP.xz*34.), g3=vn(vP.xz*95.+7.), g4=vn(vP.zx*61.+3.);
        vec3 dirt=mix(vec3(.085,.062,.043),vec3(.155,.12,.088),t*.6+g2*.4)*(.72+.5*g3); float pebble=smoothstep(.70,.82,g2*.6+g4*.4); dirt=mix(dirt,vec3(.19,.175,.16)*(.7+.5*g3),pebble*.7); alb=mix(dirt,alb*mix(1.,.62+.38*g2+.38*g3,nr),smoothstep(1.7,3.4,fr+(t-.5)*2.2+(g-.5)*.6));
        alb=mix(vec3(.07,.065,.06)*(.7+.6*g3),alb,smoothstep(.55,1.05,fr+(g2-.5)*.35)); n=normalize(n+vec3(g-.5,0.,vn(vP.zx*9.)-.5)*.25+vec3(g2-.5+(g3-.5)*.7,0.,g4-.5)*.55*nr);` }));
    fireAll(S.children.at(-1));
    S.add(ridges(env, [[2400, 230, 0.05, '#3c4658', (a) => -160 * smooth(20, 60, a)], [1200, 150, 0.08, '#2f3a40', (a) => -190 * smooth(5, 30, a)]], { az0: -90, az1: 90, seed: 23 }));
    // 바다: 물가로 갈수록 얕고, 물결 줄과 거품이 밀려온다
    const sg = new T.PlaneGeometry(1700, 1900, 1, 1); sg.rotateX(-Math.PI / 2); sg.translate(850, 0, -880);
    this.waveA = { value: 0 }; this.waves = new WaveClock(); this.waveV = { value: Array.from({ length: 6 }, () => new T.Vector2(-99, 0)) }; // (부서진 뒤 지난 초, 세기)
    this.sea = new Water(env, sg, { level: 0, rough: 1, scale: 0.55, deep: '#12333f', transparent: true, res: 0.5, u: { ...fu, wa: this.waveA, wv: this.waveV }, decl: `${fd} uniform float wa; uniform vec2 wv[6]; float coast(float z){ return 9.5+4.2*sin(z*.045+.6)+1.4*sin(z*.13); }`,
      body: `float d=vP.x-coast(vP.z); float z1=vn(vec2(vP.z*.055,3.)), z2=vn(vec2(vP.z*.35,3.)), crest=0., foam=0., run=0.; float P[6]; float X[6];
        // 물결 하나: 앞바다에서 다가와(x<0) 0초에 물가에서 부서지고, 1.2초 동안 모래로 올라갔다가 3초에 걸쳐 내려간다. 해안선은 그 물결들의 끝이다
        for(int k=0;k<6;k++){ float x=wv[k].x-(z1-.5)*1.1; X[k]=x; float A=(.7+3.*wv[k].y)*wa; float up=x<0.?0.:x<1.2?sin(x/1.2*1.5708):1.-smoothstep(1.2,4.4,x); run=max(run,A*up); P[k]=x<0.?-2.4+(-x)*(2.6+.16*(-x)):-2.4-A*sin(min(x/1.2,1.)*1.5708); }
        float reach=-2.4-run*(.85+.3*z2)+.5*z2*wa; float dd=d-reach; if(dd<0.) discard;
        for(int k=0;k<6;k++){ float x=X[k], K=wv[k].y; if(x<-9.||x>5.) continue; float far=clamp(-x/9.,0.,1.); float wob=(fbm3(vec2(vP.z*.09,K*37.))-.5)*5.*smoothstep(0.,.4,far)+(z2-.5)*.6; float q=d+wob-P[k]; float am=smoothstep(1.,.55,far)*wa*(.45+.75*K)*(1.-smoothstep(1.6,4.6,x));
          crest+=am*exp(-q*q*.35)*smoothstep(.0,.12,far); float tail=smoothstep(-.4,.2,q)*exp(-max(q,0.)*.36); float brk=smoothstep(.55,.12,far); float lace=fbm(vec2(vP.x*1.1+x*.5,vP.z*1.1)+K*70.); foam+=am*brk*(exp(-q*q*2.2)*1.3+tail*smoothstep(.34,.66,lace+tail*.22)); }
        float edge=exp(-dd*3.2)*(.35+.65*wa); foam+=edge*smoothstep(.2,.6,fbm3(vP.xz*2.6+uTime*.2)+.25);
        col=mix(col,col*.55,crest*.5); float lc=fbm(vP.xz*vec2(1.5,1.1)+vec2(-uTime*.12,0.)); float lc2=1.-abs(2.*fbm(vP.xz*2.6+lc*2.)-1.); foam=clamp(foam,0.,1.); float lc3=1.-abs(2.*fbm(vP.xz*6.5+lc*3.)-1.); foam*=mix(.05,1.,smoothstep(.66-.40*foam,1.02-.30*foam,lc2*.50+lc*.30+lc3*.24));  vec3 fc=vec3(.95,.97,1.)*(dot(uSky,vec3(.45))+uSky*.35+uSunCol*.3+.03); col=mix(col,fc,clamp(foam,0.,1.)*.9); vec3 fv=uFP-vP; float fl=length(fv); col+=vec3(1.,.42,.12)*uFire*(.05+foam)*.8/(1.+fl*fl*.3); alpha=mix(.35,1.,smoothstep(0.,2.6,dd)); alpha=max(alpha,clamp(foam,0.,1.));` });
    S.add(this.sea.mesh); this.sea.mesh.renderOrder = 1;
    // 개울
    const n = 130, pos = [], idx = [], uv = []; for (let i = 0; i <= n; i++) { const z = lerp(12, -58, i / n), x = brook(z), w = 1.9; for (const s of [-1, 1]) { pos.push(x + s * w, 0.27, z); uv.push(s, z); } } for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    const bg = new T.BufferGeometry(); bg.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); bg.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); bg.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); bg.setIndex(idx);
    this.brA = { value: 0 };
    this.br = new T.Mesh(bg, mat(env, { transparent: true, side: T.DoubleSide, u: { ...fu, ba: this.brA }, decl: `${fd} uniform float ba;`, frag: `vec2 q=vec2(vU.x*1.6,vU.y*.75-uTime*.85); float e=.05; float a0=fbm(q*2.2); vec2 g=vec2(fbm(q*2.2+vec2(e,0.))-a0,fbm(q*2.2+vec2(0.,e))-a0)/e; vec3 nn=normalize(vec3(-g.x*.35,1.,-g.y*.35)); vec3 V=normalize(cameraPosition-vP); vec3 r=reflect(-V,nn); float F=.04+.96*pow(1.-max(dot(nn,V),0.),4.); vec3 sk=mix(uFog,uSky*1.6,clamp(r.y*1.4,0.,1.))+uSunCol*pow(max(dot(r,uSun),0.),90.)*7.; float bed=vn(vP.xz*6.)*.6+vn(vP.xz*2.3)*.4; vec3 deep=vec3(.05,.075,.07)*(.5+bed)*(uSky*3.+uSunCol*.4); col=mix(deep,sk,clamp(F+.08,0.,1.)); float rif=smoothstep(.54,.74,fbm(vec2(vU.x*2.6,vU.y*1.25-uTime*1.35))+.16*sin(vP.z*1.3)); col=mix(col,vec3(.85,.92,.95)*(uSky*1.3+uSunCol*.3+.02),rif*.62); vec3 fv=uFP-vP; float fl=length(fv); col+=vec3(1.,.42,.12)*uFire*(.06+rif*.4)/(1.+fl*fl*.3); alpha=ba*smoothstep(1.,.78,abs(vU.x))*.93;` }));
    this.br.renderOrder = 2; S.add(this.br);
    // 숲·풀·바위
    const sp = []; for (let i = 0; i < 1500 && sp.length < 210; i++) { const z = -14 - R() * 150, x = -13 - R() * 62 - Math.max(0, -z - 60) * 0.1, y = h(x, z); if (Math.abs(x - brook(z)) < 4) continue; sp.push([x, y - 0.3, z, 8 + R() * 9]); }
    S.add(fireAll(spruces(env, sp, { seed: 6, layers: 13, per: 6 })));
    const nearT = [[-13.5, -8, 13], [-16.5, -12.5, 16], [-12.4, -15, 11], [-19, -6, 15], [-3.8, -31, 12], [-1.4, -35, 14], [-15.2, -20, 15]].map(([x, z, s]) => [x, h(x, z) - 0.2, z, s]);
    S.add(fireAll(spruces(env, nearT, { seed: 12, layers: 22, per: 10 })));
    const gs = []; for (let i = 0; i < 30000 && gs.length < 7600; i++) { const z = 6 - Math.pow(R(), 1.5) * 46, x = -20 + R() * 30, y = h(x, z), f = Math.hypot(x - FIRE.x, z - FIRE.z); if (y < 0.74 || f < 2.7 || Math.hypot(x + 3.4, z + 0.4) < 1.9 || (Math.abs(x - 2.3) < 2.4 && z < -2.4 && z > -9)) continue; if (R() > noise(x * 0.35, z * 0.35) * 1.8 * smooth(coast(z) - 3.4, coast(z) - 7, x)) continue; gs.push([x, y - 0.04, z, 0.42 + R() * 0.42]); }
    this.gr = grass(env, gs, { cols: ['#4a6a30', '#6a7f3c', '#8a8a4a'], tip: '#c2b878' }); this.withFire(this.gr.material); S.add(this.gr);
    const rk = []; for (let i = 0; i < 46; i++) { const z = 5 - R() * 40, s = R() < 0.5 ? -1 : 1; rk.push([brook(z) + s * (1.25 + R() * 0.9), 0.28 + R() * 0.12, z, 0.14 + R() * R() * 0.5, 1 + R() * 0.6]); } for (let i = 0; i < 9; i++) { const z = 2 - R() * 26; rk.push([brook(z) + (R() - 0.5) * 1.3, 0.26, z, 0.16 + R() * 0.2, 1.3]); }
    for (let i = 0; i < 13; i++) { const z = -20 - R() * 44; rk.push([coast(z) + 1 + R() * 7, -0.3, z, 0.7 + R() * 1.7, 1.2]); }
    S.add(fireAll(rocks(env, rk, '#66625e')));
    this.buildCamp(S, env, R, fireAll, fu, fd);
    // 날씨와 생물
    const D = this.drift = { rain: new Drift(env, 'rain', 3000, { box: [30, 18, 30] }), fly: new Drift(env, 'fly', 130, { box: [30, 3.6, 34], col: '#c8ff6a', size: 0.2, center: V3(-5, 2.3, -11) }), seed: new Drift(env, 'petal', 150, { box: [26, 7, 26], col: '#d8cfa0', size: 0.045 }) };
    for (const k in D) { S.add(D[k].mesh); D[k].u.amt.value = 0; }
    D.seed.u.wind.value.set(3.4, 0, 0.8);
    S.userData.noReflect = [D.rain.mesh, D.seed.mesh, this.gr, this.br];
    this.view = { p: V3(...VIEW.wide[0]), l: V3(...VIEW.wide[1]), f: VIEW.wide[2] }; this.first = true;
  }
  buildCamp(S, env, R, fireAll, fu, fd) {
    const G = new T.Group(); G.position.set(FIRE.x, 0.98, FIRE.z);
    const GN0 = `float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); } float n3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
    // 돌 두름: 크기가 들쭉날쭉하고 안쪽은 그을렸다. 둘레에 잔돌
    const st = []; for (let i = 0; i < 12; i++) { const a = (i + (R() - 0.5) * 0.45) / 12 * 6.283, r = 0.80 + R() * 0.07; st.push([Math.cos(a) * r, 0.02 + R() * 0.03, Math.sin(a) * r, 0.13 + R() * 0.085, 1 + R() * 0.4]); } const rockM = this.withFire(mat(env, { decl: GN0, frag: `float a=n3(vP*9.), b=n3(vP*31.), d=n3(vP*83.); vec3 al=mix(vec3(.10,.095,.09),vec3(.24,.225,.21),a*.6+b*.4)*(.7+.6*d); al=mix(al,vec3(.30,.29,.27),smoothstep(.72,.8,b*.6+d*.4)*.6); float rr=length(vP.xz-vec2(${FIRE.x},${FIRE.z})); al*=mix(.30,1.,smoothstep(.66,.86,rr+(a-.5)*.2)); vec3 nn=normalize(n+(vec3(n3(vP*24.),n3(vP*24.+5.),n3(vP*24.+11.))-.5)*.7+(vec3(d,n3(vP*83.+4.),b)-.5)*.35); al=mix(al,al*.45,uWet); col=al*light(nn,1.);` })); const sg = rocks(env, st, '#5e5852'); sg.traverse((o) => { if (o.material) o.material = rockM; }); G.add(sg);
    const pb = []; for (let i = 0; i < 170; i++) { const a = R() * 6.283, r = 1.0 + Math.pow(R(), 1.3) * 2.9, x = Math.cos(a) * r, z = Math.sin(a) * r; pb.push([x, this.ground(FIRE.x + x, FIRE.z + z) - 0.98 + 0.004, z, 0.012 + R() * R() * 0.05, 1 + R() * 0.7]); } G.add(fireAll(rocks(env, pb, '#6f675d')));
    // 장작: 가운데서 만나는 여섯 도막. 안쪽 끝은 숯이 되어 갈라진 틈이 빨갛게 숨쉰다
    const GN = GN0;
    const wood = this.withFire(mat(env, { u: fu, decl: GN + fd + ' varying vec3 vO;', vert: 'vO=normal;', frag: `float an=atan(vL.x,vL.z), R=length(vL.xz); float r1=1.-abs(2.*n3(vec3(cos(an)*3.2,vL.y*2.1,sin(an)*3.2)+vP*.01)-1.), r2=1.-abs(2.*n3(vec3(cos(an)*8.,vL.y*4.6,sin(an)*8.)+5.)-1.); float bk=r1*.6+r2*.4;
      vec3 b=mix(vec3(.055,.040,.030),vec3(.25,.175,.12),smoothstep(.35,.95,bk)); vec3 nn=n; bool cap=abs(vO.y)>.8; if(cap){ float rg=.5+.5*sin(R*150.+n3(vL*14.)*5.); b=mix(vec3(.36,.24,.14),vec3(.52,.38,.24),rg)*(.65+.35*smoothstep(.0,.03,abs(sin(an*2.5))*R)); } else nn=normalize(n+(vec3(n3(vP*46.),n3(vP*46.+9.),n3(vP*46.+17.))-.5)*.75);
      float dc=length(vP.xz-uFP.xz), hot=smoothstep(.62,.16,dc+(n3(vP*7.)-.5)*.22)*smoothstep(1.75,1.35,vP.y); b=mix(b,vec3(.022,.020,.019)+.05*smoothstep(.6,.9,r2),clamp(hot*1.5,0.,1.)); col=b*light(nn,1.); { vec3 fv=uFP-vec3(0.,.25,0.)-vP; float fl=length(fv); col+=b*vec3(1.,.42,.12)*uFire*2.6*(.35+.65*max(dot(nn,fv/fl),0.))/(1.+fl*fl*.5); }
      vec3 q=vP*vec3(15.,15.,15.); vec2 F=vec2(9.); vec3 ip=floor(q), fp=fract(q); for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){ vec3 o=vec3(float(x),float(y),float(z)); vec3 c=o+vec3(h31(ip+o),h31(ip+o+7.),h31(ip+o+13.))-fp; float d=dot(c,c); if(d<F.x){F.y=F.x;F.x=d;}else if(d<F.y)F.y=d; } float cr=sqrt(F.y)-sqrt(F.x);
      float br=.55+.45*sin(uTime*1.3+n3(vP*3.)*14.); float mk=smoothstep(.40,.66,n3(vP*6.)); float em=smoothstep(.11,.0,cr)*hot*hot*(.25+.75*br)*mk+pow(hot,4.)*.10*br; col+=mix(vec3(1.0,.085,.008),vec3(1.7,.50,.07),clamp(em*1.1-.25,0.,1.))*em*uFire*1.25;` }));
    const log = (r, L, p, q, m = wood) => { const o = new T.Mesh(new T.CylinderGeometry(r * 0.94, r, L, 18, 6), m), a = V3(...p), b = V3(...q); o.position.copy(a).lerp(b, 0.5); o.quaternion.setFromUnitVectors(V3(0, 1, 0), b.clone().sub(a).normalize()); G.add(o); return o; };
    const caps = []; [[0.35, 0.075, 0.05, 0.27], [1.55, 0.062, 0.08, 0.34], [2.5, 0.085, 0.05, 0.22], [3.75, 0.066, 0.07, 0.36], [4.75, 0.078, 0.05, 0.25], [5.6, 0.055, 0.10, 0.42]].forEach(([a, r, y0, y1], i) => { const c = Math.cos(a), sn = Math.sin(a), out = 0.62 + (i % 3) * 0.05, inn = -0.10 - (i % 2) * 0.07, p = [c * out, y0, sn * out], q = [c * inn, y1, sn * inn], d = V3(q[0] - p[0], q[1] - p[1], q[2] - p[2]), L = d.length(); log(r, L, p, q); caps.push({ a: V3(...p), b: V3(...q), r }); });
    log(0.2, 2.4, [-2.45, 0.17, 1.55], [-1.75, 0.17, -0.65]); { const gy = (x, z) => this.ground(FIRE.x + x, FIRE.z + z) - 0.98 + 0.17; const a = [-2.5, 0, -1.75], b = [-0.75, 0, -2.55]; a[1] = gy(a[0], a[2]); b[1] = gy(b[0], b[2]); log(0.2, 1.95, a, b); }
    // 숯 바닥
    const coal = this.withFire(mat(env, { u: fu, decl: GN + fd, frag: `float a=n3(vP*21.), b=n3(vP*52.); float r=length(vP.xz-uFP.xz); float br=.5+.5*sin(uTime*(.9+a)+n3(vP*5.)*5.); float h=smoothstep(.60,.10,r)*smoothstep(.44,.78,a*.55+b*.45+.10*br); col=mix(vec3(.035,.032,.030),vec3(.30,.29,.28),smoothstep(.55,.8,b)*.55)*light(n,1.); col+=mix(vec3(.85,.075,.008),vec3(1.7,.52,.08),h*h)*h*uFire*(.45+.5*br);` }));
    const cg = rocks(env, Array.from({ length: 74 }, () => { const a = R() * 6.283, r = Math.sqrt(R()) * 0.55; return [Math.cos(a) * r, 0.03 + (0.55 - r) * 0.10, Math.sin(a) * r, 0.045 + R() * 0.05, 1]; }), '#222'); cg.traverse((o) => { if (o.material) o.material = coal; }); G.add(cg);
    // 불꽃: 상자 안을 광선으로 훑어 입체로 그린다(장작에 가려지는 것까지 계산)
    this.lick = { value: 0.5 };
    const fm = new T.ShaderMaterial({ uniforms: { ...env, ...fu, lick: this.lick, O: { value: V3(FIRE.x, 0.98, FIRE.z) }, ca: { value: caps.map((c) => c.a) }, cb: { value: caps.map((c) => c.b) }, cr: { value: caps.map((c) => c.r) } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: 'varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: `uniform float uTime,uFire,lick; uniform vec3 O,ca[6],cb[6]; uniform float cr[6]; varying vec3 vP; ${GN}
        float fb(vec3 p){ return n3(p)*.54+n3(p*2.07+3.1)*.29+n3(p*4.3+7.7)*.17; }
        void main(){ vec3 ro=cameraPosition-O, rd=normalize(vP-cameraPosition); vec3 b0=vec3(-.72,.02,-.72), b1=vec3(.72,2.1,.72), i0=(b0-ro)/rd, i1=(b1-ro)/rd, mn=min(i0,i1), mx=max(i0,i1); float t0=max(max(mn.x,mn.y),max(mn.z,0.)), t1=min(mx.x,min(mx.y,mx.z)); if(t1<=t0) discard;
          const float N=26.; float ds=(t1-t0)/N, tt=t0+ds*h31(vec3(gl_FragCoord.xy,3.)); float T=uTime; vec3 c=vec3(0.); float tr=1.;
          for(float i=0.;i<N;i++){ vec3 p=ro+rd*tt; tt+=ds; float y=p.y; bool hit=false; for(int k=0;k<6;k++){ vec3 ba=cb[k]-ca[k], pa=p-ca[k]; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); if(length(pa-ba*h)<cr[k]*.93) hit=true; } if(hit) break;
            vec2 sw=vec2(n3(vec3(p.xz*1.3,y*1.5-T*1.9))-.5,n3(vec3(p.zx*1.3+9.,y*1.5-T*1.9))-.5); vec2 xz=p.xz+sw*(.12+y*.62)+vec2(sin(T*.7)*.10,0.)*y*y; float r=length(xz); if(r>.62) continue;
            float H=(.70+.95*n3(vec3(xz*3.1,T*.85)))*(.82+.42*lick); float n=fb(vec3(xz*4.4,y*2.0-T*2.75)); float e=n*1.75-.24-r*r*5.2*(.5+y*1.1)-y/H*.86; e*=smoothstep(.0,.14,y+.06*n); float d=smoothstep(.0,.34,e); if(d<.003) continue;
            float q=clamp(e*1.55+.16-y*.20,0.,1.); vec3 k=mix(vec3(.95,.085,.006),vec3(1.7,.46,.045),smoothstep(.05,.5,q)); k=mix(k,vec3(2.2,1.12,.30),smoothstep(.45,1.,q)); c+=tr*k*d*ds*3.9; tr*=exp(-d*ds*4.6); }
          gl_FragColor=vec4(c*uFire,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const fg = new T.BoxGeometry(1.44, 2.08, 1.44); fg.translate(0, 1.06, 0); this.flame = new T.Mesh(fg, fm); this.flame.renderOrder = 6; this.flame.frustumCulled = false; G.add(this.flame);
    // 불 둘레에 번지는 빛
    const hm = new T.ShaderMaterial({ uniforms: { ...env, ...fu }, transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending, vertexShader: 'varying vec2 vU; void main(){ vU=uv*2.-1.; vec4 v=viewMatrix*modelMatrix*vec4(0.,0.,0.,1.); gl_Position=projectionMatrix*(v+vec4(position.xy,0.,0.)); }', fragmentShader: 'uniform float uFire; varying vec2 vU; void main(){ float r=length(vU); gl_FragColor=vec4(vec3(1.,.36,.08)*uFire*(exp(-r*r*5.)*.10)*smoothstep(1.,.6,r),1.); }' });
    const halo = this.halo = new T.Mesh(new T.PlaneGeometry(6, 6), hm); halo.position.y = 0.6; halo.frustumCulled = false; halo.renderOrder = 7; G.add(halo);
    // 불티
    this.sp = new Lights(env, 60, { min: 1.5 }); this.sps = Array.from({ length: 60 }, () => ({ a: R() * 9, l: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 })); S.add(this.sp.mesh);
    // 텐트
    const tm = this.withFire(mat(env, { side: T.DoubleSide, u: { lamp: { value: 0 } }, decl: 'uniform float lamp;', frag: 'vec3 b=vec3(.62,.50,.31)*(.93+.07*vn(vL.xy*60.)); float seam=smoothstep(.02,.008,abs(fract(vL.z*.72+.5)-.5)); b*=1.-seam*.3; col=b*light(n,1.); float g=exp(-length(vL-vec3(0.,.5,0.))*1.25); col+=vec3(1.,.55,.20)*g*lamp*1.5;' })); this.tentM = tm;
    const w = 1.25, H = 1.65, L = 1.7, v = [], tri = (a, b, c) => v.push(...a, ...b, ...c), A = [-w, 0, L], B = [w, 0, L], T1 = [0, H, L * 0.92], C2 = [-w, 0, -L], D = [w, 0, -L], T2 = [0, H * 0.94, -L * 0.92];
    tri(A, C2, T1); tri(T1, C2, T2); tri(B, T1, D); tri(D, T1, T2); tri(C2, D, T2); tri(A, T1, [-0.55, 0, L * 1.12]); tri(B, [0.55, 0, L * 1.12], T1);
    const tg = new T.BufferGeometry(); tg.setAttribute('position', new T.Float32BufferAttribute(v, 3)); tg.setAttribute('uv', new T.Float32BufferAttribute(new Array(v.length / 3 * 2).fill(0), 2)); tg.computeVertexNormals();
    const tent = new T.Mesh(tg, tm); tent.position.set(-2.15, this.ground(-2.15, -14.6) - 0.03, -14.6); tent.rotation.y = 0.72; S.add(tent); S.add(G);
  }
  frameCam(asp) { this.asp = asp; this.cam.aspect = asp; this.cam.updateProjectionMatrix(); }
  /** 켠 소리마다 0~1로 서서히. 소리의 세기(level)도 함께 */
  update(dt, st, time) {
    const a = st.ambient, on = (k) => !!a?.isOn?.(k), lv = (k) => (on(k) ? a.level(k) ?? 0.5 : 0.4), A = this.amt, k1 = this.first ? 1 : 1 - Math.exp(-dt * 1.1);
    for (const k of ['rain', 'storm', 'waves', 'fire', 'wind', 'stream', 'night', 'white', 'pink', 'brown']) A[k] = lerp(A[k] || 0, on(k) ? 1 : 0, k1);
    const wet = Math.max(A.rain, A.storm), e = this.env, noiseC = st.noiseColor === false ? 0 : Math.max(A.white, A.pink, A.brown);
    // 하늘: 해 진 뒤 푸른 저녁. 비·천둥이면 어둡고 구름, 풀벌레면 별밤
    const key = [A.fire, wet, A.storm, A.night, A.waves, A.stream, A.wind].map((x) => x.toFixed(2)).join();
    if (key !== this.skyKey) {
      this.skyKey = key; const soloDay = (A.stream + A.wind) * (1 - A.fire) * (1 - A.night) * (1 - wet) * (1 - A.waves);
      const camp = clamp(A.fire * (1 - A.waves * 0.6) * (1 - A.stream * 0.6) * (1 - A.wind * 0.6)); const alt = lerp(lerp(lerp(-3.4, -9.5, camp), 5.5, clamp(soloDay)), -13, clamp(A.night)); const cover = clamp(0.26 + wet * 0.62 + A.storm * 0.12);
      this.sky.set({ alt, az: 62, cover, gloom: clamp(wet * 0.62 + A.storm * 0.25), stars: 0.9, milky: A.night * 0.75, moon: { az: 38, alt: 24, frac: 0.7, lit: dirOf(62, -5) }, fogK: 0.0016 + wet * 0.0045 });
      const night = this.sky.night; e.uSky.value.add(C('#1b2740').multiplyScalar(night * 0.55)); e.uGnd.value.add(C('#0a0e16').multiplyScalar(night)); if (alt < -1) { e.uSunCol.value.set('#93aee0').multiplyScalar(0.36 * (1 - wet * 0.85)); e.uSun.value.copy(dirOf(38, 24)); }
      e.uWet.value = wet;
      const dusk = (1 - clamp(soloDay)) * (1 - clamp(A.night)) * (1 - wet * 0.8) * (1 - camp * 0.72), S = this.sky.u, mix = (c, hex) => c.lerp(C(hex), dusk * 0.92); // 해 진 뒤 푸른 시간
      mix(S.zen.value, '#1f3a66'); mix(S.hor.value, '#c98f72'); mix(S.glow.value, '#c2622c'); mix(S.cloudLit.value, '#b98f8c'); mix(S.cloudDark.value, '#3f4e70'); mix(e.uFog.value, '#7f7480'); mix(e.uGlow.value, '#8a4526'); mix(e.uSky.value, '#4a628e'); mix(e.uGnd.value, '#232838');
    }
    if (noiseC > 0.01 || this.fogged) { // 소음은 그 색 안개
      if (!this.fogged) { this.fogged = true; this.fog0 = null; } const base = this.fog0 && this.fogKey === key ? this.fog0 : (this.fogKey = key, this.fog0 = { f: e.uFog.value.clone(), k: e.uFogK.value, h: this.sky.u.hor.value.clone(), z: this.sky.u.zen.value.clone(), l: this.sky.u.cloudLit.value.clone(), d: this.sky.u.cloudDark.value.clone() });
      const c = C('#000').add(C('#c9d3dd').multiplyScalar(A.white)).add(C('#e0a0b4').multiplyScalar(A.pink)).add(C('#8a5e3e').multiplyScalar(A.brown)).multiplyScalar(0.62 / Math.max(0.001, A.white + A.pink + A.brown));
      e.uFog.value.copy(base.f).lerp(c, noiseC * 0.9); this.sky.u.hor.value.copy(base.h).lerp(c, noiseC * 0.9); this.sky.u.zen.value.copy(base.z).lerp(c, noiseC * 0.45); this.sky.u.cloudLit.value.copy(base.l).lerp(c.clone().multiplyScalar(1.15), noiseC * 0.85); this.sky.u.cloudDark.value.copy(base.d).lerp(c, noiseC * 0.85); e.uFogK.value = base.k + noiseC * 0.028 * (1 + 0.15 * Math.sin(time * 0.2)); if (noiseC < 0.01) this.fogged = false;
    }
    e.uTime.value = time; this.waveA.value = 0.12 + 0.88 * A.waves; { const W = this.waves.step(dt, A.waves > 0.02 ? a?.timeline?.('waves') : null), v = this.waveV.value; for (let i = 0; i < 6; i++) { const w = W[W.length - 1 - i]; v[i].set(w ? w.x : -99, w ? w.k : 0); } } this.sea.u.rough.value = 0.55 + 0.35 * A.waves + 0.5 * A.wind + 0.4 * wet; this.sea.u.drops.value = wet;
    this.brA.value = lerp(0.0, 1, A.stream); this.br.visible = A.stream > 0.01;
    const fl = A.fire * (0.82 + 0.13 * Math.sin(time * 9.1) * Math.sin(time * 5.3) + 0.1 * Math.sin(time * 13.7) + 0.22 * lv('fire')); this.fireL.value = fl; this.flame.visible = this.halo.visible = A.fire > 0.01; this.lick.value = lerp(this.lick.value, clamp(lv('fire')), 1 - Math.exp(-dt * 5)); this.fireP.value.set(FIRE.x + Math.sin(time * 7) * 0.04, 1.62 + Math.sin(time * 11) * 0.04, FIRE.z); this.tentM.uniforms.lamp.value = 0.85 * (0.5 + 0.5 * Math.max(wet, A.night, noiseC, 1 - this.sky.day));
    const wd = 0.35 + A.wind * (0.4 + 0.45 * lv('wind')) + A.storm * 0.45; this.gr.material.uniforms.uWind.value = lerp(this.gr.material.uniforms.uWind.value, wd, 1 - Math.exp(-dt * 0.8)); this.sky.u.wind.value = 1 + 0; for (const o of this.scene.children) o.traverse?.((x) => { if (x.material?.uniforms?.sway) x.material.uniforms.uWind.value = 1 + A.wind * 1.2; });
    const D = this.drift; D.rain.u.amt.value = wet * (0.55 + 0.25 * A.storm + 0.25 * lv('rain')); D.rain.u.wind.value.set(0.4 + A.wind * 2 + A.storm * 1.4, 0, 0.3); D.fly.u.amt.value = A.night * (1 - wet * 0.8); D.seed.u.amt.value = A.wind * (1 - wet);
    // 번개: 천둥 시각 0.45초 전
    let f = 0; if (A.storm > 0.3) { const tl = a?.timeline?.('storm'); if (tl?.events?.length) { for (const ev of tl.events) { const x = tl.pos - (ev.t - 0.45); if (x > 0 && x < 0.7) f = Math.max(f, ev.k * (x < 0.1 ? 1 : x < 0.18 ? 0.15 : Math.exp(-(x - 0.18) * 6) * 0.8)); } } else { const p = time % 13; f = p < 0.1 ? 1 : p < 0.18 ? 0.15 : p < 0.8 ? Math.exp(-(p - 0.18) * 6) * 0.8 : 0; } } e.uFlash.value = f * A.storm * 1.5;
    // 불티
    const sp = this.sp; sp.mesh.visible = A.fire > 0.02; const le = lv('fire'), pop = clamp((le - (this.fe ?? le)) * 6); this.fe = lerp(this.fe ?? le, le, 1 - Math.exp(-dt * 4)); if (sp.mesh.visible) { const col = C('#ff8a30'); this.sps.forEach((s, i) => { s.a -= dt * (1 + pop * 14); if (s.a <= 0) { s.l = 1.1 + Math.random() * 1.6; s.a = s.l + Math.random() * 2.5; s.x = FIRE.x + (Math.random() - 0.5) * 0.4; s.y = 1.4; s.z = FIRE.z + (Math.random() - 0.5) * 0.4; s.vx = (Math.random() - 0.5) * 0.3; s.vy = 0.9 + Math.random() * 0.9; s.vz = (Math.random() - 0.5) * 0.3; s.t = 0; } s.t = (s.t || 0) + dt; const L = clamp(1 - s.t / Math.max(0.01, s.l)); s.x += (s.vx + Math.sin(time * 3 + i) * 0.25 + A.wind * 0.8) * dt; s.y += s.vy * dt; s.z += s.vz * dt; sp.set(i, s.x, s.y, s.z, 0.0085, col, L * 3.2 * A.fire); }); sp.flush(); }
    // 카메라: 켠 소리가 하나면 그쪽, 여럿이면 넓게
    const act = (a?.active?.() || []).filter((x) => VIEW[x]); let v = act.length === 1 ? act[0] : act.length === 2 && act.includes('rain') && act.includes('storm') ? 'storm' : act.length ? 'wide' : noiseC > 0.4 ? 'noise' : 'wide';
    const [P, L, F] = VIEW[v], cz = this.first ? 1 : 1 - Math.exp(-dt * 0.55), V = this.view, tall = smooth(1.3, 0.5, this.asp); V.p.lerp(V3(...P), cz); V.l.lerp(V3(...L), cz); V.f = lerp(V.f, F + tall * 15, cz);
    this.glass = v === 'rain' ? A.rain : lerp(this.glass || 0, 0, cz); if (v === 'rain') this.glass = lerp(this.gl0 || 0, 1, cz); this.gl0 = this.glass; if (this.glass < 0.02) this.glass = 0;
    const c = this.cam; c.fov = V.f; c.updateProjectionMatrix(); c.position.copy(V.p).add(V3(Math.sin(time * 0.05) * 0.16, Math.sin(time * 0.071) * 0.05, 0)); const gy = this.ground(c.position.x, c.position.z) + 0.4; if (c.position.y < gy) c.position.y = gy; c.lookAt(V.l.x + Math.sin(time * 0.037) * 0.3, V.l.y, V.l.z); c.updateMatrixWorld();
    const d = V3(); c.getWorldDirection(d); D.rain.update(c, d, 9); D.fly.update(c, d); D.seed.update(c, d, 9);
    this.first = false;
  }
  waters() { return [this.sea]; }
}
