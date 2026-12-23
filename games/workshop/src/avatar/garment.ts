// 옷 본뜨기: 기본 몸의 면을 그대로 떠서 옷을 만든다.
//  1) fit: 몸 꼭짓점을 밖으로 띄우고, 천처럼 팽팽하게 고르고(오목한 곳을 건너뜀), 원하는 모양으로 넓힌다.
//  2) cut: 목선·소매 끝·밑단 같은 선(값이 0인 곳)에서 면을 정확히 자른다.
//  3) 단: 자른 가장자리를 안으로 접어 두께를 준다.
// 뼈 가중치를 몸에서 그대로 받아서 어떤 체형·동작에서도 몸을 따라간다.
import type { MeshData } from './geom';
import type { Shaped } from './shape';
import { boneIndex, type Vec3 } from './skeleton';

/** 0보다 큰 쪽을 남긴다. p: 옷 꼭짓점 자리, b: 그 아래 몸 꼭짓점 자리 */
export type Field = (p: Vec3, b: Vec3) => number;

export interface FitOptions {
  /** 몸에서 띄우는 거리 (m) */
  offset: number | ((p: Vec3) => number);
  /** 고르기 횟수 (클수록 펑퍼짐하고 매끈하다) */
  smooth?: number;
  /** 고른 뒤에도 지킬 최소 거리 (offset의 배수, 기본 0.8) */
  keep?: number;
  /** 고른 다음 모양 바꾸기: 새 자리를 돌려준다 */
  shape?: (p: Vec3, n: Vec3) => Vec3;
  /** 주름: 법선 방향으로 더하는 높이 (m) */
  fold?: (p: Vec3) => number;
  /** 모양을 바꾼 뒤에는 최소 거리를 다시 지키지 않는다 (신발 바닥처럼 몸보다 안쪽이어도 될 때) */
  free?: boolean;
  /** 계산할 범위 (밖은 건너뜀) */
  region?: (p: Vec3) => boolean;
}

export interface PieceOptions {
  /** 가장자리 두께 (0이면 접지 않음) */
  hem?: number;
  /** 접은 단이 안쪽으로 들어가는 깊이 */
  hemIn?: number;
  /** 그림 좌표 */
  uv?: (p: Vec3) => [number, number];
}

interface Tmp {
  pos: number[];
  body: number[];
  nrm: number[];
  joints: number[];
  weights: number[];
  idx: number[];
}

const adjCache = new WeakMap<Uint32Array, { start: Uint32Array; list: Uint32Array }>();

function adjacency(idx: Uint32Array, n: number): { start: Uint32Array; list: Uint32Array } {
  const hit = adjCache.get(idx);
  if (hit) return hit;
  const cnt = new Uint32Array(n + 1);
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) cnt[idx[t + k]] += 2;
  const start = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + cnt[i];
  const list = new Uint32Array(start[n]);
  const at = start.slice();
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const v = idx[t + k];
    list[at[v]++] = idx[t + ((k + 1) % 3)];
    list[at[v]++] = idx[t + ((k + 2) % 3)];
  }
  const r = { start, list };
  adjCache.set(idx, r);
  return r;
}

export class Tailor {
  readonly n: number;
  /** 몸의 매끈한 법선 (오목한 곳에서도 뒤집히지 않게 조금 고른 것) */
  private nrm: Float32Array;
  /** fit 결과마다 계산한 꼭짓점들 (piece는 이 안에서만 자른다) */
  /** 색만 바꿀 때: 앞서 만든 fit 결과를 순서대로 다시 쓰고, 자르기는 건너뛴다 */
  readonly fits: Float32Array[] = [];
  private replay: Float32Array[] | null = null;
  private areas = new WeakMap<Float32Array, Uint32Array>();
  /** 머리뼈를 따라가는 꼭짓점 (머리가 큰 꼬마 체형에서는 볼이 어깨 높이까지 내려온다) */
  private head: Uint8Array;
  constructor(readonly sh: Shaped, replay?: Float32Array[]) {
    this.n = sh.pos.length / 3;
    this.head = new Uint8Array(this.n);
    const hb = boneIndex('head');
    for (let i = 0; i < this.n * 4; i++) if (sh.joints[i] === hb && sh.weights[i] > 0.6) this.head[i >> 2] = 1;
    this.replay = replay ? [...replay] : null;
    this.nrm = replay ? sh.nrm : this.relaxNormals(6);
  }

