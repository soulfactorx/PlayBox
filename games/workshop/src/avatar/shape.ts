// 기본 모델(base.ts)을 설정대로 바꾼다.
//  1) 모프: 얼굴형·코·귀·가슴·허리처럼 미리 만들어 둔 모양을 섞는다.
//  2) 뼈 길이: 키, 등신, 다리·팔·몸통 길이, 손발 크기는 뼈를 늘이고 줄여서 바꾼다.
//  3) 잰 값: 바뀐 몸에서 머리 크기, 허리 높이, 다리 굵기 등을 재서 머리카락·옷·얼굴 그림이 맞춰 붙게 한다.
import { boneIndex, BONE_NAMES, BONE_PARENT, type BodyDims, type BoneName, type FaceMarks, type Skeleton, type Vec3 } from './skeleton';
import type { BaseData } from './base';
import type { AvatarSpec } from './spec';
import { sv } from './sculpt';
import { MeshData } from './geom';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 기본 모델 키 (m) */
export const BASE_HEIGHT = 1.523;

export interface Shaped {
  pos: Float32Array;
  nrm: Float32Array;
  idx: Uint32Array;
  joints: Uint8Array;
  weights: Float32Array;
  sk: Skeleton;
}

const FACE_MORPH_KEYS = [
  'headWidth', 'foreheadHeight', 'foreheadWidth', 'foreheadRound', 'templeWidth', 'cheekboneWidth', 'cheekboneHeight',
  'jawAngle', 'jawHeight', 'chinWidth', 'chinForward', 'faceDepth', 'noseY', 'noseTip', 'noseWidth', 'noseLength',
  'earSize', 'earHeight', 'earPointy', 'earAngle',
];
const BODY_MORPH_KEYS = ['chestWidth', 'waist', 'hips', 'upperArm', 'forearm', 'thigh', 'calf', 'knee', 'ankle', 'neckThick'];

/** 설정 → 모프 이름별 섞는 양 */
export function morphWeights(spec: AvatarSpec): Record<string, number> {
  const f = spec.face, b = spec.body;
  const m = clamp(b.masculine, 0, 1);
  const w: Record<string, number> = {};
  const add = (k: string, v: number) => { w[k] = (w[k] ?? 0) + v; };
  for (const k of FACE_MORPH_KEYS) add(k, sv(f.sculpt, k));
  for (const k of BODY_MORPH_KEYS) add(k, sv(b.sculpt, k));
  add('jaw', (clamp(f.jaw ?? 0.45, 0, 1) - 0.45) * 2 + 0.4 * m);
  add('chin', (clamp(f.chin ?? 0.6, 0, 1) - 0.6) * 2 - 0.4 * m);
  add('cheek', (clamp(f.cheek ?? 0.35, 0, 1) - 0.35) * 1.6);
  add('faceLength', (clamp(f.faceLength ?? 0.45, 0, 1) - 0.45) * 2);
  add('nose', (clamp(f.nose ?? 1, 0, 1.6) - 1) * 1.4);
  const bust = clamp(b.bust, 0, 1) * (1 - m);
  add('bust', bust < 0.35 ? (bust - 0.35) / 0.35 : ((bust - 0.35) / 0.65) * 1.3);
  add('build', (clamp(b.build, 0.7, 1.4) - 1) / 0.25 + 0.3 * m);
  add('waist', 0.7 * m);
  add('hips', -0.6 * m);
  add('chestWidth', 0.6 * m);
  add('neckThick', 0.7 * m);
  add('upperArm', 0.4 * m);
  add('forearm', 0.3 * m);
  return w;
}

interface Xf {
  /** 원래 뼈 머리 */
  o: Vec3;
  /** 바뀐 뼈 머리 */
  n: Vec3;
  /** 3x3 (행 우선) */
  M: number[];
}

