// 기본 몸: 몸통, 팔, 손, 다리, 발, 목, 머리.
// 옷도 같은 고리(Ring)를 조금 부풀려 만들기 때문에, 고리를 만드는 함수와 메시를 만드는 함수를 나눠 둔다.
import { boneIndex as bi, type BoneName, type HeightField, type Skeleton, type Vec3 } from './skeleton';
import { blend, clamp, frames, latLong, lerp, MeshData, smooth, sweep, type Ring, type Weights } from './geom';
import { sv } from './sculpt';

const Y: Vec3 = [0, 1, 0];
const Z: Vec3 = [0, 0, 1];
const X: Vec3 = [1, 0, 0];

/** 점 목록을 매끈하게 이어 y에서의 값을 구한다 (Catmull-Rom). pts는 y 오름차순. */
export function profile(pts: [number, number][], y: number): number {
  if (y <= pts[0][0]) return pts[0][1];
  if (y >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  let i = 0;
  while (i + 1 < pts.length && pts[i + 1][0] < y) i++;
  const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
  const t = (y - p1[0]) / (p2[0] - p1[0] || 1);
  const m1 = ((p2[1] - p0[1]) / (p2[0] - p0[0] || 1)) * (p2[0] - p1[0]);
  const m2 = ((p3[1] - p1[1]) / (p3[0] - p1[0] || 1)) * (p2[0] - p1[0]);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
}

/** y 높이에 맞춰 몸통 뼈 사이 가중치 */
function spineWeights(sk: Skeleton, y: number): Weights {
  const chain: BoneName[] = ['hips', 'spine', 'chest', 'upperChest', 'neck'];
  const ys = chain.map((b) => sk.pos[b][1]);
  if (y <= ys[0]) return [[bi('hips'), 1]];
  for (let i = 0; i + 1 < chain.length; i++) {
    if (y <= ys[i + 1]) {
      const t = smooth(0, 1, (y - ys[i]) / (ys[i + 1] - ys[i]));
      // 뼈 사이 가운데에서만 섞이게(관절 근처는 한 뼈 위주)
      const tt = smooth(0.25, 0.85, t);
      return blend(bi(chain[i]), bi(chain[i + 1]), tt);
    }
  }
  return [[bi('neck'), 1]];
}

// ---------- 몸통 ----------
export interface TorsoOpts {
  y0?: number;
  y1?: number;
  /** 단면 수 */
  n?: number;
  /** 가슴 앞 볼록함을 쓸지 */
  bust?: boolean;
  /** 허리를 덜 잘록하게 (옷) */
  loosen?: number;
}

export function torsoDims(sk: Skeleton) {
  const d = sk.d;
  if (d.torso) return d.torso;
  const D = d.ws;
  const xs: [number, number][] = [
    [d.crotchY, d.hipHalf * 0.62],
    [d.hipY - (d.hipY - d.crotchY) * 0.2, d.hipHalf * 0.98],
    [d.hipY + (d.waistY - d.hipY) * 0.35, d.hipHalf],
    [d.waistY, d.waistHalf],
    [d.chestY, d.chestHalf],
    [d.shoulderY - d.armR[0] * 0.4, d.shoulderHalf * 0.86],
    [d.shoulderY + d.armR[0] * 0.75, d.shoulderHalf * 0.7],
    [d.neckY - 0.004, d.neckR * 1.9],
    [d.neckY + 0.012, d.neckR * 1.05],
  ];
  const zs: [number, number][] = [
    [d.crotchY, D * 0.07],
    [d.hipY, D * 0.092],
    [d.waistY, D * lerp(0.07, 0.078, d.masc)],
    [d.chestY, D * lerp(0.078, 0.088, d.masc)],
    [d.shoulderY, D * 0.07],
    [d.neckY - 0.004, d.neckR * 1.4],
    [d.neckY + 0.012, d.neckR * 1.0],
  ];
  // 앞뒤 중심 (엉덩이는 뒤로, 가슴은 앞으로 조금)
  const cz: [number, number][] = [
    [d.crotchY, -0.004 * D],
    [d.hipY, -0.012 * D],
    [d.waistY, -0.004 * D],
    [d.chestY, 0.004 * D],
    [d.neckY, -0.012 * D],
  ];
  return { xs, zs, cz };
}

export function torsoRings(sk: Skeleton, o: TorsoOpts = {}): Ring[] {
  const d = sk.d;
  const { xs, zs, cz } = torsoDims(sk);
  const y0 = o.y0 ?? d.crotchY;
  const y1 = o.y1 ?? d.neckY + 0.012;
  const n = o.n ?? 20;
  const rings: Ring[] = [];
  const bustAmt = (o.bust ?? true) ? d.bust * d.ws * 0.05 : d.bust * d.ws * 0.035;
  const bustY = d.chestY - (d.chestY - d.waistY) * 0.12;
  const bustSpan = (d.chestY - d.waistY) * 0.45;
  for (let i = 0; i <= n; i++) {
    const y = lerp(y0, y1, i / n);
    let hx = profile(xs, y);
    if (o.loosen && y < d.chestY && y > d.crotchY) hx = Math.max(hx, lerp(hx, Math.max(d.chestHalf, d.hipHalf), o.loosen));
    const hz = profile(zs, y);
    const by = Math.exp(-(((y - bustY) / bustSpan) ** 2));
    rings.push({
      c: [0, y, profile(cz, y)],
      a: Z,
      b: X,
      r1: hz,
      r2: hx,
      w: spineWeights(sk, y),
      // θ=0이 앞(+Z). 가슴 두 쪽을 앞으로 조금 내민다.
      push:
        bustAmt > 0 && by > 0.02
          ? (th) => {
              const a = ((th + Math.PI) % (Math.PI * 2)) - Math.PI;
              const lobe = Math.exp(-(((a - 0.5) / 0.42) ** 2)) + Math.exp(-(((a + 0.5) / 0.42) ** 2));
              return [0, 0, bustAmt * by * lobe];
            }
          : undefined,
    });
  }
  return rings;
}

// ---------- 다리 ----------
export function legRings(sk: Skeleton, side: 1 | -1, y0?: number, y1?: number, n = 16): Ring[] {
  const d = sk.d;
  const s = side === 1 ? 'left' : 'right';
  const top = sk.pos[`${s}UpperLeg`];
  const knee = sk.pos[`${s}LowerLeg`];
  const ankle = sk.pos[`${s}Foot`];
  const yTop = top[1] + d.legR[0] * 0.55;
  const ys: [number, number][] = [
    [ankle[1], d.legR[3]],
    [ankle[1] + (knee[1] - ankle[1]) * 0.25, d.legR[3] * 1.25],
    [ankle[1] + (knee[1] - ankle[1]) * 0.68, d.legR[2]],
    [knee[1], d.legR[1]],
    [knee[1] + (top[1] - knee[1]) * 0.45, d.legR[0] * 0.8],
    [top[1], d.legR[0] * 0.98],
    [yTop, d.legR[0] * 1.02],
  ];
  const zOff: [number, number][] = [
    [ankle[1], -0.004],
    [ankle[1] + (knee[1] - ankle[1]) * 0.65, -0.008 * d.ws],
    [knee[1], 0.002],
    [top[1], 0],
  ];
  const a0 = y0 ?? yTop;
  const a1 = y1 ?? ankle[1];
  const rings: Ring[] = [];
  for (let i = 0; i <= n; i++) {
    const y = lerp(a0, a1, i / n);
    const r = profile(ys, y);
    // 위에서 아래로: 허벅지 x → 발목 x
    const tx = clamp((top[1] - y) / (top[1] - ankle[1]), 0, 1);
    const x = lerp(top[0], ankle[0], tx);
    let w: Weights;
    if (y > top[1]) w = blend(bi('hips'), bi(`${s}UpperLeg`), smooth(yTop + 0.02, top[1] - 0.03, y));
    else if (y > knee[1]) w = blend(bi(`${s}UpperLeg`), bi(`${s}LowerLeg`), smooth(knee[1] + 0.05, knee[1] - 0.02, y));
    else w = blend(bi(`${s}LowerLeg`), bi(`${s}Foot`), smooth(ankle[1] + 0.05, ankle[1] - 0.005, y));
    rings.push({ c: [x, y, profile(zOff, y)], a: X, b: Z, r1: r * 0.97, r2: r, w });
  }
  return rings;
}

// ---------- 발 ----------
export function footRings(sk: Skeleton, side: 1 | -1, n = 10): Ring[] {
  const d = sk.d;
  const s = side === 1 ? 'left' : 'right';
  const ankle = sk.pos[`${s}Foot`];
  const toes = sk.pos[`${s}Toes`];
  const L = d.footLen;
  const pts: { z: number; w: number; h: number }[] = [
    { z: -0.05 * d.ws, w: 0.026 * d.ws * d.foot, h: 0.034 * d.ws },
    { z: -0.02 * d.ws, w: 0.03 * d.ws * d.foot, h: 0.038 * d.ws },
    { z: L * 0.25, w: 0.034 * d.ws * d.foot, h: 0.03 * d.ws },
    { z: L * 0.55, w: 0.037 * d.ws * d.foot, h: 0.022 * d.ws },
    { z: L * 0.72, w: 0.033 * d.ws * d.foot, h: 0.017 * d.ws },
    { z: L * 0.8, w: 0.024 * d.ws * d.foot, h: 0.012 * d.ws },
  ];
  const rings: Ring[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const f = t * (pts.length - 1);
    const k = Math.min(pts.length - 2, Math.floor(f));
    const u = f - k;
    const z = lerp(pts[k].z, pts[k + 1].z, u);
    const w = lerp(pts[k].w, pts[k + 1].w, u);
    const h = lerp(pts[k].h, pts[k + 1].h, u);
    const x = ankle[0] + side * 0.004 * t;
    const wt = blend(bi(`${s}Foot`), bi(`${s}Toes`), smooth(toes[2] - 0.03, toes[2] + 0.01, ankle[2] + 0.01 + z));
    rings.push({ c: [x, h, ankle[2] + 0.01 + z], a: X, b: Y, r1: w, r2: h, w: wt });
  }
  return rings;
}

// ---------- 팔 ----------
export function armRings(sk: Skeleton, side: 1 | -1, x0?: number, x1?: number, n = 16): Ring[] {
  const d = sk.d;
  const s = side === 1 ? 'left' : 'right';
  const ua = sk.pos[`${s}UpperArm`];
  const la = sk.pos[`${s}LowerArm`];
  const hd = sk.pos[`${s}Hand`];
  const xs: [number, number][] = [
    [d.shoulderHalf * 0.45, d.armR[0] * 1.25],
    [Math.abs(ua[0]), d.armR[0] * 1.12],
    [Math.abs(ua[0]) + (Math.abs(la[0]) - Math.abs(ua[0])) * 0.35, d.armR[0]],
    [Math.abs(la[0]), d.armR[1]],
    [Math.abs(la[0]) + (Math.abs(hd[0]) - Math.abs(la[0])) * 0.3, d.armR[2]],
    [Math.abs(hd[0]), d.armR[3]],
  ];
  const a0 = x0 ?? d.shoulderHalf * 0.45;
  const a1 = x1 ?? Math.abs(hd[0]);
  const rings: Ring[] = [];
  for (let i = 0; i <= n; i++) {
    const x = lerp(a0, a1, i / n);
    const r = profile(xs, x);
    let w: Weights;
    if (x < Math.abs(ua[0]) + 0.02) w = blend(bi(`${s}Shoulder`), bi(`${s}UpperArm`), smooth(d.shoulderHalf * 0.5, Math.abs(ua[0]) + 0.02, x));
    else if (x < Math.abs(la[0]) + 0.03) w = blend(bi(`${s}UpperArm`), bi(`${s}LowerArm`), smooth(Math.abs(la[0]) - 0.04, Math.abs(la[0]) + 0.02, x));
    else w = blend(bi(`${s}LowerArm`), bi(`${s}Hand`), smooth(Math.abs(hd[0]) - 0.04, Math.abs(hd[0]) + 0.005, x));
    // 어깨 쪽은 위로 조금 올라간 둥근 모양
    const lift = (1 - smooth(Math.abs(ua[0]) - 0.03, Math.abs(ua[0]) + 0.04, x)) * d.armR[0] * 0.15;
    const a: Vec3 = side === 1 ? Y : Z;
    const b: Vec3 = side === 1 ? Z : Y;
    const rv = r, rd = r * 0.93;
    rings.push({ c: [side * x, ua[1] + lift, ua[2]], a, b, r1: side === 1 ? rv : rd, r2: side === 1 ? rd : rv, w });
  }
  return rings;
}

function handMesh(m: MeshData, sk: Skeleton, side: 1 | -1): void {
  const d = sk.d;
  const s = side === 1 ? 'left' : 'right';
  const hd = sk.pos[`${s}Hand`];
  const w: Weights = [[bi(`${s}Hand`), 1]];
  const L = d.fingerX - Math.abs(hd[0]);
  const r = d.armR[3] * d.hand;
  // 손바닥: 손목에서 손가락 뿌리까지 (손등 위, 손바닥 아래, 너비는 앞뒤 Z)
  const palmLen = L * 0.5;
  const path: Vec3[] = [];
  const n = 6;
  for (let i = 0; i <= n; i++) path.push([hd[0] + side * palmLen * (i / n), hd[1] - 0.003 * (i / n), hd[2]]);
  const fr = frames(path, Y);
  const palmW = (t: number) => r * lerp(1.1, 1.65, smooth(0, 0.6, t));
  sweep(m, path.map((c, i) => {
    const t = i / n;
    return { c, a: fr[i].a, b: fr[i].b, r1: palmW(t), r2: r * lerp(0.8, 0.55, t), w };
  }), { segs: 10, capStart: true, capEnd: true, capBulge: 0.5 });
  // 손가락 네 개: 검지(앞) ~ 새끼(뒤), 살짝 아래로 굽힘
  const knuckleX = hd[0] + side * palmLen * 0.95;
  const lens = [0.46, 0.5, 0.47, 0.38];
  for (let k = 0; k < 4; k++) {
    const zOff = lerp(1, -1, k / 3) * palmW(1) * 0.72;
    const fl = L * lens[k];
    const fr0 = r * lerp(0.3, 0.25, k / 3);
    const pts: Vec3[] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      pts.push([knuckleX + side * fl * t, hd[1] - 0.004 - fl * 0.22 * t * t, hd[2] + zOff * (1 - 0.15 * t)]);
    }
    const f2 = frames(pts, Y);
    sweep(m, pts.map((c, i) => ({ c, a: f2[i].a, b: f2[i].b, r1: fr0 * lerp(1, 0.82, i / 4), r2: fr0 * lerp(0.9, 0.75, i / 4), w })), { segs: 7, capStart: true, capEnd: true, capBulge: 0.9 });
  }
  // 엄지: 앞(+Z)쪽 손바닥 옆에서
  const base: Vec3 = [hd[0] + side * L * 0.12, hd[1] - 0.006, hd[2] + palmW(0.3) * 0.75];
  const tp: Vec3[] = [base, [base[0] + side * L * 0.14, base[1] - 0.008, base[2] + L * 0.15], [base[0] + side * L * 0.28, base[1] - 0.012, base[2] + L * 0.22]];
  const tf = frames(tp, Y);
  sweep(m, tp.map((c, i) => ({ c, a: tf[i].a, b: tf[i].b, r1: r * lerp(0.42, 0.3, i / 2), r2: r * lerp(0.42, 0.3, i / 2), w })), { segs: 8, capStart: true, capEnd: true, capBulge: 0.9 });
}

