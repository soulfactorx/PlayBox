// 머리카락: 두피를 덮는 모자(캡) + 머리 다발(가닥) 여러 개.
// 다발은 뿌리에서 출발해 중력과 흐름 방향을 따라 한 걸음씩 내려가며, 머리와 몸통 밖으로 밀려나게 만든다.
// 앞머리·뒷머리·옆머리·묶은 머리·바보털을 따로 골라 섞을 수 있다.
import { boneIndex as bi, type Skeleton, type Vec3 } from './skeleton';
import { add, blend, clamp, cross, dot, frames, latLong, len, lerp, MeshData, mul, norm, smooth, sub, sweep, type Ring, type Weights } from './geom';
import { profile, torsoDims } from './body';
import type { HairSpec } from './spec';
import { darken, lighten, mix, type MaterialDef } from './materials';
import { pathLength, type Rig, type SpringChain } from './rig';

interface Clump {
  /** 뿌리 위치 (경도 az: 0 = 앞, +π/2 = 캐릭터 왼쪽 / 고도 el: 0 = 머리 가운데 높이, π/2 = 정수리) */
  az: number;
  el: number;
  /** 처음 나아갈 방향 */
  flow: Vec3;
  /** 끝 높이(y)에 닿으면 멈춤 */
  endY?: number;
  /** 최대 길이 (m) */
  length: number;
  width: number;
  thick: number;
  /** 끝 모양: 1 = 뾰족, 0 = 뭉툭 */
  sharp?: number;
  /** 흐름을 유지하려는 정도 (0..1). 작을수록 금방 아래로 처진다 */
  stiff?: number;
  /** 끝을 안쪽(얼굴·몸 쪽)으로 말기 */
  curlIn?: number;
  /** 물결: 진폭(m)과 횟수 */
  wave?: [number, number];
  /** 나선 (컬): 반지름(m)과 바퀴 수 */
  spiral?: [number, number];
  /** 몸 쪽으로 붙는 정도 */
  cling?: number;
  /** 뿌리를 직접 정할 때 (묶은 머리) */
  rootPos?: Vec3;
  material?: string;
}

class HairBuilder {
  m: MeshData;
  extra = new Map<string, MeshData>();
  readonly hc: Vec3;
  readonly R: Vec3;
  readonly push: Vec3;
  private torso: ReturnType<typeof torsoDims>;
  constructor(
    readonly sk: Skeleton,
    readonly vol: number,
  ) {
    this.m = new MeshData('hair', 'hair');
    const d = sk.d;
    this.hc = d.headC;
    const k = 1.05 + 0.05 * vol;
    this.R = [d.headR[0] * k, d.headR[1] * k, d.headR[2] * k * 1.03];
    this.push = [d.headR[0] * (k + 0.015), d.headR[1] * (k + 0.015), d.headR[2] * (k + 0.015) * 1.03];
    this.torso = torsoDims(sk);
  }

  scalp(az: number, el: number, k = 1): Vec3 {
    return [
      this.hc[0] + this.R[0] * k * Math.cos(el) * Math.sin(az),
      this.hc[1] + this.R[1] * k * Math.sin(el),
      this.hc[2] + this.R[2] * k * Math.cos(el) * Math.cos(az),
    ];
  }

  normalAt(p: Vec3): Vec3 {
    const q = sub(p, this.hc);
    return norm([q[0] / (this.R[0] * this.R[0]), q[1] / (this.R[1] * this.R[1]), q[2] / (this.R[2] * this.R[2])]);
  }