  private relaxNormals(it: number): Float32Array {
    const { start, list } = adjacency(this.sh.idx, this.n);
    let N = this.sh.nrm;
    for (let k = 0; k < it; k++) {
      const M = new Float32Array(N.length);
      for (let i = 0; i < this.n; i++) {
        let x = N[i * 3], y = N[i * 3 + 1], z = N[i * 3 + 2];
        for (let e = start[i]; e < start[i + 1]; e++) {
          const j = list[e] * 3;
          x += N[j] * 0.5; y += N[j + 1] * 0.5; z += N[j + 2] * 0.5;
        }
        const l = Math.hypot(x, y, z) || 1;
        M[i * 3] = x / l; M[i * 3 + 1] = y / l; M[i * 3 + 2] = z / l;
      }
      N = M;
    }
    return N;
  }

  /** 옷 꼭짓점 자리 (몸 꼭짓점과 1:1) */
  fit(o: FitOptions): Float32Array {
    const again = this.replay?.shift();
    if (again) return again;
    const { sh, n, nrm: N } = this;
    const B = sh.pos;
    const { start, list } = adjacency(sh.idx, n);
    const off = new Float32Array(n);
    /** 계산할 꼭짓점들 */
    const act = new Uint32Array(n);
    let na = 0;
    const P = new Float32Array(B);
    const p: Vec3 = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      p[0] = B[i * 3]; p[1] = B[i * 3 + 1]; p[2] = B[i * 3 + 2];
      if (o.region && !o.region(p)) continue;
      act[na++] = i;
      off[i] = typeof o.offset === 'number' ? o.offset : o.offset(p);
      for (let k = 0; k < 3; k++) P[i * 3 + k] += N[i * 3 + k] * off[i];
    }
    const keep = o.keep ?? 0.8;
    const it = o.smooth ?? 0;
    let Q = P;
    let R = new Float32Array(P);
    const pin = (X: Float32Array, i: number) => {
      // 몸 안으로 들어가지 않게 최소 거리 지키기
      const h = (X[i * 3] - B[i * 3]) * N[i * 3] + (X[i * 3 + 1] - B[i * 3 + 1]) * N[i * 3 + 1] + (X[i * 3 + 2] - B[i * 3 + 2]) * N[i * 3 + 2];
      const m = off[i] * keep;
      if (h < m) for (let k = 0; k < 3; k++) X[i * 3 + k] += N[i * 3 + k] * (m - h);
    };
    for (let s = 0; s < it; s++) {
      for (let a = 0; a < na; a++) {
        const i = act[a];
        let x = 0, y = 0, z = 0;
        const c = start[i + 1] - start[i];
        for (let e = start[i]; e < start[i + 1]; e++) {
          const j = list[e] * 3;
          x += Q[j]; y += Q[j + 1]; z += Q[j + 2];
        }
        R[i * 3] = Q[i * 3] * 0.4 + (x / c) * 0.6;
        R[i * 3 + 1] = Q[i * 3 + 1] * 0.4 + (y / c) * 0.6;
        R[i * 3 + 2] = Q[i * 3 + 2] * 0.4 + (z / c) * 0.6;
        pin(R, i);
      }
      const t = Q; Q = R; R = t;
    }
    if (o.shape || o.fold) for (let a = 0; a < na; a++) {
      const i = act[a];
      let q: Vec3 = [Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2]];
      const nn: Vec3 = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
      if (o.shape) q = o.shape(q, nn);
      if (o.fold) {
        const f = o.fold(q);
        q = [q[0] + nn[0] * f, q[1] + nn[1] * f, q[2] + nn[2] * f];
      }
      Q[i * 3] = q[0]; Q[i * 3 + 1] = q[1]; Q[i * 3 + 2] = q[2];
      if (!o.free) pin(Q, i);
    }
    this.fits.push(Q);
    this.areas.set(Q, act.subarray(0, na));
    return Q;
  }

  /** 모든 선(fields)이 0보다 큰 곳만 잘라 m에 더한다 */
  piece(m: MeshData, P: Float32Array, fields: Field[], o: PieceOptions = {}): void {
    if (this.replay) return;
    const { sh, n } = this;
    const B = sh.pos;
    // 첫 선으로 대부분을 걸러 낸다
    const inside = new Uint8Array(n);
    const act = this.areas.get(P);
    const p: Vec3 = [0, 0, 0], b: Vec3 = [0, 0, 0];
    for (let a = 0, na = act ? act.length : n; a < na; a++) {
      const i = act ? act[a] : a;
      if (this.head[i]) continue; // 머리에는 옷을 입히지 않는다
      for (let k = 0; k < 3; k++) { p[k] = P[i * 3 + k]; b[k] = B[i * 3 + k]; }
      // 1 = 범위 안, 3 = 범위 안이면서 첫 선도 넘음
      inside[i] = fields[0](p, b) > 0 ? 3 : 1;
    }
    const map = new Int32Array(n).fill(-1);
    let g: Tmp = { pos: [], body: [], nrm: [], joints: [], weights: [], idx: [] };
    const N = this.nrm;
    const add = (v: number) => {
      if (map[v] >= 0) return map[v];
      map[v] = g.pos.length / 3;
      for (let k = 0; k < 3; k++) {
        g.pos.push(P[v * 3 + k]);
        g.body.push(B[v * 3 + k]);
        g.nrm.push(N[v * 3 + k]);
      }
      for (let k = 0; k < 4; k++) {
        g.joints.push(sh.joints[v * 4 + k]);
        g.weights.push(sh.weights[v * 4 + k]);
      }
      return map[v];
    };
    const I = sh.idx;
    for (let t = 0; t < I.length; t += 3) {
      const x = inside[I[t]], y = inside[I[t + 1]], z = inside[I[t + 2]];
      if (!x || !y || !z || (x | y | z) < 3) continue;
      g.idx.push(add(I[t]), add(I[t + 1]), add(I[t + 2]));
    }
    for (const f of fields) g = clip(g, f);
    if (!g.idx.length) return;
    this.emit(m, g, o);
  }

  private emit(m: MeshData, g: Tmp, o: PieceOptions): void {
    const base = m.count;
    const cnt = g.pos.length / 3;
    const at = (i: number): Vec3 => [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]];
    const put = (q: Vec3, i: number, uv?: [number, number]) => m.vertRaw(q[0], q[1], q[2], g.joints, g.weights, i * 4, uv);
    for (let i = 0; i < cnt; i++) put(at(i), i, o.uv?.(at(i)));
    for (const i of g.idx) m.idx.push(base + i);
    const hem = o.hem ?? 0;
    if (!hem) return;
    // 가장자리 찾기 (한 번만 쓰인 변)
    const edges = new Map<number, [number, number, number]>();
    for (let t = 0; t < g.idx.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = g.idx[t + k], b = g.idx[t + ((k + 1) % 3)], c = g.idx[t + ((k + 2) % 3)];
      const key = Math.min(a, b) * cnt + Math.max(a, b);
      if (edges.has(key)) edges.delete(key);
      else edges.set(key, [a, b, c]);
    }
    // 가장자리 꼭짓점마다 천 안쪽 방향
    const inDir = new Map<number, Vec3>();
    for (const [a, b, c] of edges.values()) {
      const e: Vec3 = [(g.pos[a * 3] + g.pos[b * 3]) / 2, (g.pos[a * 3 + 1] + g.pos[b * 3 + 1]) / 2, (g.pos[a * 3 + 2] + g.pos[b * 3 + 2]) / 2];
      const s: Vec3 = [g.pos[b * 3] - g.pos[a * 3], g.pos[b * 3 + 1] - g.pos[a * 3 + 1], g.pos[b * 3 + 2] - g.pos[a * 3 + 2]];
      const l = s[0] * s[0] + s[1] * s[1] + s[2] * s[2] || 1e-12;
      const q: Vec3 = [g.pos[c * 3] - e[0], g.pos[c * 3 + 1] - e[1], g.pos[c * 3 + 2] - e[2]];
      const d = (q[0] * s[0] + q[1] * s[1] + q[2] * s[2]) / l;
      for (let k = 0; k < 3; k++) q[k] -= s[k] * d;
      const w = Math.sqrt(l) / (Math.hypot(q[0], q[1], q[2]) || 1);
      for (const v of [a, b]) {
        const r = inDir.get(v) ?? [0, 0, 0];
        for (let k = 0; k < 3; k++) r[k] += q[k] * w;
        inDir.set(v, r);
      }
    }
    const ring = new Map<number, [number, number, number]>();
    const deep = o.hemIn ?? 0.012;
    const mk = (v: number) => {
      let r = ring.get(v);
      if (!r) {
        const p = at(v);
        const d = inDir.get(v)!;
        const dl = Math.hypot(d[0], d[1], d[2]) || 1;
        const nn = [g.nrm[v * 3], g.nrm[v * 3 + 1], g.nrm[v * 3 + 2]];
        const uv = o.uv?.(p);
        const p1: Vec3 = [p[0] - nn[0] * hem, p[1] - nn[1] * hem, p[2] - nn[2] * hem];
        const p2: Vec3 = [p1[0] + (d[0] / dl) * deep, p1[1] + (d[1] / dl) * deep, p1[2] + (d[2] / dl) * deep];
        r = [put(p, v, uv), put(p1, v, uv), put(p2, v, uv)];
        ring.set(v, r);
      }
      return r;
    };
    for (const [a, b] of edges.values()) {
      const A = mk(a), C = mk(b);
      m.tri(C[0], A[0], A[1]);
      m.tri(C[0], A[1], C[1]);
      m.tri(C[1], A[1], A[2]);
      m.tri(C[1], A[2], C[2]);
    }
  }
}