function scaleAlong(u: Vec3, l: number, t: number): number[] {
  // l * u uᵀ + t * (I - u uᵀ)
  const M: number[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M.push((i === j ? t : 0) + (l - t) * u[i] * u[j]);
  return M;
}
const mulM = (A: number[], B: number[]): number[] => {
  const C: number[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C.push(A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]);
  return C;
};
const apply = (x: Xf, p: Vec3): Vec3 => {
  const d = [p[0] - x.o[0], p[1] - x.o[1], p[2] - x.o[2]];
  const M = x.M;
  return [x.n[0] + M[0] * d[0] + M[1] * d[1] + M[2] * d[2], x.n[1] + M[3] * d[0] + M[4] * d[1] + M[5] * d[2], x.n[2] + M[6] * d[0] + M[7] * d[1] + M[8] * d[2]];
};

/** 뼈마다 늘이는 양: [길이 방향, 굵기 방향] */
function boneScales(spec: AvatarSpec): { s: Record<BoneName, [number, number]>; head: number; slope: number; slim: number } {
  const b = spec.body;
  const bs = (k: string) => sv(b.sculpt, k);
  const N = clamp(b.heads, 2.5, 8.5);
  const m = clamp(b.masculine, 0, 1);
  const chibi = clamp((7 - N) / 4.5, 0, 1);
  const head = (1 + 0.75 * chibi) * (1 + 0.12 * bs('headSize'));
  // 등신 N이 되도록 몸 길이 배율을 정한다 (기본 모델: 머리 0.217 m, 턱 아래 1.306 m, 7등신)
  const bl = ((N - 1) * head * 0.217) / 1.306;
  const thick = Math.pow(bl, 0.6) * (1 + 0.25 * chibi);
  const legs = clamp(b.legs, 0.8, 1.2);
  const torsoL = 1 + 0.12 * bs('torsoLength');
  const s = {} as Record<BoneName, [number, number]>;
  for (const n of BONE_NAMES) s[n] = [bl, thick];
  for (const n of ['hips', 'spine', 'chest', 'upperChest'] as const) s[n] = [bl * torsoL * lerp(1, 1.08, chibi), thick];
  s.neck = [bl * (1 + 0.45 * bs('neckLength')) * lerp(1, 0.6, chibi) * (1 + 0.08 * m), thick];
  s.head = [head, head];
  for (const side of ['left', 'right'] as const) {
    const arm = bl * (1 + 0.12 * bs('armLength'));
    s[`${side}Shoulder`] = [Math.pow(bl, 0.75) * (1 + 0.14 * bs('shoulderWidth') + 0.16 * m) * (1 + 0.2 * chibi), thick];
    s[`${side}UpperArm`] = [arm, thick];
    s[`${side}LowerArm`] = [arm, thick];
    const hand = Math.pow(bl, 0.8) * (1 + 0.2 * bs('handSize')) * (1 + 0.08 * m);
    s[`${side}Hand`] = [hand, hand];
    const leg = bl * legs * lerp(1, 0.85, chibi);
    s[`${side}UpperLeg`] = [leg, thick];
    s[`${side}LowerLeg`] = [leg, thick];
    const foot = Math.pow(bl, 0.75) * (1 + 0.15 * bs('footSize')) * (1 + 0.1 * m) * (1 + 0.2 * chibi);
    s[`${side}Foot`] = [foot, foot];
    s[`${side}Toes`] = [foot, foot];
  }
  return { s, head, slope: bs('shoulderSlope'), slim: clamp((N - 2.5) / 5.5, 0, 1) };
}

export function shapeBase(spec: AvatarSpec, base: BaseData): Shaped {
  const n = base.count;
  const P = new Float32Array(base.pos);
  // 1) 모프
  const mw = morphWeights(spec);
  for (const [k, v] of Object.entries(mw)) {
    if (Math.abs(v) < 1e-4) continue;
    const mo = base.morphs.get(k);
    if (!mo) continue;
    const { idx, delta } = mo;
    for (let i = 0; i < idx.length; i++) {
      const o = idx[i] * 3;
      P[o] += v * delta[i * 3];
      P[o + 1] += v * delta[i * 3 + 1];
      P[o + 2] += v * delta[i * 3 + 2];
    }
  }
  // 2) 뼈 길이
  const { s, head: headScale, slope, slim } = boneScales(spec);
  const xf = {} as Record<BoneName, Xf>;
  for (const b of BONE_NAMES) {
    const r = base.rest[b];
    const u0: Vec3 = [r.tail[0] - r.head[0], r.tail[1] - r.head[1], r.tail[2] - r.head[2]];
    const L = Math.hypot(u0[0], u0[1], u0[2]) || 1;
    const u: Vec3 = [u0[0] / L, u0[1] / L, u0[2] / L];
    let M = scaleAlong(u, s[b][0], s[b][1]);
    if (b === 'leftShoulder' || b === 'rightShoulder') {
      // 어깨 처짐: 쇄골만 기울인다 (팔은 수평 그대로 아래로 옮겨진다)
      const a = (b === 'leftShoulder' ? -1 : 1) * slope * 0.18;
      const c = Math.cos(a), sn = Math.sin(a);
      M = mulM([c, -sn, 0, sn, c, 0, 0, 0, 1], M);
    }
    const p = BONE_PARENT[b];
    xf[b] = { o: r.head, n: p ? apply(xf[p], r.head) : [...r.head], M };
  }
  const J = base.joints, W = base.weights;
  const xs = BONE_NAMES.map((b) => xf[b]);
  for (let i = 0; i < n; i++) {
    const p: Vec3 = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 4; k++) {
      const w = W[i * 4 + k];
      if (!w) continue;
      const q = apply(xs[J[i * 4 + k]], p);
      x += w * q[0]; y += w * q[1]; z += w * q[2];
    }
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
  }
  // 3) 바닥에 세우고 키 맞추기
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = P[i * 3 + 1];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const H = clamp(spec.body.height, 0.8, 2.1);
  const G = H / (maxY - minY);
  const fix = (p: Vec3): Vec3 => [p[0] * G, (p[1] - minY) * G, p[2] * G];
  for (let i = 0; i < n; i++) {
    P[i * 3] *= G;
    P[i * 3 + 1] = (P[i * 3 + 1] - minY) * G;
    P[i * 3 + 2] *= G;
  }
  const pos = {} as Record<BoneName, Vec3>;
  for (const b of BONE_NAMES) pos[b] = fix(xf[b].n);
  // 머리 쪽 기준점은 머리 뼈 변환으로 옮긴다
  const hp = (p: Vec3): Vec3 => fix(apply(xf.head, p));
  const nrm = computeNormals(P, base.idx);
  const sk: Skeleton = { pos, d: measure(spec, base, P, pos, hp, G * headScale, slim) };
  return { pos: P, nrm, idx: base.idx, joints: base.joints, weights: base.weights, sk };
}

