// 모양을 만드는 기본 도구: 꼭짓점·삼각형·뼈 가중치를 모으는 MeshData와,
// 단면(타원)을 길을 따라 이어 붙이는 sweep(관 만들기).
import type { Vec3 } from './skeleton';

/** [뼈 번호, 가중치] 최대 4개 */
export type Weights = [number, number][];

export interface Morph {
  name: string;
  delta: Float32Array;
}

export class MeshData {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  joints: number[] = [];
  weights: number[] = [];
  idx: number[] = [];
  /** 모프(깜빡임 등)용 꼭짓점 이동. 이름 → 꼭짓점별 [dx,dy,dz]를 이어 붙인 배열 (없는 꼭짓점은 0) */
  morph = new Map<string, number[]>();

  constructor(
    public name: string,
    /** 재질 키 (같은 키는 같은 재질) */
    public material: string,
  ) {}

  get count(): number {
    return this.pos.length / 3;
  }

  vert(p: Vec3, w: Weights, uv: [number, number] = [0, 0]): number {
    this.pos.push(p[0], p[1], p[2]);
    this.uv.push(uv[0], uv[1]);
    const ws = normWeights(w);
    for (let k = 0; k < 4; k++) {
      this.joints.push(ws[k]?.[0] ?? 0);
      this.weights.push(ws[k]?.[1] ?? 0);
    }
    return this.count - 1;
  }

  /** 이미 합이 1로 맞춰진 가중치 네 개를 그대로 쓰는 빠른 길 */
  vertRaw(x: number, y: number, z: number, J: ArrayLike<number>, W: ArrayLike<number>, at: number, uv?: [number, number]): number {
    this.pos.push(x, y, z);
    this.uv.push(uv ? uv[0] : 0, uv ? uv[1] : 0);
    for (let k = 0; k < 4; k++) {
      this.joints.push(J[at + k]);
      this.weights.push(W[at + k]);
    }
    return this.count - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /** 삼각형 [from, to) 범위를 바깥(center 반대쪽)을 보게 돌려 놓는다. */
  orientOutward(fromTri: number, toTri: number, center?: Vec3): void {
    const P = this.pos;
    let c = center;
    if (!c) {
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (let t = fromTri; t < toTri; t++) for (let k = 0; k < 3; k++) {
        const i = this.idx[t * 3 + k] * 3;
        sx += P[i]; sy += P[i + 1]; sz += P[i + 2]; n++;
      }
      c = [sx / n, sy / n, sz / n];
    }
    let s = 0;
    for (let t = fromTri; t < toTri; t++) {
      const [n, m] = faceNormalCentroid(P, this.idx, t);
      s += n[0] * (m[0] - c[0]) + n[1] * (m[1] - c[1]) + n[2] * (m[2] - c[2]);
    }
    if (s < 0) {
      for (let t = fromTri; t < toTri; t++) {
        const k = t * 3;
        const tmp = this.idx[k + 1];
        this.idx[k + 1] = this.idx[k + 2];
        this.idx[k + 2] = tmp;
      }
    }
  }

  get triCount(): number {
    return this.idx.length / 3;
  }

  /** 면적 가중 평균으로 꼭짓점 법선을 만든다. */
  computeNormals(): void {
    const n = new Float64Array(this.pos.length);
    for (let t = 0; t < this.triCount; t++) {
      const [a, b, c] = [this.idx[t * 3] * 3, this.idx[t * 3 + 1] * 3, this.idx[t * 3 + 2] * 3];
      const P = this.pos;
      const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]];
      const e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
      const fx = e1[1] * e2[2] - e1[2] * e2[1];
      const fy = e1[2] * e2[0] - e1[0] * e2[2];
      const fz = e1[0] * e2[1] - e1[1] * e2[0];
      for (const v of [a, b, c]) {
        n[v] += fx; n[v + 1] += fy; n[v + 2] += fz;
      }
    }
    this.nrm = [];
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      this.nrm.push(n[i] / l, n[i + 1] / l, n[i + 2] / l);
    }
  }

  /** 꼭짓점 i의 모프 이동값을 정한다. */
  setMorph(name: string, i: number, d: Vec3): void {
    let arr = this.morph.get(name);
    if (!arr) {
      arr = [];
      this.morph.set(name, arr);
    }
    while (arr.length < this.pos.length) arr.push(0);
    arr[i * 3] = d[0];
    arr[i * 3 + 1] = d[1];
    arr[i * 3 + 2] = d[2];
  }

  /** 모프 이름 순서대로 꼭짓점 수에 맞춘 배열 */
  morphs(): Morph[] {
    return [...this.morph.entries()].map(([name, arr]) => {
      const d = new Float32Array(this.pos.length);
      d.set(arr.slice(0, this.pos.length));
      return { name, delta: d };
    });
  }

  /** 다른 MeshData를 이 안에 합친다 (같은 재질끼리 묶어 그리기 횟수를 줄인다). */
  append(o: MeshData): void {
    const base = this.count;
    // 큰 메시도 안전하게 (push(...배열)은 인자 수 제한에 걸린다)
    for (const k of ['pos', 'nrm', 'uv', 'joints', 'weights'] as const) for (const v of o[k]) this[k].push(v);
    for (const i of o.idx) this.idx.push(i + base);
    const names = new Set([...this.morph.keys(), ...o.morph.keys()]);
    for (const n of names) {
      let a = this.morph.get(n);
      if (!a) {
        a = [];
        this.morph.set(n, a);
      }
      while (a.length < base * 3) a.push(0);
      a.length = base * 3;
      const b = o.morph.get(n) ?? [];
      for (let k = 0; k < o.pos.length; k++) a.push(b[k] ?? 0);
    }
  }
}

