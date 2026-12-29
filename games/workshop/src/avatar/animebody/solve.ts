// anime-body(https://github.com/aigamedev916/anime-body, Apache License 2.0, Copyright 2026 The anime-body authors)의
// Rust 코드를 TypeScript로 옮기고 공방에 맞게 바꾼 것이다. 라이선스 전문은 이 폴더의 LICENSE, 표시는 NOTICE.
// 치수(가슴·허리·엉덩이·허벅지·종아리·목 둘레)를 넣으면 몸을 얼마나 움직일지 찾는다.
// 만들어진 몸을 줄자로 다시 재면서 맞을 때까지 고친다 (브로이든 방법). 줄자는 움푹한 곳을 가로질러 팽팽하게 감긴다.
import type { Vec3 } from '../skeleton';
import { Field, type GridData } from './grid';

export const MOVEMENTS = ['leg', 'trunk', 'foot', 'arm', 'hand', 'shoulder', 'calf', 'thigh', 'hip', 'waist', 'rib', 'upper_arm', 'neck', 'spread', 'fat', 'short', 'broad', 'short_broad', 'short_fat', 'broad_fat', 'thigh_fat'];
export const BREAST_MOVEMENTS = ['smaller', 'larger', 'largest'];
export const FACE_MOVEMENTS = [
  'face_width', 'jaw_width', 'chin_length', 'chin_forward', 'nose_forward', 'nose_length', 'mouth_width', 'mouth_height', 'eye_spacing', 'eye_height', 'tilt', 'tilt2', 'fat',
  'eye_width', 'eye_open', 'eye_corner', 'upper_lid', 'lower_lid',
] as const;
export const TAPES = ['bust', 'waist', 'hip', 'thigh', 'calf', 'neck'] as const;
export type TapeName = (typeof TAPES)[number];

const AMOUNTS = MOVEMENTS.length + BREAST_MOVEMENTS.length;
const at = (n: string) => MOVEMENTS.indexOf(n);
const LEG = at('leg'), TRUNK = at('trunk'), ARM = at('arm'), SHOULDER = at('shoulder');
const RIB = at('rib'), UPPER_ARM = at('upper_arm'), SPREAD = at('spread'), FAT = at('fat');
const ROUND = ['short', 'broad', 'short_broad', 'short_fat', 'broad_fat', 'thigh_fat'].map(at);
const FREE = ['waist', 'hip', 'thigh', 'calf', 'neck'].map(at);

const BREAST_LIMITS = [-1.0, 1.65];
const LARGER = 1.23;
const FAT_BREAST = 1.2;
const FAT_SHORT = 0.7;
const SHORT = 0.218, BROAD = 0.2, THICK = 0.15;
const UPPER_ARM_BY_CALF = 1.07;
const UPPER_ARM_LIMITS = [-0.192, 0.041];
const RIB_BY_WAIST = 0.95;
const SPREAD_BY_HIP = 0.1, SPREAD_BY_THIGH = 0.03, SPREAD_LEAST_BY_THIGH = 0.05, SPREAD_MOST = 0.01;

/** 줄자 하나: 높이마다 몸 둘레의 점들 */
export interface TapeLoops {
  /** 높이마다 점 묶음 */
  loops: Float32Array[];
  /** 여러 높이 가운데 가장 긴 것을 재는지 (아니면 가장 짧은 것) */
  longest: boolean;
}

/** 표준 몸과의 비율. girths는 TAPES 차례 */
export interface Ratios {
  girths: number[];
  shoulder: number;
  leg: number;
  arm: number;
  /** 살집 (0~0.5) */
  fat: number;
}

/** 표준 몸과의 비율로 받을 수 있는 범위 (이 밖에서는 피부가 접힌다) */
export const RATIO_RANGE: Record<TapeName, [number, number]> = {
  bust: [57.1 / 65.9, 79.6 / 65.9],
  waist: [44.8 / 49.91, 59.9 / 49.91],
  hip: [69.8 / 77.58, 89.3 / 77.58],
  thigh: [40.6 / 45.18, 52.0 / 45.18],
  calf: [25.8 / 29.38, 33.8 / 29.38],
  neck: [20.6 / 23.52, 27.1 / 23.52],
};

/** 서로 어울리지 않는 치수(굵은 허리에 아주 작은 가슴 등)를 만들 수 있는 끝까지 옮긴다 */
export function fitRatios(g: number[]): number[] {
  const o = g.map((v, k) => Math.min(RATIO_RANGE[TAPES[k]][1], Math.max(RATIO_RANGE[TAPES[k]][0], v)));
  o[0] = Math.min(0.148 + 1.03 * o[1], Math.max(0.276 + 0.644 * o[1], o[0]));
  o[2] = Math.min(1.12 * o[3], Math.max(0.95 * o[3], o[2]));
  return o;
}

