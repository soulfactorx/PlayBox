// 머리카락: 두피를 덮는 모자(캡) + 머리 다발(가닥) 여러 개.
// 다발은 뿌리에서 출발해 중력과 흐름 방향을 따라 한 걸음씩 내려가며, 머리와 몸통 밖으로 밀려나게 만든다.
// 앞머리·뒷머리·옆머리·묶은 머리·바보털을 따로 골라 섞을 수 있다.
import { boneIndex as bi, type Skeleton, type Vec3 } from './skeleton';
import { add, blend, clamp, cross, dot, frames, latLong, len, lerp, MeshData, mul, norm, smooth, sub, sweep, type Weights } from './geom';
import { profile, torsoDims } from './body';
import type { HairSpec } from './spec';
import { darken, hexToRgb, mix, rgbToHex, type MaterialDef } from './materials';
import { cached, mix3, noiseWrap, paint, rgb, step, type RGB } from './texture';
import { at, pathLength, type Rig, type SpringChain } from './rig';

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
  /** 길을 직접 정할 때 (묶은 쪽으로 빗어 넘긴 머리) */
  path?: Vec3[];
  /** 공중에 떠 있는 다발 (묶은 머리): 납작한 면이 몸을 따라가지 않는다 */
  free?: boolean;
  /** 머리통에서 띄우는 높이 (머리 크기 배율) */
  lift?: number;
  /** 그림에서 쓸 가로 자리 */
  seed?: number;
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
  collide(p: Vec3, lift = 0): Vec3 {
    const d = this.sk.d;
    const L = 1 + lift;
    let q = sub(p, this.hc);
    const e: Vec3 = [q[0] / (this.push[0] * L), q[1] / (this.push[1] * L), q[2] / (this.push[2] * L)];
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
  pending = new Map<string, Sim[]>();
  private no = 0;

  /** 다발 하나. group을 주면 같은 묶음끼리 흔들리는 뼈 사슬을 같이 쓴다 */
  clump(c: Clump, group?: string): void {
    const sim = this.simulate({ seed: this.no++, ...c });
    if (group) {
      const g = this.pending.get(group) ?? [];
      g.push(sim);
      this.pending.set(group, g);
    } else this.emit(sim, (_t, q) => this.weights(q[1]));
  }

  /** 그 자리에서 바깥(머리·몸통 반대쪽)을 보는 방향 */
  private outward(p: Vec3): Vec3 {
    const d = this.sk.d;
    const k = smooth(d.chinY - d.headH * 0.1, this.hc[1] - this.R[1] * 0.3, p[1]);
    const h = this.normalAt(p);
    const b = norm([p[0] * 0.55, 0, p[2] - this.hc[2] * 0.6]);
    return norm(lerp3v(b, h, k));
  }

  private simulate(c: Clump): Sim {
    const root = c.path?.[0] ?? c.rootPos ?? this.scalp(c.az, c.el, 0.985);
    const n0 = this.normalAt(root);
    let pts: Vec3[] = [root];
    if (c.path) pts = c.path;
    else {
      const steps = 36;
      const stepLen = c.length / steps;
      const stiff = c.stiff ?? 0.55;
      let dir = norm(c.flow);
      let p = root;
      for (let i = 0; i < steps * 2; i++) {
        const toward = norm([-p[0], 0, -(p[2] - this.hc[2])]);
        const g = norm(add(mul(dir, stiff), add([0, -(1 - stiff), 0], mul(toward, c.cling ?? 0.08))));
        dir = norm(lerp3v(dir, g, 0.45));
        // 길면 큰 걸음, 머리 위에서는 잔걸음
        const np = this.collide(add(p, mul(dir, Math.min(stepLen, this.sk.d.headH * 0.06))), c.lift ?? 0);
        dir = norm(sub(np, p));
        p = np;
        pts.push(p);
        if (c.endY !== undefined && p[1] <= c.endY) break;
        if (i * Math.min(stepLen, this.sk.d.headH * 0.06) > c.length) break;
      }
    }
    // 끝 높이에 딱 맞춘다
    if (c.endY !== undefined && pts.length > 2) {
      const e = pts[pts.length - 1], q = pts[pts.length - 2];
      if (e[1] < c.endY && q[1] > c.endY) pts[pts.length - 1] = lerp3v(q, e, (q[1] - c.endY) / (q[1] - e[1]));
    }
    const long = c.length > this.sk.d.headH * 1.6 && (c.endY === undefined || c.endY < this.sk.d.chinY);
    const path = smoothPath(resample(pts, c.spiral ? 52 : long ? 20 : 13));
    const total = pathLength(path);
    const fr = frames(path, n0);
    const rad: Vec3[] = [];
    const out: Vec3[] = path.map((q, i) => {
      const t = i / (path.length - 1);
      let r = q;
      if (c.wave) r = add(r, mul(fr[i].a, c.wave[0] * Math.sin(t * Math.PI * 2 * c.wave[1] + (c.seed ?? 0)) * smooth(0.12, 0.45, t)));
      if (c.spiral) {
        // 돌돌 말린 컬: 길을 축으로 감고, 끝으로 갈수록 조인다
        const a = t * Math.PI * 2 * c.spiral[1] + (c.seed ?? 0);
        const k = smooth(0.22, 0.46, t);
        const o = add(mul(fr[i].a, Math.cos(a)), mul(fr[i].b, Math.sin(a)));
        rad.push(mul(o, k));
        r = add(r, mul(o, c.spiral[0] * k * lerp(1, 0.45, smooth(0.6, 1, t))));
      }
      if (c.curlIn) {
        const inward = norm([-(r[0]), 0, -(r[2] - this.hc[2])]);
        r = add(r, mul(inward, c.curlIn * Math.min(total, this.sk.d.headH * 1.4) * 0.2 * smooth(0.6, 1, t) ** 2));
      }
      return r;
    });
    return { out, n0, c, total, rad: rad.length ? rad : undefined };
  }

  /**
   * 다발을 그린다. 단면은 납작한 초승달 모양(바깥은 둥글고 가운데가 살짝 솟음)이고,
   * 뿌리는 좁게 모이고 가운데가 가장 넓으며 끝은 붓처럼 빠진다.
   */
  private emit(sim: Sim, wf: (t: number, q: Vec3) => Weights): void {
    const { out, n0, c, total } = sim;
    const m = c.material ? this.mesh(c.material) : this.m;
    const f0 = frames(out, n0);
    const sharp = c.sharp ?? 1;
    const seed = c.seed ?? 0;
    const H = this.sk.d.headH;
    const S = [-1, -0.7, -0.34, 0, 0.34, 0.7, 1];
    const IN = [0.5, 0, -0.5];
    const nr = out.length;
    const start = m.count;
    const t0 = m.triCount;
    const nseg = S.length + IN.length;
    const u0 = rnd(seed, 1);
    const du = c.width / (H * 0.42);
    const crown = this.scalp(Math.PI, 1.42, 1);
    const v0 = c.free || c.path ? 0.2 + rnd(seed, 2) * 0.03 : len(sub(out[0], crown)) / (H * HAIR_V);
    let acc = 0;
    for (let i = 0; i < nr; i++) {
      const t = i / (nr - 1);
      const q = out[i];
      if (i) acc += len(sub(q, out[i - 1]));
      const T = f0[i].t;
      // 납작한 면이 바깥을 보게 (떠 있는 다발은 길을 따라 이어 간 축)
      let b = f0[i].b;
      if (!c.free) {
        const o = this.outward(q);
        const p = sub(o, mul(T, dot(o, T)));
        if (len(p) > 0.15) b = norm(p);
      }
      const cur = sim.rad ? len(sim.rad[i]) : 0;
      if (sim.rad && cur > 0) {
        const o = lerp3v(b, norm(sim.rad[i]), cur);
        const p = sub(o, mul(T, dot(o, T)));
        if (len(p) > 0.1) b = norm(p);
      }
      const a = norm(cross(b, T));
      const grow = lerp(c.free ? 0.45 : 0.34, 1, smooth(0, c.free ? 0.22 : clamp((H * 0.42) / total, 0.16, 0.6), t));
      const tipS = 1 - Math.pow(clamp((t - 0.5) / 0.5, 0, 1), 1.9) * 0.985;
      const tipB = 1 - smooth(0.8, 1, t) * 0.22;
      const tip = lerp(tipB, tipS, sharp);
      const w = c.width * grow * lerp(tip, lerp(1.15, 0.45, smooth(0.6, 1, t)), cur);
      const th = c.thick * (0.35 + 0.65 * grow) * (0.25 + 0.75 * tip);
      const bend = c.free ? 0 : smooth(this.sk.d.chinY - H * 0.15, this.hc[1], q[1]) / (2 * this.R[0]);
      const wt = wf(t, q);
      const v = v0 + acc / (H * HAIR_V);
      const put = (s: number, z: number, uv: number) => {
        const p = add(q, add(mul(a, s * w), mul(b, z - bend * (s * w) ** 2)));
        m.vert(p, wt, [uv, v]);
      };
      for (const s of S) put(s, th * (Math.pow(1 - s * s, 0.75) * 0.8 + 0.2 * (1 - Math.abs(s))), u0 + (s * 0.5 + 0.5) * du);
      for (const s of IN) put(s, -th * 0.22 * (1 - s * s), u0 + (s * 0.5 + 0.5) * du);
    }
    for (let i = 0; i + 1 < nr; i++) for (let k = 0; k < nseg; k++) {
      const p = start + i * nseg + k, q = start + i * nseg + ((k + 1) % nseg);
      m.tri(p, q, q + nseg);
      m.tri(p, q + nseg, p + nseg);
    }
    // 끝 막기
    const e = start + (nr - 1) * nseg;
    for (let k = 1; k + 1 < nseg; k++) m.tri(e, e + k, e + k + 1);
    // 바깥을 보게: 단면 가운데(바깥쪽 꼭짓점)의 면이 b 방향을 보는지 확인
    const mid = start + Math.floor(nr / 2) * nseg;
    const P = (i: number): Vec3 => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
    const fn = cross(sub(P(mid + 3), P(mid + 2)), sub(P(mid + 3 + nseg), P(mid + 2)));
    const o = sub(P(mid + 3), P(mid + 8));
    if (dot(fn, o) < 0) for (let t = t0; t < m.triCount; t++) [m.idx[t * 3 + 1], m.idx[t * 3 + 2]] = [m.idx[t * 3 + 2], m.idx[t * 3 + 1]];
  }

  /** 묶음마다 평균 길을 따라 흔들리는 뼈 사슬을 만들고 다발을 그린다. 머리통에 붙은 부분은 머리뼈만 따라간다 */
  flush(rig: Rig | null, params: (group: string) => Omit<SpringChain, 'name' | 'joints'>): void {
    const d = this.sk.d;
    const leave = d.chinY + d.headH * 0.22;
    for (const [group, sims] of this.pending) {
      const free = sims[0].c.free;
      // 다발마다 머리통에서 떨어지는 지점
      const t0s = sims.map((x) => {
        if (free) return 0;
        const k = x.out.findIndex((p) => p[1] < leave);
        return k < 0 ? 1 : k / (x.out.length - 1);
      });
      const N = 14;
      const avg: Vec3[] = [];
      const ok = sims.map((_, i) => i).filter((i) => t0s[i] < 0.9);
      for (let i = 0; i <= N && ok.length; i++) {
        let s: Vec3 = [0, 0, 0];
        for (const k of ok) s = add(s, at(sims[k].out, lerp(t0s[k], 1, i / N)));
        avg.push(mul(s, 1 / ok.length));
      }
      if (rig && avg.length && pathLength(avg) > 0.1) {
        const wf = rig.chain(`hair_${group}`, 'head', avg, params(group));
        const headW: Weights = [[bi('head'), 1]];
        sims.forEach((sim, k) => this.emit(sim, (t) => (t0s[k] >= 0.9 || t <= t0s[k] ? headW : wf((t - t0s[k]) / (1 - t0s[k])))));
      } else for (const sim of sims) this.emit(sim, (_t, q) => this.weights(q[1]));
    }
    this.pending.clear();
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
    const nu = 48, nv = 14;
    const t0 = this.m.triCount;
    const start = this.m.count;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const az = -Math.PI + (i / nu) * Math.PI * 2;
      const e0 = elMin(az);
      const el = lerp(e0, Math.PI / 2 * 0.985, j / (nv - 1) * (j / (nv - 1) * 0.3 + 0.7));
      const p = this.scalp(az, el, 1);
      this.m.vert(p, this.weights(p[1]), [((i <= nu / 2 ? i : nu - i) / nu) * 5, ((Math.PI / 2 - el) * this.R[1]) / (this.sk.d.headH * HAIR_V)]);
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
    const from = m.count;
    const up = norm(axis);
    const side = norm(Math.abs(up[1]) < 0.9 ? cross(up, [0, 1, 0]) : cross(up, [1, 0, 0]));
    const fwd = cross(side, up);
    latLong(
      m,
      (u, v) => {
        const ph = u * Math.PI * 2, th = -Math.PI / 2 + Math.PI * v;
        return add(c, add(mul(side, r[0] * Math.cos(th) * Math.sin(ph)), add(mul(up, r[1] * Math.sin(th)), mul(fwd, r[2] * Math.cos(th) * Math.cos(ph)))));
      },
      16, 10, () => w ?? this.weights(c[1]),
    );
    // 결이 축을 따라 흐르고, 가운데에 옅은 빛이 돈다
    for (let i = from; i < m.count; i++) {
      const u = m.uv[i * 2];
      m.uv[i * 2] = Math.abs(u - 0.5) * 1.6;
      m.uv[i * 2 + 1] = 0.1 + m.uv[i * 2 + 1] * 0.14;
    }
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

interface Sim {
  /** 컬이 감기는 바깥 방향 (길이 = 감긴 정도) */
  rad?: Vec3[];
  out: Vec3[];
  n0: Vec3;
  c: Clump;
  total: number;
}

/** 머리 그림의 세로 한 장이 덮는 길이 (머리 길이의 배수) */
const HAIR_V = 5;

/** 늘 같은 값이 나오는 흩뿌리기 (0..1) */
const rnd = (i: number, k: number): number => {
  const s = Math.sin(i * 12.9898 + k * 78.233 + 1.7) * 43758.5453;
  return s - Math.floor(s);
};

/** 꺾인 곳을 부드럽게 (양 끝은 그대로) */
function smoothPath(p: Vec3[]): Vec3[] {
  let q = p;
  for (let k = 0; k < 2; k++) q = q.map((x, i) => (i === 0 || i === q.length - 1 ? x : add(mul(x, 0.5), mul(add(q[i - 1], q[i + 1]), 0.25))));
  return q;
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

/** 머리카락 그림: 결, 정수리 그늘, 천사링(윤기), 밝아지는 끝. 세로는 정수리에서 잰 길이 */
function hairImage(color: string) {
  return cached(`hair:${color}`, () => {
    const c = rgb(color);
    const lum = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    const dark: RGB = mix3([c[0] * 0.74, c[1] * 0.7, c[2] * 0.8], c, 0.25);
    const lite = mix3(c, [1, 0.97, 0.98], lerp(0.2, 0.42, lum));
    const ring = mix3(mix3(c, [1, 1, 1], lerp(0.26, 0.7, Math.sqrt(lum))), [0.78, 0.72, 1], lum < 0.5 ? 0.14 : 0.04);
    const tipC = mix3(c, mix3(lite, [1, 0.78, 0.86], 0.3), 0.5);
    return paint(512, 512, (u, v) => {
      const L = v * HAIR_V; // 정수리에서 잰 길이 (머리 길이 배수)
      const n1 = noiseWrap(u * 14, 14, 1);
      const n2 = noiseWrap(u * 38 + Math.sin(L * 1.3) * 0.35, 38, 2);
      const n3 = noiseWrap(u * 96, 96, 5);
      // 넓은 결 + 가는 결
      let o = mix3(c, dark, step(0.45, 0.95, n1) * 0.55);
      o = mix3(o, dark, step(0.62, 0.9, n2) * 0.6);
      o = mix3(o, lite, step(0.68, 0.95, noiseWrap(u * 30, 30, 9)) * 0.38);
      o = mix3(o, n3 > 0.5 ? lite : dark, Math.abs(n3 - 0.5) * 0.22);
      // 정수리 쪽은 조금 짙게, 끝은 조금 밝게
      o = mix3(o, dark, step(0.3, 0.0, L) * 0.5);
      o = mix3(o, tipC, step(1.6, 4.6, L) * 0.55);
      // 윤기: 가닥마다 길이가 다른 빛 조각이 띠를 이룬다
      const j = (n1 - 0.5) * 0.12 + (n2 - 0.5) * 0.1;
      const mid = 0.55 + j * 0.6;
      const len2 = 0.022 + 0.055 * noiseWrap(u * 26, 26, 11);
      const band = step(mid - len2 - 0.03, mid - len2 + 0.02, L) * step(mid + len2 * 1.5 + 0.05, mid + len2 * 1.5 - 0.02, L);
      o = mix3(o, ring, band * step(0.18, 0.5, noiseWrap(u * 34, 34, 13) * 0.6 + n1 * 0.4) * 0.85);
      const m2 = 0.83 + j;
      o = mix3(o, ring, step(0.05, 0.0, Math.abs(L - m2)) * step(0.6, 0.85, noiseWrap(u * 34, 34, 17)) * 0.5);
      return o;
    });
  });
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
  const hasTailUp = h.tail === 'ponytail' || h.tail === 'high' || h.tail === 'bun' || h.tail === 'side' || h.tail === 'braid';
  // 긴 뒷머리·숏컷은 묶은 쪽으로 빗어 넘기고, 단발·삐죽은 반묶음으로 남긴다
  const gather = hasTailUp && h.back !== 'bob' && h.back !== 'spiky';

  // ---------- 캡 ----------
  const capBack = h.back === 'short' || h.back === 'spiky' ? -0.62 : -0.78;
  hb.cap((az) => {
    const back = (1 - Math.cos(az)) / 2;
    const front = h.bangs === 'none' ? 0.62 : 0.72;
    return lerp(front, capBack, Math.pow(back, 0.62));
  });

  // ---------- 앞머리 ----------
  const bl = clamp(h.bangsLength, 0, 1);
  const bangEnd = browY - ry * lerp(-0.05, 0.32, bl);
  const fwd = (az: number, down = 0.35): Vec3 => norm([Math.sin(az) * 0.9, -down, Math.cos(az) * 0.9 + 0.15]);
  const bangs = (az: number, endY: number, opts: Partial<Clump> = {}) =>
    hb.clump({ az, el: 1.22, flow: fwd(az), endY, length: H * 0.95, width: W(0.2), thick: T(0.075), sharp: 1, stiff: 0.3, lift: 0.02, ...opts });
  /** 큰 다발 사이에 끼는 가는 다발 */
  const wisp = (az: number, endY: number, opts: Partial<Clump> = {}) => bangs(az, endY, { width: W(0.085), thick: T(0.05), lift: 0.04, ...opts });
  switch (h.bangs) {
    case 'straight': {
      // 가운데로 갈수록 짧고, 다발마다 너비와 길이가 조금씩 다르다
      const L: [number, number, number][] = [[-0.88, -0.2, 0.25], [-0.6, -0.05, 0.29], [-0.3, 0.02, 0.29], [0.0, -0.03, 0.27], [0.3, 0.03, 0.28], [0.6, -0.05, 0.29], [0.88, -0.18, 0.25]];
      for (const [az, dy, w] of L) bangs(az, bangEnd + dy * ry, { width: W(w), sharp: 0.9, el: 1.25 });
      wisp(-0.45, bangEnd - ry * 0.07);
      wisp(0.16, bangEnd - ry * 0.06);
      wisp(0.62, bangEnd - ry * 0.12);
      break;
    }
    case 'parted': {
      for (const side of [1, -1]) {
        for (let i = 0; i < 4; i++) {
          const az = side * (0.1 + i * 0.27);
          bangs(az, bangEnd + ry * 0.2 - i * ry * 0.17, { flow: norm([side * (0.95 - i * 0.1), -0.25, 0.75]), el: 1.3, width: W(0.25 - i * 0.012), stiff: 0.42, lift: 0.035 - i * 0.006 });
        }
        wisp(side * 0.22, bangEnd + ry * 0.02, { flow: norm([side * 0.7, -0.25, 0.8]), stiff: 0.4, lift: 0.045 });
      }
      break;
    }
    case 'side': {
      const L: [number, number, number][] = [[-0.62, -0.1, 0.2], [-0.42, 0.14, 0.25], [-0.2, 0.12, 0.27], [0.04, 0.03, 0.27], [0.3, -0.1, 0.26], [0.58, -0.26, 0.23]];
      for (const [az, dy, w] of L) bangs(az, bangEnd + dy * ry, { flow: norm(az < -0.5 ? [-0.8, -0.3, 0.7] : [0.8, -0.25, 0.7]), el: 1.3, width: W(w), stiff: 0.45, lift: 0.03 });
      wisp(-0.1, bangEnd - ry * 0.02, { flow: norm([0.75, -0.25, 0.75]), stiff: 0.45, lift: 0.05 });
      wisp(0.44, bangEnd - ry * 0.24, { flow: norm([0.75, -0.25, 0.75]), stiff: 0.45, lift: 0.045 });
      break;
    }
    case 'spiky': {
      const L: [number, number, number][] = [[-0.88, -0.12, 0.23], [-0.55, 0.06, 0.26], [-0.22, -0.05, 0.27], [0.1, 0.08, 0.25], [0.42, -0.02, 0.28], [0.8, -0.14, 0.24]];
      for (const [az, dy, w] of L) bangs(az, bangEnd + dy * ry, { width: W(w), thick: T(0.1), stiff: 0.5, lift: 0.05, flow: norm([Math.sin(az) + 0.25, -0.05, Math.cos(az)]) });
      wisp(-0.4, bangEnd - ry * 0.12, { stiff: 0.5, lift: 0.06 });
      wisp(0.26, bangEnd - ry * 0.1, { stiff: 0.5, lift: 0.06 });
      break;
    }
    case 'long': {
      const L: [number, number, number][] = [[-0.95, -1.05, 0.22], [-0.68, -0.62, 0.23], [-0.4, -0.2, 0.23], [-0.13, -0.06, 0.2], [0.13, -0.1, 0.2], [0.4, -0.18, 0.23], [0.68, -0.66, 0.23], [0.95, -1.1, 0.22]];
      for (const [az, dy, w] of L) bangs(az, bangEnd + dy * ry, { length: H * 1.6, width: W(w), flow: norm([Math.sin(az) * 1.05, -0.3, Math.cos(az) * 0.8]) });
      wisp(0, bangEnd - ry * 0.24);
      wisp(-0.54, bangEnd - ry * 0.5, { length: H * 1.4 });
      break;
    }
    default: {
      // 앞머리 없이 뒤로 넘긴 머리: 이마 선에서 뒤로 빗은 다발
      for (let i = 0; i < 9; i++) {
        const az = lerp(-1.25, 1.25, i / 8);
        const pts: Vec3[] = [];
        const el = 0.66;
        const a: Vec3 = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
        const b = norm([Math.sin(az) * 0.75, 0.55, -0.9]);
        for (let k = 0; k <= 14; k++) {
          const q = norm(add(lerp3v(a, b, k / 14), [0, 0.75 * Math.sin((Math.PI * k) / 14), 0]));
          const r = 0.985 + 0.075 * Math.sin(Math.PI * Math.min(1, k / 10 + 0.05));
          pts.push([hc[0] + q[0] * hb.R[0] * r, hc[1] + q[1] * hb.R[1] * r, hc[2] + q[2] * hb.R[2] * r]);
        }
        hb.clump({ az, el: 0.6, flow: [0, 1, 0], length: H * 1.2, width: W(0.3), thick: T(0.07), sharp: 0.9, path: pts });
      }
      break;
    }
  }

  // ---------- 옆머리 (귀 앞) ----------
  if (h.side !== 'none' || h.back === 'hime') {
    for (const side of [1, -1]) {
      const end =
        h.back === 'hime' ? d.chinY + ry * 0.02 : h.side === 'short' ? hc[1] - ry * 0.78 : lerp(d.chinY - 0.04, d.chestY, clamp(h.length, 0, 1));
      const hime = h.back === 'hime';
      const locks: [number, number, number, number][] = hime ? [[1.12, 0, 0.25, 0], [1.34, -0.02, 0.24, 0.01]] : h.side === 'curl' ? [[1.2, 0.1, 0.24, 0.05]] : [[1.14, 0, 0.19, 0.02], [1.36, -0.16, 0.2, 0], [1.0, 0.3, 0.09, 0.035]];
      locks.forEach(([az, dy, w, lift]) => {
        hb.clump({
          az: side * az,
          el: 1.05,
          flow: norm([side * 1.0, -0.25, 0.45]),
          endY: end + dy * ry,
          length: H * 3.4,
          width: W(w),
          thick: T(0.075),
          sharp: hime ? 0 : 1,
          stiff: 0.3,
          lift,
          spiral: h.side === 'curl' ? [rx * 0.2, Math.max(2, Math.round((ry * 1.1 - (end + dy * ry - hc[1])) / (rx * 0.8)))] : undefined,
          wave: h.side === 'curl' || hime ? undefined : [rx * 0.035, 1.1],
          cling: 0.02,
        }, h.side === 'short' && !hime ? undefined : `side${side > 0 ? 'L' : 'R'}`);
      });
    }
  }

  // ---------- 뒷머리 ----------
  // 정수리에서 흘러내리는 큰 다발(바깥) + 그 사이를 메우는 짙은 다발(안쪽) + 가는 잔머리
  const backClumps = (opts: (az: number, i: number) => Partial<Clump>, n: number, span = 1.9, inner = true) => {
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const az = Math.PI + (t - 0.5) * span * 2; // 뒤쪽을 중심으로 양옆까지
      const bin = Math.min(4, Math.floor(t * 5));
      const o = opts(az, i);
      const flow = norm([Math.sin(az), -0.12, Math.cos(az)] as Vec3);
      if (inner && i < n - 1) {
        const az2 = az + (span / n) * 1.0;
        hb.clump({
          az: az2, el: 0.75, flow: norm([Math.sin(az2), -0.6, Math.cos(az2)]), length: H * 5.5, width: W(0.36), thick: T(0.06), stiff: 0.2,
          ...o,
          endY: o.endY !== undefined ? o.endY + H * (0.06 + 0.1 * rnd(i, 21)) : undefined,
          // 물결은 약하게, 더 안쪽으로: 바깥 다발을 뚫고 나오지 않게
          wave: o.wave ? [o.wave[0] * 0.3, o.wave[1]] : undefined,
          lift: o.wave && o.wave[0] > rx * 0.08 ? -0.09 : -0.035,
          material: 'hairIn',
          sharp: Math.min(0.9, o.sharp ?? 0.9),
        }, `back${bin}`);
      }
      hb.clump({
        az: az + (rnd(i, 22) - 0.5) * 0.08,
        el: 1.18 + 0.12 * rnd(i, 23),
        flow,
        length: H * 5.5,
        width: W(0.4) * (0.82 + 0.36 * rnd(i, 24)),
        thick: T(0.085),
        stiff: 0.2,
        lift: 0.012 * (i % 2),
        ...o,
      }, `back${bin}`);
      if (inner && i % 3 === 1) {
        hb.clump({
          az: az + (span / n) * 0.9, el: 1.1, flow, length: H * 5.5, width: W(0.1), thick: T(0.05), stiff: 0.2, lift: 0.035,
          ...o,
          endY: o.endY !== undefined ? o.endY - H * 0.05 * rnd(i, 25) : undefined,
          sharp: Math.max(o.sharp ?? 1, 0.9),
        }, `back${bin}`);
      }
    }
  };
  if (!gather) {
    const vary = (i: number, k: number) => (rnd(i, 31) - 0.5) * k;
    switch (h.back) {
      case 'short':
        backClumps((_az, i) => ({ endY: d.chinY + H * lerp(0.16, -0.05, h.length) + vary(i, H * 0.09), width: W(0.33), sharp: 1, stiff: 0.32, curlIn: 0.25 }), 12, 1.85);
        break;
      case 'spiky':
        backClumps((az, i) => ({ endY: d.chinY + H * lerp(0.08, -0.15, h.length) + vary(i, H * 0.16), width: W(0.38), thick: T(0.11), stiff: 0.46, lift: 0.04 * (i % 2), curlIn: -0.18, flow: norm([Math.sin(az) * 1.0, -0.12, Math.cos(az) * 1.0]) }), 11, 1.85);
        break;
      case 'bob':
        backClumps((_az, i) => ({ endY: lerp(d.chinY - 0.01, d.shoulderY + 0.012, h.length) + vary(i, H * 0.05), curlIn: 0.9, sharp: 0.72, width: W(0.38) }), 13, 1.8);
        break;
      case 'wavy':
        backClumps((_az, i) => ({ endY: longEnd + vary(i, H * 0.22), wave: [rx * 0.15, 2.2 + (i % 2) * 0.4], sharp: 0.95 }), 14, 1.8);
        break;
      case 'hime':
        backClumps((_az, i) => ({ endY: longEnd + vary(i, H * 0.02), sharp: 0.08 }), 15, 1.8);
        break;
      case 'straight':
      default:
        backClumps((_az, i) => ({ endY: longEnd + vary(i, H * 0.2), sharp: 0.95, wave: [rx * 0.03, 0.8] }), 14, 1.8);
        break;
    }
  }
  /** 이마·귀·목덜미 선에서 묶은 자리로 빗어 넘긴 다발 */
  const comb = (anchor: Vec3, from: number, to: number, n: number) => {
    const A = norm([(anchor[0] - hc[0]) / hb.R[0], (anchor[1] - hc[1]) / hb.R[1], (anchor[2] - hc[2]) / hb.R[2]]);
    for (let i = 0; i < n; i++) {
      const az = lerp(from, to, i / (n - 1));
      const back = (1 - Math.cos(az)) / 2;
      const el = lerp(0.62, -0.72, Math.pow(back, 0.6));
      const s: Vec3 = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
      const path: Vec3[] = [];
      for (let k = 0; k <= 14; k++) {
        const t = k / 14;
        const q = norm(lerp3v(s, A, t));
        const r = 1.0 + (0.035 + 0.02 * (i % 2)) * Math.sin(Math.PI * t) + 0.012;
        path.push([hc[0] + q[0] * hb.R[0] * r, hc[1] + q[1] * hb.R[1] * r, hc[2] + q[2] * hb.R[2] * r]);
      }
      hb.clump({ az, el, flow: [0, 1, 0], length: H, width: W(0.34), thick: T(0.06), sharp: 0.55, path });
    }
  };

  // ---------- 묶은 머리 ----------
  const tl = clamp(h.tailLength, 0, 1);
  const tailLen = lerp(H * 1.2, H * 4.2, tl);
  const tie = 'tie';
  let tailNo = 0;
  const tail = (anchor: Vec3, outDir: Vec3, n = 9, spread = 0.5, width = 0.3) => {
    const nOut = norm(outDir);
    const group = `tail${tailNo++}`;
    const side = norm(cross(nOut, [0, 1, 0]));
    const upv = norm(cross(side, nOut));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + 0.3;
      const core = k % 3 === 2; // 셋 중 하나는 안쪽 짙은 다발
      const off = add(mul(side, Math.cos(a) * rx * 0.07), mul(upv, Math.sin(a) * rx * 0.05));
      hb.clump({
        az: 0, el: 0,
        rootPos: add(anchor, off),
        flow: norm(add(nOut, mul(off, spread * (core ? 6 : 14) * (0.1 / rx)))),
        length: tailLen * (0.82 + 0.18 * rnd(k, 41)),
        width: W(width) * (0.8 + 0.4 * rnd(k, 42)),
        thick: T(0.12),
        stiff: 0.58,
        sharp: 1,
        cling: 0.03,
        free: true,
        wave: [rx * 0.05, 1.1],
        material: core ? 'hairIn' : undefined,
      }, group);
    }
    hb.tie(anchor, nOut, rx * 0.12, rx * 0.035, tie);
  };
  switch (h.tail) {
    case 'ponytail':
      if (gather) comb(hb.scalp(Math.PI, 0.25, 1.0), 0.75, Math.PI * 2 - 0.75, 15);
      tail(hb.scalp(Math.PI, 0.25, 1.06), [0, 0.3, -1]);
      break;
    case 'high':
      if (gather) comb(hb.scalp(Math.PI, 0.75, 1.0), 0.7, Math.PI * 2 - 0.7, 15);
      tail(hb.scalp(Math.PI, 0.75, 1.06), [0, 0.75, -1]);
      break;
    case 'twin':
      for (const s of [1, -1]) tail(hb.scalp(s * 2.0, 0.6, 1.02), [s * 0.8, -0.2, -0.45], 6);
      break;
    case 'low-twin':
      for (const s of [1, -1]) tail(hb.scalp(s * 2.3, -0.35, 1.0), [s * 0.5, -0.4, -0.3], 6);
      break;
    case 'side':
      if (gather) comb(hb.scalp(1.9, 0.0, 1.0), -0.8 - 0.2, Math.PI * 2 - 1.75, 15);
      tail(hb.scalp(1.9, 0.0, 1.05), [1, 0.1, -0.35], 8);
      break;
    case 'bun': {
      const c = hb.scalp(Math.PI, 0.7, 1.05);
      if (gather) comb(hb.scalp(Math.PI, 0.7, 1.0), 0.7, Math.PI * 2 - 0.7, 15);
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
      const start = hb.scalp(Math.PI, -0.35, 1.0);
      if (gather) comb(start, 0.75, Math.PI * 2 - 0.75, 15);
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
  const ahoge = (az: number) => {
    const p0 = hb.scalp(az, 1.38, 0.99);
    const s = Math.sin(az) >= 0 ? 1 : -1;
    const pts: Vec3[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      pts.push(add(p0, [s * H * (0.11 * t + 0.05 * t * t), H * (0.24 * Math.sin(t * 2.3) * 0.62), H * (0.05 + 0.2 * t) * t]));
    }
    hb.clump({ az, el: 1.38, flow: [0, 1, 0], length: H * 0.4, width: W(0.075), thick: T(0.04), sharp: 1, path: pts, free: true });
  };
  if (h.ahoge === 'one') ahoge(0.15);
  if (h.ahoge === 'two') {
    ahoge(0.3);
    ahoge(-0.3);
  }

  hb.flush(rig, (g) =>
    g.startsWith('tail')
      ? { stiffness: 1.2, gravity: 0.3, drag: 0.45, hitRadius: 0.035, colliderGroups: ['head', 'body'] }
      : g.startsWith('side')
        ? { stiffness: 1.8, gravity: 0.2, drag: 0.5, hitRadius: 0.02, colliderGroups: ['head', 'body'] }
        : { stiffness: 1.6, gravity: 0.25, drag: 0.5, hitRadius: 0.03, colliderGroups: ['head', 'body'] },
  );

  const meshes = [hb.m, ...hb.extra.values()].filter((m) => m.triCount);
  for (const m of meshes) m.computeNormals();
  // 다발마다 그늘이 따로 놀지 않게, 머리통 가까이에서는 법선을 머리 모양 쪽으로 섞는다
  for (const m of meshes) for (let i = 0; i < m.count; i++) {
    const p: Vec3 = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
    const near = 1 - smooth(1.12, 1.6, len([(p[0] - hc[0]) / hb.R[0], (p[1] - hc[1]) / hb.R[1], (p[2] - hc[2]) / hb.R[2]]));
    if (near <= 0) continue;
    const n: Vec3 = [m.nrm[i * 3], m.nrm[i * 3 + 1], m.nrm[i * 3 + 2]];
    const hN = hb.normalAt(p);
    if (dot(n, hN) < 0) continue;
    const r = norm(lerp3v(n, hN, near * 0.55));
    for (let k = 0; k < 3; k++) m.nrm[i * 3 + k] = r[k];
  }
  // 애니풍 머리 그늘: 머리색에서 살짝 보랏빛으로
  const tex = hairImage(h.color);
  const cr = hexToRgb(h.color);
  const mx = Math.max(...cr, 0.01);
  const shade = rgbToHex(mix3([cr[0] / mx, cr[1] / mx, cr[2] / mx], [0.72, 0.6, 0.92], 0.5).map((x) => x * 0.76) as RGB);
  return {
    meshes,
    materials: {
      hair: { color: '#ffffff', shade, tex, outline: 0.0014, outlineColor: darken(h.color, 0.62), rim: 0.8 },
      hairIn: { color: '#c9c0d0', shade: mix(shade, '#6a5a8a', 0.45), tex, outline: 0.0011, outlineColor: darken(h.color, 0.68), rim: 0 },
      tie: { color: h.tieColor, outline: 0.0012 },
    },
  };
}