  /** 머리·몸통 안으로 들어간 점을 밖으로 민다 */
  collide(p: Vec3): Vec3 {
    const d = this.sk.d;
    let q = sub(p, this.hc);
    const e: Vec3 = [q[0] / this.push[0], q[1] / this.push[1], q[2] / this.push[2]];
    const l = len(e);
    if (l < 1) {
      const s = 1 / Math.max(l, 1e-4);
      q = [q[0] * s, q[1] * s, q[2] * s];
      p = add(this.hc, q);
    }
    // 목: 세로 원기둥
    if (p[1] < d.chinY + d.headH * 0.1 && p[1] > d.neckY - 0.05) {
      const r = d.neckR * 1.5;
      const h = Math.hypot(p[0], p[2] + 0.01);
      if (h < r) {
        const s = r / Math.max(h, 1e-4);
        p = [p[0] * s, p[1], (p[2] + 0.01) * s - 0.01];
      }
    }
    // 몸통: 높이마다 타원 단면 (옷 두께만큼 여유)
    if (p[1] < d.neckY + 0.01 && p[1] > d.hipY - 0.25) {
      const hx = profile(this.torso.xs, p[1]) + 0.018;
      const hz = profile(this.torso.zs, p[1]) + 0.02 + d.bust * d.ws * 0.05 * (p[2] > 0 ? 1 : 0);
      const cz = profile(this.torso.cz, p[1]);
      const nx = p[0] / hx, nz = (p[2] - cz) / hz;
      const l2 = Math.hypot(nx, nz);
      if (l2 < 1) {
        // 앞뒤 방향으로 주로 밀어낸다 (머리카락이 어깨 위로 튀지 않게)
        let dx = nx * 0.35, dz = nz;
        if (Math.abs(dz) < 0.05) dz = p[2] >= cz ? 0.05 : -0.05;
        const dl = Math.hypot(dx, dz);
        dx /= dl; dz /= dl;
        // nx + t*dx, nz + t*dz 가 단위원에 닿는 t
        const b = nx * dx + nz * dz;
        const c = nx * nx + nz * nz - 1;
        const t = -b + Math.sqrt(Math.max(0, b * b - c));
        p = [(nx + dx * t) * hx, p[1], (nz + dz * t) * hz + cz];
      }
    }
    return p;
  }

  weights(y: number): Weights {
    const d = this.sk.d;
    return blend(bi('upperChest'), bi('head'), smooth(d.shoulderY - 0.02, d.chinY + d.headH * 0.05, y));
  }

  /** 흔들림 묶음별로 모아 둔 다발 (나중에 뼈 사슬을 만들고 그린다) */
  pending = new Map<string, { out: Vec3[]; n0: Vec3; c: Clump }[]>();

  /** 다발 하나. group을 주면 같은 묶음끼리 흔들리는 뼈 사슬을 같이 쓴다 */
  clump(c: Clump, group?: string): void {
    const sim = this.simulate(c);
    if (group) {
      const g = this.pending.get(group) ?? [];
      g.push(sim);
      this.pending.set(group, g);
    } else this.emit(sim, (_t, q) => this.weights(q[1]));
  }

  private simulate(c: Clump): { out: Vec3[]; n0: Vec3; c: Clump } {
    const root = c.rootPos ?? this.scalp(c.az, c.el, 0.97);
    const n0 = this.normalAt(root);
    const steps = 22;
    const stepLen = c.length / steps;
    const stiff = c.stiff ?? 0.55;
    let dir = norm(c.flow);
    const pts: Vec3[] = [root];
    let p = root;
    for (let i = 0; i < steps; i++) {
      const toward = norm([-p[0], 0, -(p[2] - this.hc[2])]);
      const g = norm(add(mul(dir, stiff), add([0, -(1 - stiff), 0], mul(toward, c.cling ?? 0.08))));
      dir = norm(lerp3v(dir, g, 0.45));
      let np = add(p, mul(dir, stepLen));
      np = this.collide(np);
      dir = norm(sub(np, p));
      p = np;
      pts.push(p);
      if (c.endY !== undefined && p[1] <= c.endY) break;
    }
    const path = resample(pts, 14);
    const total = path.reduce((s, q, i) => (i ? s + len(sub(q, path[i - 1])) : 0), 0);
    const fr = frames(path, n0);
    const out: Vec3[] = path.map((q, i) => {
      const t = i / (path.length - 1);
      let r = q;
      if (c.wave) r = add(r, mul(fr[i].a, c.wave[0] * Math.sin(t * Math.PI * 2 * c.wave[1]) * smooth(0, 0.3, t)));
      if (c.spiral) {
        const a = t * Math.PI * 2 * c.spiral[1];
        const k = c.spiral[0] * smooth(0.15, 0.5, t);
        r = add(r, add(mul(fr[i].a, Math.cos(a) * k), mul(fr[i].b, Math.sin(a) * k)));
      }
      if (c.curlIn) {
        const inward = norm([-(r[0]), 0, -(r[2] - this.hc[2])]);
        r = add(r, mul(inward, c.curlIn * total * 0.2 * smooth(0.6, 1, t) ** 2));
      }
      return r;
    });
    return { out, n0, c };
  }