function faceNormalCentroid(P: number[], idx: number[], t: number): [Vec3, Vec3] {
  const [a, b, c] = [idx[t * 3] * 3, idx[t * 3 + 1] * 3, idx[t * 3 + 2] * 3];
  const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]];
  const e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
  return [
    [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]],
    [(P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3],
  ];
}

export function normWeights(w: Weights): Weights {
  const merged = new Map<number, number>();
  for (const [b, v] of w) if (v > 1e-4) merged.set(b, (merged.get(b) ?? 0) + v);
  const arr = [...merged.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
  const s = arr.reduce((a, [, v]) => a + v, 0) || 1;
  if (!arr.length) return [[0, 1]];
  return arr.map(([b, v]) => [b, v / s]);
}

/** 두 뼈 사이를 t(0..1)로 섞는다 */
export const blend = (a: number, b: number, t: number): Weights => [[a, 1 - t], [b, t]];

export const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// ---------- 벡터 ----------
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: Vec3): Vec3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

// ---------- 관 만들기 ----------

export interface Ring {
  /** 단면 중심 */
  c: Vec3;
  /** 단면의 두 축 (a × b 가 진행 방향) */
  a: Vec3;
  b: Vec3;
  r1: number;
  r2: number;
  w: Weights;
  /** 꼭짓점마다 가중치를 따로 정할 때 (치마처럼 다리를 따라가야 하는 옷) */
  wAt?: (p: Vec3) => Weights;
  /** 각도(0..2π)마다 반지름 배율. a축 방향이 0 */
  shape?: (th: number) => number;
  /** 단면 중심을 각도마다 밀기 (치마 주름 등) */
  push?: (th: number) => Vec3;
}

export interface SweepOpts {
  segs: number;
  capStart?: boolean;
  capEnd?: boolean;
  /** 모든 반지름에 더할 두께 (옷을 몸보다 살짝 크게) */
  inflate?: number;
  /** 뚜껑을 둥글게 내미는 정도 (반지름 배율) */
  capBulge?: number;
}