/** 점들을 감싸는 줄의 길이 (볼록 껍질 둘레). q: [x, z] 이어 붙인 것 */
export function tight(q: Float64Array): number {
  const n = q.length / 2;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => q[a * 2] - q[b * 2] || q[a * 2 + 1] - q[b * 2 + 1]);
  const half = (list: number[]) => {
    const line: number[] = [];
    for (const p of list) {
      while (line.length > 1) {
        const a = line[line.length - 2], b = line[line.length - 1];
        if ((q[b * 2] - q[a * 2]) * (q[p * 2 + 1] - q[a * 2 + 1]) - (q[b * 2 + 1] - q[a * 2 + 1]) * (q[p * 2] - q[a * 2]) > 0) break;
        line.pop();
      }
      line.push(p);
    }
    let s = 0;
    for (let i = 1; i < line.length; i++) s += Math.hypot(q[line[i] * 2] - q[line[i - 1] * 2], q[line[i] * 2 + 1] - q[line[i - 1] * 2 + 1]);
    return s;
  };
  return half(order) + half(order.reverse());
}

interface Mark {
  at: number;
  moves: Float64Array;
}
interface Loop {
  p: Float32Array;
  /** 점마다 [움직임 × (x, z)] */
  m: Float32Array;
}

export class Solver {
  private readonly tapes: { loops: Loop[]; longest: boolean }[];
  /** 표준 몸의 둘레 (m) */
  readonly standard: number[];
  private readonly top: Mark;
  private readonly crotch: Mark;
  private readonly shoulder: Mark;
  private readonly wrist: Mark;
  private readonly slope: number[][];
  private readonly rib: number[];
  private readonly spread: number[];

  constructor(body: GridData, breast: GridData, tapes: TapeLoops[], marks: Vec3[]) {
    const fields = Array.from({ length: AMOUNTS }, (_, m) => {
      const g = m < body.kinds ? body : breast;
      const a = new Array(g.kinds).fill(0);
      a[m < body.kinds ? m : m - body.kinds] = 1;
      return new Field(g, a);
    });
    const move = (p: ArrayLike<number>, m: number) => {
      const o = [0, 0, 0];
      fields[m].add(p[0], p[1], p[2], o);
      return o;
    };
    this.tapes = tapes.map((t) => ({
      longest: t.longest,
      loops: t.loops.map((p) => {
        const n = p.length / 3;
        const M = new Float32Array(n * AMOUNTS * 2);
        for (let i = 0; i < n; i++) for (let m = 0; m < AMOUNTS; m++) {
          const u = move(p.subarray(i * 3, i * 3 + 3), m);
          M[(i * AMOUNTS + m) * 2] = u[0];
          M[(i * AMOUNTS + m) * 2 + 1] = u[2];
        }
        return { p, m: M };
      }),
    }));
    const mark = (p: Vec3, axis: number): Mark => ({ at: p[axis], moves: Float64Array.from({ length: AMOUNTS }, (_, m) => move(p, m)[axis]) });
    this.top = mark(marks[0], 1);
    this.crotch = mark(marks[1], 1);
    this.shoulder = mark(marks[2], 0);
    this.wrist = mark(marks[3], 0);
    this.standard = this.girths(new Float64Array(AMOUNTS));
    const slopeOf = (set: (a: Float64Array, v: number) => void, h: number) => {
      const g = (v: number) => {
        const a = new Float64Array(AMOUNTS);
        set(a, v);
        return this.girths(a);
      };
      const hi = g(h), lo = g(-h);
      return hi.map((v, k) => Math.log(v / lo[k]) / (2 * h));
    };
    const one = (m: number) => (a: Float64Array, v: number) => void (a[m] = v);
    this.slope = TAPES.map((_, k) => (k === 0 ? slopeOf(setBreast, 0.8) : slopeOf(one(FREE[k - 1]), 0.04)));
    this.rib = slopeOf(one(RIB), 0.04);
    this.spread = slopeOf(one(SPREAD), 0.01);
  }

  private girths(a: Float64Array): number[] {
    return this.tapes.map((t) => {
      let best = t.longest ? -Infinity : Infinity;
      for (const { p, m } of t.loops) {
        const n = p.length / 3;
        const q = new Float64Array(n * 2);
        for (let i = 0; i < n; i++) {
          let x = p[i * 3], z = p[i * 3 + 2];
          for (let k = 0; k < AMOUNTS; k++) if (a[k]) {
            x += a[k] * m[(i * AMOUNTS + k) * 2];
            z += a[k] * m[(i * AMOUNTS + k) * 2 + 1];
          }
          q[i * 2] = x;
          q[i * 2 + 1] = z;
        }
        const g = tight(q);
        best = t.longest ? Math.max(best, g) : Math.min(best, g);
      }
      return best;
    });
  }