  private emit(sim: { out: Vec3[]; n0: Vec3; c: Clump }, wf: (t: number, q: Vec3) => Weights): void {
    const { out, n0, c } = sim;
    const f2 = frames(out, n0);
    const sharp = c.sharp ?? 1;
    const rings: Ring[] = out.map((q, i) => {
      const t = i / (out.length - 1);
      const bodyW = smooth(0, 0.12, t) * 0.25 + 0.75;
      const tip = lerp(1 - Math.pow(smooth(0.45, 1, t), 1.3) * 0.96, 1 - smooth(0.85, 1, t) * 0.3, 1 - sharp);
      return { c: q, a: f2[i].a, b: f2[i].b, r1: c.width * bodyW * tip, r2: c.thick * (0.6 + 0.4 * tip), w: wf(t, q) };
    });
    const target = c.material ? this.mesh(c.material) : this.m;
    sweep(target, rings, { segs: 6, capStart: true, capEnd: true, capBulge: 0.2 });
  }

  /** 묶음마다 평균 길을 따라 흔들리는 뼈 사슬을 만들고 다발을 그린다 */
  flush(rig: Rig | null, params: (group: string) => Omit<SpringChain, 'name' | 'joints'>): void {
    for (const [group, sims] of this.pending) {
      const avg: Vec3[] = sims[0].out.map((_, i) => {
        const s = sims.reduce((acc, x) => add(acc, x.out[i]), [0, 0, 0] as Vec3);
        return mul(s, 1 / sims.length);
      });
      if (rig && pathLength(avg) > 0.1) {
        const wf = rig.chain(`hair_${group}`, 'head', avg, params(group));
        for (const sim of sims) this.emit(sim, (t) => wf(t));
      } else for (const sim of sims) this.emit(sim, (_t, q) => this.weights(q[1]));
    }
    this.pending.clear();
  }

  /** 머리 위 반짝이는 띠 (천사링) */
  shine(mat: string, el: number, width: number): void {
    const m = this.mesh(mat);
    const t0 = m.triCount;
    const n = 48;
    const L: number[] = [], R: number[] = [];
    for (let i = 0; i <= n; i++) {
      const az = lerp(-2.7, 2.7, i / n) + Math.PI;
      const zig = i % 2 ? 1 : 0.35;
      const w = width * zig * Math.sin((Math.PI * i) / n) ** 0.5;
      const p1 = this.scalp(az, el + w, 1.012);
      const p2 = this.scalp(az, el - w * 0.6, 1.012);
      L.push(m.vert(p1, this.weights(p1[1])));
      R.push(m.vert(p2, this.weights(p2[1])));
    }
    for (let i = 0; i < n; i++) {
      m.tri(L[i], R[i], R[i + 1]);
      m.tri(L[i], R[i + 1], L[i + 1]);
    }
    m.orientOutward(t0, m.triCount, this.hc);
  }

  mesh(mat: string): MeshData {
    if (mat === 'hair') return this.m;
    let m = this.extra.get(mat);
    if (!m) {
      m = new MeshData(`hair_${mat}`, mat);
      this.extra.set(mat, m);
    }
    return m;
  }