// ---------- 머리 ----------
/** 머리 표면의 한 점 (u: 경도 0..1, 0이 정면 / v: 0 아래 → 1 위) */
export function headPoint(sk: Skeleton, u: number, v: number): Vec3 {
  const d = sk.d;
  const g = (k: string) => sv(d.fs, k);
  const [rx, ry, rz] = d.headR;
  const ph = u * Math.PI * 2;
  const th = -Math.PI / 2 + Math.PI * v;
  const sp = Math.sin(ph);
  const cf = Math.cos(ph);
  const front = Math.max(0, cf);
  const h = Math.sin(th);
  const bump = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));
  let x: number, y: number, z: number;
  if (h >= 0) {
    // 머리 윗부분: 둥근 두개골. 이마 너비·관자놀이·이마 높이·이마 볼록
    const wm = 1 + g('foreheadWidth') * 0.09 * bump(h, 0.55, 0.25) + g('templeWidth') * 0.08 * bump(h, 0.12, 0.14);
    x = rx * Math.cos(th) * sp * wm;
    y = ry * h * (1 + g('foreheadHeight') * 0.1);
    z = rz * Math.cos(th) * cf;
    if (cf < 0) z *= 1.04;
    z *= 1 + 0.03 * front * h + g('foreheadRound') * 0.06 * front * front * bump(h, 0.45, 0.25);
  } else {
    // 얼굴 아랫부분: 높이마다 너비를 정한 선(광대 → 턱선 → 턱 끝)을 따라 좁아진다
    const s = -h;
    const wTop = Math.sqrt(Math.max(0, 1 - 0)) * (1 + g('templeWidth') * 0.08 * bump(0, 0.12, 0.14));
    const cbS = 0.24 - 0.12 * g('cheekboneHeight');
    const wCb = 0.985 * (1 + g('cheekboneWidth') * 0.08) + d.cheek * 0.04;
    const jawS = clamp(0.62 - 0.1 * g('jawHeight'), 0.4, 0.78);
    const wJaw = lerp(0.56, 0.84, d.jaw) * (1 + g('jawAngle') * 0.07) + 0.04 * d.masc;
    const pointy = d.chin;
    const wCs = wJaw * lerp(0.82, 0.5, pointy) * (1 + g('jawAngle') * 0.08) * (1 + g('chinWidth') * 0.22);
    const wTip = 0.03 + (1 - pointy) * 0.14 + g('chinWidth') * 0.05;
    const prof: [number, number][] = [
      [0, wTop],
      [cbS, wCb],
      [jawS, wJaw],
      [lerp(jawS, 1, 0.62), wCs],
      [1, Math.max(0.01, wTip)],
    ];
    const W = profile(prof, s);
    // 볼살: 광대 아래 볼록
    const ch = 1 + d.cheek * 0.08 * bump(s, (cbS + jawS) / 2, 0.18) * (0.3 + 0.7 * front);
    x = rx * W * ch * sp;
    y = -ry * s * d.lowerY;
    // 둥근 턱은 끝을 평평하게
    if (pointy < 0.5) y = Math.max(y, -ry * d.lowerY * lerp(0.94, 1, pointy * 2));
    z = rz * Math.cos(th) * cf;
    if (cf > 0) z *= 1 - 0.18 * s * s;
    else z *= 1 - 0.6 * Math.pow(s, 0.9);
    z += rz * 0.42 * s * s * Math.max(0, 0.4 + 0.6 * cf);
    z += rz * 0.1 * g('chinForward') * Math.pow(s, 3) * front;
  }
  if (cf > 0) z *= 1 - (0.08 - g('faceDepth') * 0.05) * Math.pow(cf, 4) + g('faceDepth') * 0.03 * front * front;
  // 콧날
  if (cf > 0.5 && d.nose > 0) {
    const ny = -ry * (0.42 - 0.08 * g('noseY'));
    const bb = Math.exp(-((x / (rx * 0.07 * (1 + 0.4 * g('noseWidth')))) ** 2) - ((y - ny) / (ry * 0.16 * (1 + 0.4 * g('noseLength')))) ** 2);
    z += rz * 0.045 * d.nose * bb * front;
  }
  return [d.headC[0] + x, d.headC[1] + y, d.headC[2] + z];
}