/** 값이 0인 선에서 면을 자른다 (이웃한 면은 자른 점을 같이 쓴다) */
function clip(g: Tmp, f: Field): Tmp {
  const cnt = g.pos.length / 3;
  const val = new Float64Array(cnt);
  const p: Vec3 = [0, 0, 0], bp: Vec3 = [0, 0, 0];
  let out0 = 0;
  for (let i = 0; i < cnt; i++) {
    for (let k = 0; k < 3; k++) { p[k] = g.pos[i * 3 + k]; bp[k] = g.body[i * 3 + k]; }
    let v = f(p, bp);
    if (Math.abs(v) < 1e-7) v = 1e-7;
    if (v < 0) out0++;
    val[i] = v;
  }
  if (!out0) return g; // 자를 것이 없다
  const out: Tmp = { pos: [], body: [], nrm: [], joints: [], weights: [], idx: [] };
  const map = new Int32Array(cnt).fill(-1);
  const keep = (v: number) => {
    if (map[v] >= 0) return map[v];
    map[v] = out.pos.length / 3;
    for (let k = 0; k < 3; k++) {
      out.pos.push(g.pos[v * 3 + k]);
      out.body.push(g.body[v * 3 + k]);
      out.nrm.push(g.nrm[v * 3 + k]);
    }
    for (let k = 0; k < 4; k++) {
      out.joints.push(g.joints[v * 4 + k]);
      out.weights.push(g.weights[v * 4 + k]);
    }
    return map[v];
  };
  const cutMap = new Map<number, number>();
  const cut = (a: number, b: number) => {
    const key = Math.min(a, b) * cnt + Math.max(a, b);
    const hit = cutMap.get(key);
    if (hit !== undefined) return hit;
    const t = val[a] / (val[a] - val[b]);
    const id = out.pos.length / 3;
    for (let k = 0; k < 3; k++) {
      out.pos.push(g.pos[a * 3 + k] * (1 - t) + g.pos[b * 3 + k] * t);
      out.body.push(g.body[a * 3 + k] * (1 - t) + g.body[b * 3 + k] * t);
      out.nrm.push(g.nrm[a * 3 + k] * (1 - t) + g.nrm[b * 3 + k] * t);
    }
    const w = new Map<number, number>();
    for (const [v, s] of [[a, 1 - t], [b, t]] as const) for (let k = 0; k < 4; k++) {
      const x = g.weights[v * 4 + k] * s;
      if (x > 0) w.set(g.joints[v * 4 + k], (w.get(g.joints[v * 4 + k]) ?? 0) + x);
    }
    const top = [...w.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const sum = top.reduce((s, x) => s + x[1], 0) || 1;
    for (let k = 0; k < 4; k++) {
      out.joints.push(top[k]?.[0] ?? 0);
      out.weights.push((top[k]?.[1] ?? 0) / sum);
    }
    cutMap.set(key, id);
    return id;
  };
  for (let t = 0; t < g.idx.length; t += 3) {
    const v = [g.idx[t], g.idx[t + 1], g.idx[t + 2]];
    const poly: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3];
      if (val[a] > 0) poly.push(keep(a));
      if (val[a] > 0 !== val[b] > 0) poly.push(cut(a, b));
    }
    for (let k = 1; k + 1 < poly.length; k++) out.idx.push(poly[0], poly[k], poly[k + 1]);
  }
  return out;
}