  /** 두피를 덮는 캡. elMin(az): 그 방향에서 어디까지 내려오는지 */
  cap(elMin: (az: number) => number): void {
    const nu = 40, nv = 12;
    const t0 = this.m.triCount;
    const start = this.m.count;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const az = -Math.PI + (i / nu) * Math.PI * 2;
      const e0 = elMin(az);
      const el = lerp(e0, Math.PI / 2 * 0.985, j / (nv - 1) * (j / (nv - 1) * 0.3 + 0.7));
      const p = this.scalp(az, el, 1);
      this.m.vert(p, this.weights(p[1]));
    }
    const top = this.m.vert(this.scalp(0, Math.PI / 2, 1), this.weights(this.hc[1] + this.R[1]));
    const id = (i: number, j: number) => start + j * nu + (i % nu);
    for (let j = 0; j + 1 < nv; j++) for (let i = 0; i < nu; i++) {
      this.m.tri(id(i, j), id(i + 1, j), id(i + 1, j + 1));
      this.m.tri(id(i, j), id(i + 1, j + 1), id(i, j + 1));
    }
    for (let i = 0; i < nu; i++) this.m.tri(top, id(i, nv - 1), id(i + 1, nv - 1));
    this.m.orientOutward(t0, this.m.triCount, this.hc);
  }

  /** 둥근 덩어리 (똥머리, 땋은 머리 마디) */
  blob(c: Vec3, r: Vec3, axis: Vec3 = [0, 1, 0], mat = 'hair', w?: Weights): void {
    const m = this.mesh(mat);
    const up = norm(axis);
    const side = norm(Math.abs(up[1]) < 0.9 ? cross(up, [0, 1, 0]) : cross(up, [1, 0, 0]));
    const fwd = cross(side, up);
    latLong(
      m,
      (u, v) => {
        const ph = u * Math.PI * 2, th = -Math.PI / 2 + Math.PI * v;
        return add(c, add(mul(side, r[0] * Math.cos(th) * Math.sin(ph)), add(mul(up, r[1] * Math.sin(th)), mul(fwd, r[2] * Math.cos(th) * Math.cos(ph)))));
      },
      12, 8, () => w ?? this.weights(c[1]),
    );
  }

  /** 머리끈 고리 */
  tie(c: Vec3, axis: Vec3, r: number, thick: number, mat: string): void {
    const m = this.mesh(mat);
    const a0 = norm(axis);
    const u = norm(Math.abs(a0[1]) < 0.9 ? cross(a0, [0, 1, 0]) : cross(a0, [1, 0, 0]));
    const v = cross(a0, u);
    const path: Vec3[] = [];
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      path.push(add(c, add(mul(u, Math.cos(a) * r), mul(v, Math.sin(a) * r))));
    }
    const fr = frames(path, a0);
    sweep(m, path.map((q, i) => ({ c: q, a: fr[i].a, b: fr[i].b, r1: thick, r2: thick * 1.4, w: this.weights(q[1]) })), { segs: 6 });
  }
}

const lerp3v = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function resample(pts: Vec3[], n: number): Vec3[] {
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + len(sub(pts[i], pts[i - 1])));
  const total = L[L.length - 1] || 1e-6;
  const out: Vec3[] = [];
  let k = 0;
  for (let i = 0; i <= n; i++) {
    const s = (i / n) * total;
    while (k + 1 < L.length - 1 && L[k + 1] < s) k++;
    const t = (s - L[k]) / (L[k + 1] - L[k] || 1);
    out.push(lerp3v(pts[k], pts[Math.min(k + 1, pts.length - 1)], clamp(t, 0, 1)));
  }
  return out;
}

export interface HairResult {
  meshes: MeshData[];
  materials: Record<string, MaterialDef>;
}