export function sweep(m: MeshData, rings: Ring[], o: SweepOpts): void {
  const t0 = m.triCount;
  const segs = o.segs;
  const inf = o.inflate ?? 0;
  const start = m.count;
  for (const r of rings) {
    for (let k = 0; k < segs; k++) {
      const th = (k / segs) * Math.PI * 2;
      const s = r.shape ? r.shape(th) : 1;
      const ca = Math.cos(th) * ((r.r1 + inf) * s);
      const sb = Math.sin(th) * ((r.r2 + inf) * s);
      let p: Vec3 = [r.c[0] + r.a[0] * ca + r.b[0] * sb, r.c[1] + r.a[1] * ca + r.b[1] * sb, r.c[2] + r.a[2] * ca + r.b[2] * sb];
      if (r.push) p = add(p, r.push(th));
      m.vert(p, r.wAt ? r.wAt(p) : r.w, [k / segs, 0]);
    }
  }
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let k = 0; k < segs; k++) {
      const a = start + i * segs + k;
      const b = start + i * segs + ((k + 1) % segs);
      const c = start + (i + 1) * segs + ((k + 1) % segs);
      const d = start + (i + 1) * segs + k;
      m.tri(a, b, c);
      m.tri(a, c, d);
    }
  }
  const cap = (ri: number, dirSign: number) => {
    const r = rings[ri];
    const tdir = norm(cross(r.a, r.b));
    const bulge = (o.capBulge ?? 0.4) * Math.min(r.r1, r.r2) * dirSign;
    const ci = m.vert(add(r.c, mul(tdir, bulge)), r.w);
    for (let k = 0; k < segs; k++) m.tri(ci, start + ri * segs + k, start + ri * segs + ((k + 1) % segs));
  };
  if (o.capStart) cap(0, -1);
  if (o.capEnd) cap(rings.length - 1, 1);
  // 진행 방향 축을 따라 중심을 잡고 바깥쪽을 보게 맞춘다.
  orientTube(m, t0, rings);
}

/** 관의 각 삼각형이 가장 가까운 고리 중심에서 바깥을 보도록 전체 방향을 정한다. */
function orientTube(m: MeshData, t0: number, rings: Ring[]): void {
  let s = 0;
  const P = m.pos;
  for (let t = t0; t < m.triCount; t++) {
    const [n, c] = faceNormalCentroid(P, m.idx, t);
    let best = rings[0].c;
    let bd = Infinity;
    for (const r of rings) {
      const d = (r.c[0] - c[0]) ** 2 + (r.c[1] - c[1]) ** 2 + (r.c[2] - c[2]) ** 2;
      if (d < bd) { bd = d; best = r.c; }
    }
    s += Math.sign(n[0] * (c[0] - best[0]) + n[1] * (c[1] - best[1]) + n[2] * (c[2] - best[2]));
  }
  if (s < 0) {
    for (let t = t0; t < m.triCount; t++) {
      const k = t * 3;
      const tmp = m.idx[k + 1];
      m.idx[k + 1] = m.idx[k + 2];
      m.idx[k + 2] = tmp;
    }
  }
}

/** 점들을 지나는 길을 따라 단면 축을 평행 이동으로 이어 간다. up: 첫 단면의 b축 방향 힌트 */
export function frames(path: Vec3[], up: Vec3): { t: Vec3; a: Vec3; b: Vec3 }[] {
  const out: { t: Vec3; a: Vec3; b: Vec3 }[] = [];
  let b = up;
  for (let i = 0; i < path.length; i++) {
    const p0 = path[Math.max(0, i - 1)];
    const p1 = path[Math.min(path.length - 1, i + 1)];
    const t = norm(sub(p1, p0));
    let bb = sub(b, mul(t, dot(b, t)));
    if (len(bb) < 1e-6) bb = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    bb = norm(sub(bb, mul(t, dot(bb, t))));
    const a = norm(cross(bb, t));
    out.push({ t, a, b: bb });
    b = bb;
  }
  return out;
}

/** 위도·경도 격자로 닫힌 면(머리 등)을 만든다. f(u: 0..1 경도, v: 0..1 아래→위) */
export function latLong(m: MeshData, f: (u: number, v: number) => Vec3, nu: number, nv: number, w: (p: Vec3) => Weights): void {
  const t0 = m.triCount;
  const start = m.count;
  for (let j = 1; j < nv; j++) for (let i = 0; i < nu; i++) {
    const p = f(i / nu, j / nv);
    m.vert(p, w(p), [i / nu, j / nv]);
  }
  const bottom = m.vert(f(0, 0), w(f(0, 0)));
  const top = m.vert(f(0, 1), w(f(0, 1)));
  const id = (i: number, j: number) => start + (j - 1) * nu + (i % nu);
  for (let j = 1; j + 1 < nv; j++) for (let i = 0; i < nu; i++) {
    m.tri(id(i, j), id(i + 1, j), id(i + 1, j + 1));
    m.tri(id(i, j), id(i + 1, j + 1), id(i, j + 1));
  }
  for (let i = 0; i < nu; i++) {
    m.tri(bottom, id(i + 1, 1), id(i, 1));
    m.tri(top, id(i, nv - 1), id(i + 1, nv - 1));
  }
  m.orientOutward(t0, m.triCount);
}