/** 얼굴 앞면 높이: (x, y)에서 머리 표면의 z (얼굴 장식을 붙일 때 쓴다) */
export class FaceSurface implements HeightField {
  private grid: Float32Array;
  readonly n = 64;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  constructor(sk: Skeleton) {
    const d = sk.d;
    this.x0 = d.headC[0] - d.headR[0];
    this.x1 = d.headC[0] + d.headR[0];
    this.y0 = d.headC[1] - d.headR[1];
    this.y1 = d.headC[1] + d.headR[1];
    const n = this.n;
    this.grid = new Float32Array(n * n).fill(NaN);
    const S = 170;
    for (let i = 0; i <= S; i++) for (let j = 0; j <= S; j++) {
      const u = -0.24 + (0.48 * i) / S;
      const p = headPoint(sk, (u + 1) % 1, j / S);
      const gx = Math.round(((p[0] - this.x0) / (this.x1 - this.x0)) * (n - 1));
      const gy = Math.round(((p[1] - this.y0) / (this.y1 - this.y0)) * (n - 1));
      if (gx < 0 || gy < 0 || gx >= n || gy >= n) continue;
      const k = gy * n + gx;
      if (!(this.grid[k] >= p[2])) this.grid[k] = p[2];
    }
    // 빈 칸은 이웃으로 채운다
    for (let pass = 0; pass < n; pass++) {
      let empty = 0;
      for (let k = 0; k < n * n; k++) {
        if (!Number.isNaN(this.grid[k])) continue;
        empty++;
        const gx = k % n, gy = (k / n) | 0;
        let s = 0, c = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = gx + dx, y = gy + dy;
          if (x < 0 || y < 0 || x >= n || y >= n) continue;
          const v = this.grid[y * n + x];
          if (!Number.isNaN(v)) { s += v; c++; }
        }
        if (c) this.grid[k] = s / c;
      }
      if (!empty) break;
    }
  }
  z(x: number, y: number): number {
    const n = this.n;
    const fx = clamp(((x - this.x0) / (this.x1 - this.x0)) * (n - 1), 0, n - 1.001);
    const fy = clamp(((y - this.y0) / (this.y1 - this.y0)) * (n - 1), 0, n - 1.001);
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy;
    const g = (a: number, b: number) => this.grid[b * n + a];
    return lerp(lerp(g(ix, iy), g(ix + 1, iy), tx), lerp(g(ix, iy + 1), g(ix + 1, iy + 1), tx), ty);
  }
}