export function buildHair(sk: Skeleton, h: HairSpec, rig: Rig | null = null): HairResult {
  const d = sk.d;
  const vol = clamp(h.volume, 0, 1);
  const hb = new HairBuilder(sk, vol);
  const H = d.headH;
  const [rx, ry] = d.headR;
  const hc = d.headC;
  const W = (k: number) => rx * k * (0.85 + 0.35 * vol); // 다발 너비
  const T = (k: number) => rx * k * (0.8 + 0.4 * vol); // 다발 두께
  const browY = hc[1] - ry * 0.17 + rx * 0.235 * 2.1;
  const longEnd = lerp(d.shoulderY + 0.02, d.hipY - 0.04, clamp(h.length, 0, 1));
  const hasTailUp = h.tail === 'ponytail' || h.tail === 'high' || h.tail === 'bun' || h.tail === 'double-bun' || h.tail === 'braid';

  // ---------- 캡 ----------
  const capBack = h.back === 'short' || h.back === 'spiky' ? -0.62 : -0.78;
  hb.cap((az) => {
    const back = (1 - Math.cos(az)) / 2;
    const front = h.bangs === 'none' ? 0.5 : 0.62;
    return lerp(front, capBack, Math.pow(back, 0.75));
  });

  // ---------- 앞머리 ----------
  const bl = clamp(h.bangsLength, 0, 1);
  const bangEnd = browY - ry * lerp(-0.05, 0.32, bl);
  const fwd = (az: number, down = 0.6): Vec3 => norm([Math.sin(az) * 0.6, -down, Math.cos(az) * 0.8 + 0.2]);
  const bangs = (az: number, endY: number, opts: Partial<Clump> = {}) =>
    hb.clump({ az, el: 1.0, flow: fwd(az), endY, length: H * 0.9, width: W(0.2), thick: T(0.07), sharp: 1, stiff: 0.3, ...opts });
  switch (h.bangs) {
    case 'straight': {
      const n = 9;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1) - 0.5;
        const az = t * 1.6;
        bangs(az, bangEnd - Math.abs(t) * ry * 0.18 + (i % 2) * ry * 0.04, { sharp: 0.6 });
      }
      break;
    }
    case 'parted': {
      for (const side of [1, -1]) for (let i = 0; i < 5; i++) {
        const az = side * (0.12 + i * 0.2);
        bangs(az, bangEnd + ry * 0.12 - i * ry * 0.07, { flow: norm([side * 0.9, -0.5, 0.6]), el: 1.15, width: W(0.24) });
      }
      break;
    }
    case 'side': {
      for (let i = 0; i < 8; i++) {
        const az = -0.9 + i * 0.24;
        bangs(az, bangEnd + ry * 0.1 - i * ry * 0.04, { flow: norm([0.9, -0.45, 0.5]), el: 1.15, width: W(0.24), stiff: 0.45 });
      }
      break;
    }
    case 'spiky': {
      for (let i = 0; i < 7; i++) {
        const t = i / 6 - 0.5;
        bangs(t * 1.6, bangEnd + ((i * 7) % 3) * ry * 0.06, { width: W(0.3), thick: T(0.09), stiff: 0.45, flow: fwd(t * 1.6, 0.35) });
      }
      break;
    }
    case 'long': {
      for (let i = 0; i < 9; i++) {
        const t = i / 8 - 0.5;
        const az = t * 1.7;
        const end = bangEnd - ry * (0.15 + Math.abs(t) * 0.9);
        bangs(az, end, { length: H * 1.4, flow: norm([Math.sin(az) * 0.9, -0.6, 0.5]) });
      }
      break;
    }
    default:
      break;
  }

  // ---------- 옆머리 (귀 앞) ----------
  if (h.side !== 'none' || h.back === 'hime') {
    for (const side of [1, -1]) {
      const az = side * 1.2;
      const end =
        h.back === 'hime' ? d.chinY + ry * 0.02 : h.side === 'short' ? hc[1] - ry * 0.75 : lerp(d.chinY - 0.04, d.chestY, clamp(h.length, 0, 1));
      for (let k = 0; k < 2; k++) {
        hb.clump({
          az: az - side * k * 0.18,
          el: 0.55 - k * 0.1,
          flow: norm([side * 0.3, -1, 0.35]),
          endY: end - k * ry * 0.08,
          length: H * 3,
          width: W(0.27),
          thick: T(0.07),
          sharp: h.back === 'hime' ? 0 : 1,
          stiff: 0.2,
          spiral: h.side === 'curl' ? [rx * 0.12, 2.2] : undefined,
          cling: 0.02,
        }, h.side === 'short' && h.back !== 'hime' ? undefined : `side${side > 0 ? 'L' : 'R'}`);
      }
    }
  }

  // ---------- 뒷머리 ----------
  const backClumps = (opts: (az: number, i: number) => Partial<Clump>, n: number, span = 2.1, inner = false) => {
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const az = Math.PI + (t - 0.5) * span * 2; // 뒤쪽을 중심으로 양옆까지
      const back = Math.cos(az - Math.PI);
      const bin = Math.min(4, Math.floor(t * 5));
      if (inner && i % 2 === 0) {
        // 안쪽 층: 조금 짧고 어두운 머리카락으로 깊이를 준다
        const o = opts(az, i);
        hb.clump({
          az: az + 0.08,
          el: 0.2 + 0.25 * back,
          flow: norm([Math.sin(az) * 0.4, -1, Math.cos(az) * 0.4]),
          length: H * 4,
          width: W(0.42),
          thick: T(0.07),
          stiff: 0.15,
          ...o,
          endY: o.endY !== undefined ? o.endY + H * 0.12 : undefined,
          rootPos: hb.scalp(az + 0.08, 0.15 + 0.25 * back, 0.94),
          material: 'hairIn',
          sharp: 0.9,
        }, `back${bin}`);
      }
      hb.clump({
        az,
        el: 0.35 + 0.25 * back,
        flow: norm([Math.sin(az) * 0.4, -1, Math.cos(az) * 0.4]),
        length: H * 4,
        width: W(0.38),
        thick: T(0.08),
        stiff: 0.15,
        ...opts(az, i),
      }, `back${bin}`);
    }
  };
  switch (h.back) {
    case 'short':
      backClumps((_az, i) => ({ endY: d.chinY + H * lerp(0.15, -0.05, h.length) - (i % 2) * 0.01, width: W(0.3), sharp: 1, stiff: 0.35 }), 11, 1.9);
      break;
    case 'spiky':
      backClumps((az, i) => ({ endY: d.chinY + H * lerp(0.05, -0.15, h.length) - (i % 3) * 0.015, width: W(0.38), thick: T(0.1), stiff: 0.42, flow: norm([Math.sin(az) * 0.5, -0.8, Math.cos(az) * 0.6]) }), 10, 1.9);
      break;
    case 'bob':
      backClumps((_az, i) => ({ endY: lerp(d.chinY - 0.01, d.shoulderY + 0.01, h.length) - (i % 2) * 0.008, curlIn: 0.5, sharp: 0.5 }), 13, 1.85, true);
      break;
    case 'wavy':
      backClumps((_az, i) => ({ endY: longEnd - (i % 3) * 0.02, wave: [rx * 0.1, 2 + (i % 2) * 0.5], sharp: 0.9 }), hasTailUp ? 0 : 17, 1.85, true);
      break;
    case 'hime':
    case 'straight':
    default:
      backClumps((_az, i) => ({ endY: longEnd - (i % 3) * 0.015, sharp: h.back === 'hime' ? 0 : 0.85 }), hasTailUp ? 0 : 17, 1.85, true);
      break;
  }
  // 묶은 머리가 있으면 긴 뒷머리 대신 뒷목까지 짧게 덮는다
  if (hasTailUp && (h.back === 'straight' || h.back === 'wavy' || h.back === 'hime')) {
    backClumps(() => ({ endY: d.chinY + H * 0.02, width: W(0.3), stiff: 0.3, sharp: 0.7 }), 11, 1.9);
  }

  // ---------- 묶은 머리 ----------
  const tl = clamp(h.tailLength, 0, 1);
  const tailLen = lerp(H * 1.2, H * 4.2, tl);
  const tie = 'tie';
  let tailNo = 0;
  const tail = (anchor: Vec3, outDir: Vec3, n = 7, spread = 0.5, width = 0.32) => {
    const nOut = norm(outDir);
    const group = `tail${tailNo++}`;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const side = norm(cross(nOut, [0, 1, 0]));
      const upv = norm(cross(side, nOut));
      const off = add(mul(side, Math.cos(a) * rx * 0.08), mul(upv, Math.sin(a) * rx * 0.06));
      hb.clump({
        az: 0, el: 0,
        rootPos: add(anchor, off),
        flow: norm(add(nOut, mul(off, spread * 8))),
        length: tailLen * (0.92 + 0.08 * ((k * 5) % 3)),
        width: W(width),
        thick: T(0.1),
        stiff: 0.55,
        sharp: 0.9,
        cling: 0.03,
      }, group);
    }
    hb.tie(anchor, nOut, rx * 0.11, rx * 0.035, tie);
  };
  switch (h.tail) {
    case 'ponytail':
      tail(hb.scalp(Math.PI, 0.25, 1.02), [0, 0.3, -1]);
      break;
    case 'high':
      tail(hb.scalp(Math.PI, 0.75, 1.02), [0, 0.6, -1]);
      break;
    case 'twin':
      for (const s of [1, -1]) tail(hb.scalp(s * 2.0, 0.6, 1.02), [s * 0.8, -0.2, -0.45], 6);
      break;
    case 'low-twin':
      for (const s of [1, -1]) tail(hb.scalp(s * 2.3, -0.35, 1.0), [s * 0.5, -0.4, -0.3], 6);
      break;
    case 'side':
      tail(hb.scalp(1.75, 0.1, 1.02), [1, 0.1, -0.2], 7);
      break;
    case 'bun': {
      const c = hb.scalp(Math.PI, 0.7, 1.05);
      hb.blob(add(c, [0, 0, -rx * 0.12]), [rx * 0.36, rx * 0.32, rx * 0.3], [0, 0.4, -1]);
      hb.tie(add(c, [0, 0, -rx * 0.02]), [0, 0.4, -1], rx * 0.2, rx * 0.035, tie);
      break;
    }
    case 'double-bun':
      for (const s of [1, -1]) {
        const c = hb.scalp(s * 0.9, 1.05, 1.03);
        hb.blob(add(c, mul(norm([s, 0.8, -0.2]), rx * 0.18)), [rx * 0.27, rx * 0.25, rx * 0.25], [s, 0.8, -0.2]);
      }
      break;
    case 'braid': {
      const start = hb.scalp(Math.PI, -0.2, 1.0);
      const steps = Math.round(lerp(5, 14, tl));
      let p = start;
      const lobes: { p: Vec3; r: number; s: number }[] = [];
      for (let i = 0; i < steps; i++) {
        const s = i % 2 ? 1 : -1;
        const r = rx * 0.15 * (1 - i / (steps * 1.6));
        p = hb.collide(add(p, [s * r * 0.25, -r * 1.25, -0.004]));
        lobes.push({ p, r, s });
      }
      const end = add(p, [0, -rx * 0.7, 0]);
      const bpath = [start, ...lobes.map((l) => l.p), end];
      const wf = rig && pathLength(bpath) > 0.1 ? rig.chain('hair_braid', 'head', bpath, { stiffness: 1.8, gravity: 0.3, drag: 0.6, hitRadius: 0.03, colliderGroups: ['head', 'body'] }) : null;
      const total = pathLength(bpath);
      let acc = 0;
      lobes.forEach((l, i) => {
        acc += Math.hypot(...sub(l.p, i ? lobes[i - 1].p : start));
        hb.blob(l.p, [l.r * 1.05, l.r * 0.9, l.r * 0.75], [l.s * 0.4, 1, 0], 'hair', wf ? wf(acc / total) : undefined);
      });
      const tp = add(p, [0, -rx * 0.12, 0]);
      if (!wf) {
        hb.tie(tp, [0, 1, 0], rx * 0.08, rx * 0.03, tie);
        hb.clump({ az: 0, el: 0, rootPos: tp, flow: [0, -1, 0], length: rx * 0.6, width: W(0.25), thick: T(0.1), stiff: 0.2 });
      } else {
        const wEnd = wf((total - rx * 0.6) / total);
        hb.blob(tp, [rx * 0.09, rx * 0.04, rx * 0.09], [0, 1, 0], tie, wEnd);
        hb.blob(add(tp, [0, -rx * 0.28, 0]), [rx * 0.1, rx * 0.26, rx * 0.07], [0, 1, 0], 'hair', wf(0.97));
      }
      break;
    }
    default:
      break;
  }

  // ---------- 바보털 ----------
  const ahoge = (az: number) =>
    hb.clump({ az, el: 1.25, flow: norm([Math.sin(az) * 0.3, 1, 0.7]), length: H * 0.42, width: W(0.1), thick: T(0.05), stiff: 0.92, spiral: [rx * 0.05, 0.6], sharp: 1, cling: 0 });
  if (h.ahoge === 'one') ahoge(0.15);
  if (h.ahoge === 'two') {
    ahoge(0.25);
    ahoge(-0.2);
  }

  // 천사링: 정수리 근처 밝은 띠
  hb.shine('hairHi', 0.78, 0.07);

  hb.flush(rig, (g) =>
    g.startsWith('tail')
      ? { stiffness: 1.2, gravity: 0.3, drag: 0.45, hitRadius: 0.035, colliderGroups: ['head', 'body'] }
      : g.startsWith('side')
        ? { stiffness: 1.8, gravity: 0.2, drag: 0.5, hitRadius: 0.02, colliderGroups: ['head', 'body'] }
        : { stiffness: 1.6, gravity: 0.25, drag: 0.5, hitRadius: 0.03, colliderGroups: ['head', 'body'] },
  );

  const meshes = [hb.m, ...hb.extra.values()].filter((m) => m.triCount);
  for (const m of meshes) m.computeNormals();
  // 애니풍 머리 그늘: 어둡고 조금 푸른/보라 쪽으로
  const shade = mix(darken(h.color, 0.32), '#4a3a8a', 0.18);
  return {
    meshes,
    materials: {
      hair: { color: h.color, shade, outline: 0.0018, outlineColor: darken(h.color, 0.6) },
      hairIn: { color: darken(h.color, 0.22), shade: darken(shade, 0.2), outline: 0.0012, outlineColor: darken(h.color, 0.65) },
      hairHi: { color: lighten(h.color, 0.38), flat: true, outline: 0 },
      tie: { color: h.tieColor, outline: 0.0012 },
    },
  };
}

export { dot };