export function computeNormals(P: Float32Array, I: Uint32Array): Float32Array {
  const N = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) { N[o] += nx; N[o + 1] += ny; N[o + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= l; N[i + 1] /= l; N[i + 2] /= l;
  }
  return N;
}

/** 꼭짓점 i가 이 뼈들에 붙은 정도 */
function boneW(base: BaseData, i: number, set: Set<number>): number {
  let s = 0;
  for (let k = 0; k < 4; k++) if (set.has(base.joints[i * 4 + k])) s += base.weights[i * 4 + k];
  return s;
}

function measure(spec: AvatarSpec, base: BaseData, P: Float32Array, pos: Record<BoneName, Vec3>, hp: (p: Vec3) => Vec3, headK: number, slim: number): BodyDims {
  const n = base.count;
  const bi = (names: BoneName[]) => new Set(names.map((b) => BONE_NAMES.indexOf(b)));
  const TORSO = bi(['hips', 'spine', 'chest', 'upperChest']);
  const CLAV = bi(['leftShoulder', 'rightShoulder']);
  const NECK = bi(['neck']);
  const L = base.landmarks;
  const H = clamp(spec.body.height, 0.8, 2.1);
  const m = clamp(spec.body.masculine, 0, 1);

  // 몸통 단면 (몸통 뼈 위주 꼭짓점만)
  const torsoIdx: number[] = [];
  for (let i = 0; i < n; i++) if (boneW(base, i, TORSO) + boneW(base, i, CLAV) + boneW(base, i, NECK) * 0.6 > 0.55) torsoIdx.push(i);
  const sliceT = (y: number, band: number) => {
    let hx = 0, zf = -Infinity, zb = Infinity, cnt = 0;
    for (const i of torsoIdx) {
      if (Math.abs(P[i * 3 + 1] - y) > band) continue;
      cnt++;
      hx = Math.max(hx, Math.abs(P[i * 3]));
      if (Math.abs(P[i * 3]) < band * 3) {
        zf = Math.max(zf, P[i * 3 + 2]);
        zb = Math.min(zb, P[i * 3 + 2]);
      }
    }
    return { cnt, hx, zf, zb };
  };
  // 목
  const chin = hp(L.chin);
  const neckY = pos.neck[1];
  let neckR = 0;
  {
    const y = (neckY + chin[1]) / 2;
    let c = 0;
    for (let i = 0; i < n; i++) {
      if (Math.abs(P[i * 3 + 1] - y) > 0.006 * H || boneW(base, i, NECK) < 0.4) continue;
      neckR += Math.hypot(P[i * 3], P[i * 3 + 2] - pos.neck[2]);
      c++;
    }
    neckR = c ? neckR / c : 0.035 * H;
  }
  const hipJointY = pos.leftUpperLeg[1];
  const crotchY = hipJointY - (pos.hips[1] - hipJointY) * 0.2 - 0.03 * (H / 1.6);
  // 단면 높이들
  const yTop = neckY + 0.012 * H;
  const ys: number[] = [];
  const NS = 14;
  for (let k = 0; k <= NS; k++) ys.push(lerp(crotchY, yTop, k / NS));
  const xsP: [number, number][] = [], zsP: [number, number][] = [], czP: [number, number][] = [];
  const band = 0.008 * (H / 1.6);
  let lastZ = { zf: 0.03, zb: -0.1 };
  for (const y of ys) {
    const sl = sliceT(y, band);
    if (!sl.cnt) continue;
    const zf = Number.isFinite(sl.zf) ? sl.zf : lastZ.zf;
    const zb = Number.isFinite(sl.zb) ? sl.zb : lastZ.zb;
    lastZ = { zf, zb };
    xsP.push([y, sl.hx]);
    zsP.push([y, (zf - zb) / 2]);
    czP.push([y, (zf + zb) / 2]);
  }
  // 허리(가장 잘록한 곳), 골반(가장 넓은 곳), 가슴
  const at = (pts: [number, number][], y: number) => {
    let best = pts[0];
    for (const p of pts) if (Math.abs(p[0] - y) < Math.abs(best[0] - y)) best = p;
    return best[1];
  };
  let waistY = pos.spine[1], waistHalf = Infinity;
  for (const [y, hx] of xsP) if (y > pos.hips[1] && y < pos.chest[1] + 0.02 * H && hx < waistHalf) { waistHalf = hx; waistY = y; }
  let hipY = pos.hips[1], hipHalf = 0;
  // 골반 너비는 다리까지 포함한 너비
  for (let k = 0; k <= 8; k++) {
    const y = lerp(crotchY, waistY, k / 8);
    let hx = 0;
    for (let i = 0; i < n; i++) if (Math.abs(P[i * 3 + 1] - y) < band && Math.abs(P[i * 3]) < 0.3 * H && boneW(base, i, bi(['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand'])) < 0.5) hx = Math.max(hx, Math.abs(P[i * 3]));
    if (hx > hipHalf) { hipHalf = hx; hipY = y; }
  }
  // 가슴 꼭짓점
  let bustP: Vec3 = [0, pos.chest[1], 0];
  for (let i = 0; i < n; i++) {
    const y = P[i * 3 + 1];
    if (y < pos.spine[1] || y > pos.upperChest[1] + 0.03 * H || P[i * 3] < 0) continue;
    if (boneW(base, i, TORSO) < 0.5) continue;
    if (P[i * 3 + 2] > bustP[2] || bustP[2] === 0) bustP = [P[i * 3], y, P[i * 3 + 2]];
  }
  const chestY = (bustP[1] - 0.12 * waistY) / 0.88;
  const chestHalf = at(xsP, chestY);
  const frontMid = at(czP, bustP[1]) + at(zsP, bustP[1]);
  const ws = (chin[1] / 1.372) * Math.pow(at(xsP, waistY) / 0.075, 0.3);
  const bustAmt = clamp((bustP[2] - frontMid) / (ws * 0.05), 0, 1.4);
  // 팔
  const armR: [number, number, number, number] = [0, 0, 0, 0];
  const radAt = (bone: BoneName, t: number, axisBone: BoneName, tail: Vec3) => {
    const a = pos[axisBone];
    const c: Vec3 = [lerp(a[0], tail[0], t), lerp(a[1], tail[1], t), lerp(a[2], tail[2], t)];
    const set = bi([bone]);
    const dir = [tail[0] - a[0], tail[1] - a[1], tail[2] - a[2]];
    const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    let s = 0, c2 = 0;
    for (let i = 0; i < n; i++) {
      const dx = P[i * 3] - c[0], dy = P[i * 3 + 1] - c[1], dz = P[i * 3 + 2] - c[2];
      const along = (dx * dir[0] + dy * dir[1] + dz * dir[2]) / dl;
      if (Math.abs(along) > 0.006 * H) continue;
      if (boneW(base, i, set) < 0.3) continue;
      const r = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
      s = Math.max(s, r);
      c2++;
    }
    return c2 ? s : 0.03 * H;
  };
  armR[0] = radAt('leftUpperArm', 0.4, 'leftUpperArm', pos.leftLowerArm) * 0.97;
  armR[1] = radAt('leftLowerArm', 0.05, 'leftLowerArm', pos.leftHand);
  armR[2] = radAt('leftLowerArm', 0.3, 'leftLowerArm', pos.leftHand);
  armR[3] = radAt('leftLowerArm', 0.97, 'leftLowerArm', pos.leftHand);
  const legR: [number, number, number, number] = [
    radAt('leftUpperLeg', 0.15, 'leftUpperLeg', pos.leftLowerLeg),
    radAt('leftLowerLeg', 0.03, 'leftLowerLeg', pos.leftFoot),
    radAt('leftLowerLeg', 0.32, 'leftLowerLeg', pos.leftFoot),
    radAt('leftLowerLeg', 0.92, 'leftLowerLeg', pos.leftFoot),
  ];
  // 손끝, 발 길이
  let fingerX = 0, toeZ = -Infinity;
  const FOOT = bi(['leftFoot', 'leftToes']);
  for (let i = 0; i < n; i++) {
    if (P[i * 3] > fingerX) fingerX = P[i * 3];
    if (P[i * 3] > 0 && P[i * 3 + 1] < pos.leftFoot[1] && boneW(base, i, FOOT) > 0.3) toeZ = Math.max(toeZ, P[i * 3 + 2]);
  }
  const footLen = Math.max(0.08, (toeZ - pos.leftFoot[2] - 0.01) / 0.8);
  // 머리 타원 (머리카락이 덮을 머리통)
  const headC = hp([0, 1.42, -0.058]);
  const hw = 1 + 0.07 * sv(spec.face.sculpt, 'headWidth');
  const headR: Vec3 = [0.082 * headK * hw, 0.105 * headK, 0.097 * headK];
  {
    // 모프로 머리통이 커졌으면 타원을 그만큼 키운다 (머리카락이 덮도록)
    const HEAD = bi(['head']);
    const eyeY = hp(L.eye)[1];
    let k = 1;
    for (let i = 0; i < n; i++) {
      const y = P[i * 3 + 1];
      if (y < eyeY) continue;
      const x = Math.abs(P[i * 3]);
      if (y < eyeY + 0.04 * headK && x > 0.072 * headK * hw) continue; // 귀
      if (boneW(base, i, HEAD) < 0.6) continue;
      const dx = x / headR[0], dy = (y - headC[1]) / headR[1], dz = (P[i * 3 + 2] - headC[2]) / headR[2];
      k = Math.max(k, Math.sqrt(dx * dx + dy * dy + dz * dz));
    }
    headR[0] *= k; headR[1] *= k; headR[2] *= k;
  }
  // 얼굴 그림 기준점
  const eye = hp(L.eye), nose = hp(L.noseTip), mouth = hp(L.mouth);
  const lm: FaceMarks = { eyeX: eye[0], eyeY: eye[1], eyeW: 0.0215 * headK, noseY: nose[1] + 0.004 * headK, mouthY: mouth[1] - 0.0015 * headK };
  const f = spec.face;
  const hipsY = pos.hips[1];
  return {
    height: H,
    headH: 0.217 * headK,
    headC,
    headR,
    chinY: chin[1],
    neckY,
    neckR,
    shoulderY: pos.leftUpperArm[1],
    shoulderHalf: Math.abs(pos.leftUpperArm[0]) + armR[0] * 0.6,
    chestY,
    chestHalf,
    waistY,
    waistHalf,
    hipY: Math.max(hipY, hipsY - 0.02 * H),
    hipHalf,
    crotchY,
    depth: ws,
    legX: Math.abs(pos.leftUpperLeg[0]),
    kneeY: pos.leftLowerLeg[1],
    ankleY: pos.leftFoot[1],
    footLen,
    armR,
    legR,
    fingerX,
    ws,
    masc: m,
    bust: bustAmt,
    slim,
    jaw: clamp(f.jaw ?? 0.45, 0, 1),
    chin: clamp(f.chin ?? 0.6, 0, 1),
    cheek: clamp(f.cheek ?? 0.35, 0, 1),
    lowerY: 1,
    nose: clamp(f.nose ?? 1, 0, 1.6),
    fs: f.sculpt ?? {},
    hand: 1 + 0.2 * sv(spec.body.sculpt, 'handSize'),
    foot: 1 + 0.15 * sv(spec.body.sculpt, 'footSize'),
    torso: { xs: xsP, zs: zsP, cz: czP },
    lm,
  };
}