export function buildBody(sk: Skeleton): MeshData {
  const d = sk.d;
  const m = new MeshData('body', 'skin');
  sweep(m, torsoRings(sk, { n: 28 }), { segs: 28, capStart: true, capEnd: true, capBulge: 0.3 });
  for (const side of [1, -1] as const) {
    sweep(m, legRings(sk, side, undefined, undefined, 22), { segs: 18, capStart: true, capEnd: true, capBulge: 0.3 });
    sweep(m, footRings(sk, side), { segs: 14, capStart: true, capEnd: true, capBulge: 0.8 });
    sweep(m, armRings(sk, side, undefined, undefined, 20), { segs: 16, capStart: true, capEnd: true, capBulge: 0.3 });
    handMesh(m, sk, side);
  }
  // 목
  const n0: Vec3 = [0, d.neckY - 0.03, -0.012 * d.ws];
  const n1: Vec3 = [0, d.chinY + d.headH * 0.12, d.headC[2] - d.headR[2] * 0.25];
  const np: Vec3[] = [];
  for (let i = 0; i <= 6; i++) np.push([0, lerp(n0[1], n1[1], i / 6), lerp(n0[2], n1[2], i / 6)]);
  const nf = frames(np, Z);
  sweep(
    m,
    np.map((c, i) => ({
      c, a: nf[i].a, b: nf[i].b, r1: d.neckR, r2: d.neckR * 0.95,
      w: blend(bi('neck'), bi('head'), smooth(0.55, 1, i / 6)),
    })),
    { segs: 14, capStart: true, capEnd: true },
  );
  // 머리
  latLong(m, (u, v) => headPoint(sk, u, v), 44, 30, () => [[bi('head'), 1]]);
  // 귀
  const eg = (k: string) => sv(d.fs, k);
  for (const side of [1, -1]) {
    const c: Vec3 = [side * d.headR[0] * 0.93, d.headC[1] - d.headR[1] * (0.12 - 0.1 * eg('earHeight')), d.headC[2] - d.headR[2] * 0.05];
    const er = d.headR[1] * 0.16 * (1 + 0.3 * eg('earSize'));
    const pointy = eg('earPointy');
    const out = 0.15 + 0.25 * eg('earAngle');
    latLong(
      m,
      (u, v) => {
        const ph = u * Math.PI * 2, th = -Math.PI / 2 + Math.PI * v;
        const up = Math.max(0, Math.sin(th));
        // 뾰족 귀: 위쪽을 뒤·위로 길게
        const stretch = 1 + pointy * 2.2 * up * up;
        return [
          c[0] + side * er * 0.3 * Math.cos(th) * Math.sin(ph) + side * er * out + side * er * pointy * 0.8 * up * up,
          c[1] + er * Math.sin(th) * (Math.sin(th) > 0 ? stretch * 0.75 + 0.25 : 1),
          c[2] + er * 0.55 * Math.cos(th) * Math.cos(ph) - er * pointy * 0.9 * up * up,
        ];
      },
      12, 10, () => [[bi('head'), 1]],
    );
  }
  return m;
}