  /** 비율에 맞는 움직임의 양 (몸 21가지 + 가슴 3가지) */
  solve(want: Ratios): Float64Array {
    const [, waist, hip, thigh, calf] = want.girths.map((r) => r - 1);
    const a = new Float64Array(AMOUNTS);
    const moved = (k: Mark) => {
      let s = 0;
      for (let m = 0; m < AMOUNTS; m++) s += a[m] * k.moves[m];
      return s;
    };
    const { top, crotch, shoulder, wrist } = this;
    const up = -moved(top);
    const middle = crotch.at * (want.leg - 1) - moved(crotch);
    const det = top.moves[LEG] * crotch.moves[TRUNK] - top.moves[TRUNK] * crotch.moves[LEG];
    a[LEG] = (up * crotch.moves[TRUNK] - top.moves[TRUNK] * middle) / det;
    a[TRUNK] = (top.moves[LEG] * middle - up * crotch.moves[LEG]) / det;
    a[UPPER_ARM] = Math.min(UPPER_ARM_LIMITS[1], Math.max(UPPER_ARM_LIMITS[0], UPPER_ARM_BY_CALF * calf));
    a[SPREAD] = Math.min(SPREAD_MOST, Math.max(SPREAD_BY_HIP * hip - SPREAD_BY_THIGH * thigh, SPREAD_LEAST_BY_THIGH * thigh));
    const rib = RIB_BY_WAIST * waist;
    const spread = a[SPREAD];
    // 가슴이 갈비뼈에 붙은 자리가 좁아지면 그만큼 덜 커질 수 있다
    const largest = BREAST_LIMITS[1] * (1 + Math.min(0, rib));
    const flesh = want.fat * (1 + FAT_SHORT * Math.min(0, a[TRUNK]));
    const put = (s: number[], fat: number) => {
      a[FAT] = fat;
      FREE.forEach((m, k) => (a[m] = s[k + 1]));
      const breast = Math.min(largest, Math.max(BREAST_LIMITS[0], s[0]));
      const large = Math.max(0, breast / largest);
      setBreast(a, breast + FAT_BREAST * (1 - large) * fat);
      // 가슴만으로 모자란 치수는 갈비뼈가 맡는다
      a[RIB] = rib + (this.slope[0][0] / this.rib[0]) * (s[0] - breast);
      setRound(a);
      a[SHOULDER] = 0;
      a[ARM] = 0;
      const out = shoulder.at * (want.shoulder - 1) - moved(shoulder);
      const along = (wrist.at - shoulder.at) * (want.arm - 1) - (moved(wrist) - moved(shoulder));
      const sm = shoulder.moves, wm = wrist.moves;
      const ds = wm[SHOULDER] - sm[SHOULDER], da = wm[ARM] - sm[ARM];
      const d = sm[SHOULDER] * da - sm[ARM] * ds;
      a[SHOULDER] = (out * da - sm[ARM] * along) / d;
      a[ARM] = (sm[SHOULDER] * along - out * ds) / d;
    };
    const off = () => this.girths(a).map((g, k) => Math.log(g / this.standard[k] / want.girths[k]));
    const slope = TAPES.map((_, k) => TAPES.map((__, m) => this.slope[m][k]));
    let s = linear(slope, want.girths.map((g, k) => Math.log(g) - this.rib[k] * rib - this.spread[k] * spread));
    put(s, 0);
    let e = off();
    for (let turn = 0; turn < 12 && e.some((v) => Math.abs(v) >= 5e-4); turn++) {
      const step = linear(slope, e.map((v) => -v));
      s = s.map((v, k) => v + step[k]);
      put(s, 0);
      const next = off();
      const size = step.reduce((q, v) => q + v * v, 0) || 1;
      for (let k = 0; k < 6; k++) {
        const guess = step.reduce((q, v, m) => q + slope[k][m] * v, 0);
        for (let m = 0; m < 6; m++) slope[k][m] += ((next[k] - e[k] - guess) * step[m]) / size;
      }
      e = next;
    }
    put(s, flesh);
    return a;
  }
}

function setRound(a: Float64Array): void {
  const short = Math.max(0, -a[TRUNK]) / SHORT, broad = Math.max(0, a[FREE[0]]) / BROAD, fat = a[FAT];
  const thigh = Math.max(0, a[FREE[2]]) / THICK;
  [short, broad, short * broad, short * fat, broad * fat, thigh * fat].forEach((v, k) => (a[ROUND[k]] = v));
}

function setBreast(a: Float64Array, size: number): void {
  const n = MOVEMENTS.length;
  a[n] = Math.min(0, size);
  a[n + 1] = Math.min(LARGER, Math.max(0, size));
  a[n + 2] = Math.max(0, size - LARGER);
}

/** 여섯 개짜리 연립방정식 */
export function linear(m0: number[][], b0: number[]): number[] {
  const n = b0.length;
  const m = m0.map((r) => [...r]);
  const b = [...b0];
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    [m[i], m[p]] = [m[p], m[i]];
    [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = m[r][i] / m[i][i];
      for (let c = i; c < n; c++) m[r][c] -= f * m[i][c];
      b[r] -= f * b[i];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let c = i + 1; c < n; c++) b[i] -= m[i][c] * b[c];
    b[i] /= m[i][i];
  }
  return b;
}