/** 얼굴 앞면 높이 지도: 눈·눈썹·입 그림을 바뀐 얼굴 표면에 붙이는 데 쓴다. */
export class MeshFaceSurface {
  private grid: Float32Array;
  readonly n = 128;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  constructor(sh: Shaped, base: BaseData) {
    const d = sh.sk.d;
    this.x0 = d.headC[0] - d.headR[0] * 1.05;
    this.x1 = d.headC[0] + d.headR[0] * 1.05;
    this.y0 = d.chinY - d.headR[1] * 0.1;
    this.y1 = d.headC[1] + d.headR[1];
    const n = this.n;
    const g = (this.grid = new Float32Array(n * n).fill(NaN));
    const P = sh.pos, I = sh.idx, N = sh.nrm;
    const headB = BONE_NAMES.indexOf('head');
    const isHead = (v: number) => {
      let w = 0;
      for (let k = 0; k < 4; k++) if (base.joints[v * 4 + k] === headB) w += base.weights[v * 4 + k];
      return w > 0.5;
    };
    const sx = (n - 1) / (this.x1 - this.x0), sy = (n - 1) / (this.y1 - this.y0);
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      if (!isHead(a) || !isHead(b) || !isHead(c)) continue;
      if (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2] < 0.15) continue;
      const ax = (P[a * 3] - this.x0) * sx, ay = (P[a * 3 + 1] - this.y0) * sy, az = P[a * 3 + 2];
      const bx = (P[b * 3] - this.x0) * sx, by = (P[b * 3 + 1] - this.y0) * sy, bz = P[b * 3 + 2];
      const cx = (P[c * 3] - this.x0) * sx, cy = (P[c * 3 + 1] - this.y0) * sy, cz = P[c * 3 + 2];
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-12) continue;
      const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxX = Math.min(n - 1, Math.ceil(Math.max(ax, bx, cx)));
      const minY = Math.max(0, Math.floor(Math.min(ay, by, cy))), maxY = Math.min(n - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
        const w0 = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area;
        const w1 = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const z = w0 * az + w1 * bz + w2 * cz;
        const k = y * n + x;
        if (!(g[k] >= z)) g[k] = z;
      }
    }
    for (let pass = 0; pass < n; pass++) {
      let empty = 0;
      for (let k = 0; k < n * n; k++) {
        if (!Number.isNaN(g[k])) continue;
        empty++;
        const gx = k % n, gy = (k / n) | 0;
        let s = 0, c = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = gx + dx, y = gy + dy;
          if (x < 0 || y < 0 || x >= n || y >= n) continue;
          const v = g[y * n + x];
          if (!Number.isNaN(v)) { s += v; c++; }
        }
        if (c) g[k] = s / c;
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

/** 바뀐 기본 몸을 MeshData로. hide(p)가 참인 꼭짓점만으로 된 삼각형은 뺀다 (옷 속). */
export function baseBodyMesh(sh: Shaped, hide: ((p: Vec3) => boolean) | null): MeshData {
  const m = new MeshData('body', 'skin');
  const n = sh.pos.length / 3;
  const hidden = new Uint8Array(n);
  if (hide) for (let i = 0; i < n; i++) {
    // 머리는 절대 지우지 않는다
    let h = 0;
    for (let k = 0; k < 4; k++) if (sh.joints[i * 4 + k] === boneIndex('head')) h += sh.weights[i * 4 + k];
    if (h <= 0.6) hidden[i] = hide([sh.pos[i * 3], sh.pos[i * 3 + 1], sh.pos[i * 3 + 2]]) ? 1 : 0;
  }
  const remap = new Int32Array(n).fill(-1);
  const I = sh.idx;
  const use = (v: number) => {
    if (remap[v] >= 0) return remap[v];
    remap[v] = m.count;
    m.pos.push(sh.pos[v * 3], sh.pos[v * 3 + 1], sh.pos[v * 3 + 2]);
    m.nrm.push(sh.nrm[v * 3], sh.nrm[v * 3 + 1], sh.nrm[v * 3 + 2]);
    m.uv.push(0, 0);
    for (let k = 0; k < 4; k++) {
      m.joints.push(sh.joints[v * 4 + k]);
      m.weights.push(sh.weights[v * 4 + k]);
    }
    return remap[v];
  };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (hidden[a] && hidden[b] && hidden[c]) continue;
    m.tri(use(a), use(b), use(c));
  }
  return m;
}
