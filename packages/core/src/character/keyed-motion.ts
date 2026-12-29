// 중요한 자세 몇 개만 적어 둔 동작(키 포즈)을 캐릭터의 몸 비율에 맞춰 푼다.
// 곡선(sampleKeys), 두 뼈 IK(solveTwoBone), 발 고정(pin)은 neko-animator의 src/core(curve.ts, ik.ts, pose.ts)를 옮겨 고친 것이다.
//   https://github.com/neko-legends/neko-animator  MIT License, Copyright (c) 2026 Neko Legends
//   라이선스 전문: packages/core/licenses/neko-animator.txt
// three에 기대지 않는 순수 계산이라 테스트와 그림 찍기에서도 똑같이 쓴다.

export type V3 = [number, number, number];
export type Q4 = [number, number, number, number];
/** 다음 키까지 가는 방식 */
export type Ease = 'auto' | 'linear' | 'smooth' | 'in' | 'out' | 'hold';
/** [프레임, 값…, (방식)] */
export type KeyRow = (number | Ease)[];

export interface PinRow {
  limb: 'leftFoot' | 'rightFoot';
  start: number;
  /** null이면 끝까지 */
  end: number | null;
  /** 잡고 놓을 때 부드럽게 이어지는 프레임 수 */
  ease: number;
  /** 처음 자세의 발 자리에서 떨어진 양 (다리 길이 = 1) */
  at: V3;
  /** 발의 방향 (처음 자세 기준, 월드) */
  turn: Q4;
}

export interface MoveClip {
  name: string;
  fps: number;
  length: number;
  loop: boolean;
  /** 엉덩이가 처음 자리에서 움직인 양 (엉덩이 높이 = 1) */
  hips: KeyRow[];
  /** 뼈마다 돌린 양 (T자 = 회전 0인 VRM 정규화 뼈대) */
  turns: Record<string, KeyRow[]>;
  pins: PinRow[];
  /**
   * 발이 지나는 길 (걷기·뛰기). 앞꿈치 자리를 처음 자리에서 떨어진 양(다리 길이 = 1)으로, 발끝을 아래로 숙인 각도(도)와 함께 적는다.
   * [프레임, x, y, z, 각도]. 다리는 이 길에 맞춰 IK로 풀리므로 어떤 비율에서도 발이 미끄러지거나 뜨지 않는다.
   */
  paths?: Partial<Record<'leftFoot' | 'rightFoot', KeyRow[]>>;
  /** 표정 이름 → [프레임, 세기, (방식)] */
  faces?: Record<string, KeyRow[]>;
}

export interface MoveFile {
  format: 'playbox-moves';
  credit: string;
  clips: MoveClip[];
}

/** 캐릭터의 처음 자세(T자): 뼈마다 부모와 월드 자리 */
export type RestSkeleton = Record<string, { parent: string | null; pos: V3 }>;

// ---------- 벡터·회전 ----------
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const qmul = (a: Q4, b: Q4): Q4 => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qinv = (q: Q4): Q4 => [-q[0], -q[1], -q[2], q[3]];
export const qrot = (q: Q4, v: V3): V3 => {
  const t = cross([q[0], q[1], q[2]], v).map((x) => x * 2) as V3;
  return add(add(v, t, q[3]), cross([q[0], q[1], q[2]], t));
};
const qnorm = (q: number[]): Q4 => {
  const l = Math.hypot(...q);
  return l < 1e-9 ? [0, 0, 0, 1] : (q.map((x) => x / l) as Q4);
};
const dot4 = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const slerp = (a: readonly number[], b: readonly number[], t: number): Q4 => {
  const s0 = dot4(a, b) < 0 ? -1 : 1;
  const d = Math.min(1, Math.abs(dot4(a, b)));
  if (d > 0.9995) return qnorm(a.map((x, k) => x + (b[k] * s0 - x) * t));
  const th = Math.acos(d), s = Math.sin(th);
  const wa = Math.sin((1 - t) * th) / s, wb = (Math.sin(t * th) / s) * s0;
  return a.map((x, k) => x * wa + b[k] * wb) as Q4;
};
/** 가로 x=dir, 세로 z=normal인 좌표축의 회전 */
const basis = (dir: V3, normal: V3): Q4 => {
  const x = norm(dir);
  const z = norm(add(normal, x, -dot(normal, x)));
  const y = cross(z, x);
  const [m00, m10, m20] = x, [m01, m11, m21] = y, [m02, m12, m22] = z;
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
};
const between = (a: V3, b: V3): Q4 => {
  const d = dot(a, b);
  if (d < -0.999999) return [0, 0, 1, 0];
  const c = cross(a, b);
  return qnorm([c[0], c[1], c[2], 1 + d]);
};

// ---------- 곡선 ----------

/** 키에서의 기울기. 꼭대기·바닥·멈춤에서는 0이라 넘치지 않는다 (디딘 발이 미끄러지지 않게). */
function slope(prev: number, cur: number, next: number, dtPrev: number, dtNext: number): number {
  const a = (cur - prev) / dtPrev, b = (next - cur) / dtNext;
  if (a * b <= 0) return 0;
  const m = (next - prev) / (dtPrev + dtNext);
  return Math.sign(m) * Math.min(Math.abs(m), 3 * Math.min(Math.abs(a), Math.abs(b)));
}

function easeTime(e: Ease, t: number): number {
  if (e === 'hold') return t < 1 ? 0 : 1;
  if (e === 'linear') return t;
  if (e === 'in') return t * t * t;
  if (e === 'out') return 1 - (1 - t) ** 3;
  return t * t * (3 - 2 * t);
}

interface Key {
  f: number;
  v: number[];
  e: Ease;
}
const parse = (rows: KeyRow[]): Key[] =>
  rows.map((r) => {
    const last = r[r.length - 1];
    const e = typeof last === 'string' ? last : 'auto';
    return { f: r[0] as number, v: r.slice(1, typeof last === 'string' ? -1 : undefined) as number[], e };
  });

/** 프레임 f에서의 값. loopLength를 주면 첫 키와 끝 키가 같을 때 이음매에서 멈추지 않는다. */
export function sampleKeys(track: Key[], f: number, quat: boolean, loopLength?: number): number[] {
  const last = track.length - 1;
  let i = -1;
  for (let k = 0; k <= last && track[k].f <= f; k++) i = k;
  if (i < 0) return [...track[0].v];
  if (i >= last) return [...track[last].v];
  const near = (a: number[], b: number[]) => (quat && dot4(a, b) < 0 ? b.map((x) => -x) : b);
  const a = track[i], b = track[i + 1];
  const dt = b.f - a.f, t = (f - a.f) / dt;
  const av = a.v, bv = near(av, b.v);
  if (a.e === 'hold' || t === 0) return [...av];
  if (a.e !== 'auto') {
    const w = easeTime(a.e, t);
    return quat ? slerp(av, bv, w) : av.map((x, k) => x + (bv[k] - x) * w);
  }
  const same = track[0].v.every((x, k) => Math.abs(x - near(track[0].v, track[last].v)[k]) < 1e-3);
  const wraps = loopLength !== undefined && last > 1 && track[0].f === 0 && track[last].f === loopLength && same;
  const before = i > 0 ? track[i - 1] : wraps ? track[last - 1] : undefined;
  const after = i + 1 < last ? track[i + 2] : wraps ? track[1] : undefined;
  const pv = before && near(av, before.v), nv = after && near(bv, after.v);
  const dtPrev = before ? (i > 0 ? a.f - before.f : loopLength! - before.f) : 0;
  const dtNext = after ? (i + 1 < last ? after.f - b.f : after.f) : 0;
  const t2 = t * t, t3 = t2 * t;
  const out = av.map((x, k) => {
    const y = bv[k];
    const ma = pv ? slope(pv[k], x, y, dtPrev, dt) * dt : 0;
    const mb = nv ? slope(x, y, nv[k], dt, dtNext) * dt : 0;
    return (2 * t3 - 3 * t2 + 1) * x + (t3 - 2 * t2 + t) * ma + (-2 * t3 + 3 * t2) * y + (t3 - t2) * mb;
  });
  return quat ? qnorm(out) : out;
}

// ---------- 두 뼈 IK ----------

/**
 * a-b-c로 이어진 팔다리를 굽혀 c가 target에 닿게 한다. 위 뼈와 아래 뼈에 월드에서 더할 회전을 돌려준다.
 * 굽는 쪽은 지금 굽은 쪽을 지키고, 거의 펴져 있으면 hint(무릎이 원래 향하는 쪽)로 부드럽게 넘어가 뒤집히지 않는다.
 */
export function solveTwoBone(a: V3, b: V3, c: V3, target: V3, hint: V3): { upper: Q4; middle: Q4; reached: boolean } {
  const upperLen = len(sub(b, a)), lowerLen = len(sub(c, b));
  const size = upperLen + lowerLen;
  const to = sub(target, a);
  const wanted = len(to);
  const dist = Math.min(size * 0.99995, Math.max(Math.abs(upperLen - lowerLen) + size * 1e-4, wanted));
  let line = sub(c, a);
  if (len(line) < size * 1e-5) line = sub(b, a);
  line = norm(line);
  const aim: V3 = wanted < size * 1e-6 ? line : norm(to);
  let pole = sub(b, a);
  pole = add(pole, line, -dot(pole, line)).map((x) => x / size) as V3;
  let pull = add(hint, line, -dot(hint, line));
  if (len(pull) > 1e-6) pull = norm(pull);
  const straight = 1 - Math.min(1, len(pole) / 0.06);
  pole = norm(add(pole, pull, 0.06 * straight * straight + 1e-7));
  const swing = between(line, aim);
  const newPole = qrot(swing, pole);
  const cos = Math.min(1, Math.max(-1, (upperLen * upperLen + dist * dist - lowerLen * lowerLen) / (2 * upperLen * dist)));
  const elbow = add(add(a, aim, cos * upperLen), newPole, Math.sqrt(1 - cos * cos) * upperLen);
  const end = add(a, aim, dist);
  const n0 = cross(line, pole), n1 = cross(aim, newPole);
  const turn = (p: V3, q: V3) => qmul(basis(q, n1), qinv(basis(p, n0)));
  const upper = turn(sub(b, a), sub(elbow, a));
  const lower = turn(sub(c, b), sub(end, elbow));
  return { upper, middle: qmul(lower, qinv(upper)), reached: wanted <= size * 1.0005 };
}

// ---------- 동작 풀기 ----------

export interface Baked {
  duration: number;
  times: Float32Array;
  /** 뼈마다 프레임별 회전 (정규화 뼈대, 부모 기준) */
  turns: Map<string, Float32Array>;
  /** 엉덩이 월드 자리 */
  hips: Float32Array;
  faces: Map<string, Float32Array>;
  /** 프레임마다 발목 자리 (발 박자와 속도를 잴 때) */
  feet: { l: V3; r: V3; hips: V3 }[];
}

/** 이 캐릭터의 뼈대에서 동작을 프레임마다 푼다. 발 고정은 이 캐릭터의 다리 길이로 다시 맞춘다. */
export function bakeMove(clip: MoveClip, rest: RestSkeleton, fps = 30): Baked {
  const names = Object.keys(rest);
  // 부모가 늘 먼저 오게
  const order: string[] = [];
  const visit = (n: string) => {
    if (order.includes(n)) return;
    const p = rest[n].parent;
    if (p) visit(p);
    order.push(n);
  };
  names.forEach(visit);
  const tracks = new Map(Object.entries(clip.turns).filter(([b]) => rest[b]).map(([b, r]) => [b, parse(r)]));
  const hipKeys = parse(clip.hips.length ? clip.hips : [[0, 0, 0, 0]]);
  const faces = Object.entries(clip.faces ?? {}).map(([k, r]) => [k, parse(r)] as const);
  const paths = new Map(Object.entries(clip.paths ?? {}).map(([k, r]) => [k, parse(r)]));
  const loop = clip.loop ? clip.length : undefined;
  const H = rest.hips.pos[1];
  const legLen = (s: string) => len(sub(rest[`${s}UpperLeg`].pos, rest[`${s}LowerLeg`].pos)) + len(sub(rest[`${s}LowerLeg`].pos, rest[`${s}Foot`].pos));
  const duration = clip.length / clip.fps;
  const n = Math.max(2, Math.round(duration * fps) + 1);
  const times = new Float32Array(n);
  const turns = new Map(order.map((b) => [b, new Float32Array(n * 4)]));
  const hips = new Float32Array(n * 3);
  const faceOut = new Map(faces.map(([k]) => [k, new Float32Array(n)]));
  const feet: Baked['feet'] = [];
  const pose = (f: number, dy: number) => {
    const L = new Map<string, Q4>(), Wq = new Map<string, Q4>(), Wp = new Map<string, V3>();
    const h = sampleKeys(hipKeys, f, false, loop);
    const world = (b: string) => {
      const p = rest[b].parent;
      const q = L.get(b)!;
      if (!p) {
        Wq.set(b, q);
        Wp.set(b, [rest[b].pos[0] + h[0] * H, rest[b].pos[1] + h[1] * H + dy, rest[b].pos[2] + h[2] * H]);
      } else {
        Wq.set(b, qmul(Wq.get(p)!, q));
        Wp.set(b, add(Wp.get(p)!, qrot(Wq.get(p)!, sub(rest[b].pos, rest[p].pos))));
      }
    };
    for (const b of order) {
      const t = tracks.get(b);
      L.set(b, t ? qnorm(sampleKeys(t, f, true, loop)) : [0, 0, 0, 1]);
      world(b);
    }
    // 바닥에 고정한 발, 길을 따라가는 발
    for (const side of ['left', 'right'] as const) {
      let pin: PinRow | null = null, w = 0;
      for (const p of clip.pins) {
        if (p.limb !== `${side}Foot`) continue;
        const k = pinWeight(clip, p, f);
        if (k > w) [pin, w] = [p, k];
      }
      const path = paths.get(`${side}Foot`);
      if (!pin && !path) continue;
      const [u, m, e, toes] = [`${side}UpperLeg`, `${side}LowerLeg`, `${side}Foot`, `${side}Toes`];
      const now = Wp.get(e)!;
      let at: V3, face: Q4;
      if (pin) {
        const goal = add(rest[e].pos, pin.at, legLen(side));
        at = add(now, sub(goal, now), w);
        face = slerp(Wq.get(e)!, qnorm(pin.turn), w);
      } else {
        const [x, y, z, deg] = sampleKeys(path!, f, false, loop);
        const a = (deg * Math.PI) / 360;
        face = [Math.sin(a), 0, 0, Math.cos(a)];
        // 앞꿈치를 길 위에 두고, 거기서 발목 자리를 거꾸로 구한다
        const ball = rest[toes]?.pos ?? add(rest[e].pos, [0, -rest[e].pos[1] * 0.8, rest[e].pos[1] * 1.4]);
        const goal = add(ball, [x, y, z], legLen(side));
        at = add(goal, qrot(face, sub(rest[e].pos, ball)));
      }
      const s = solveTwoBone(Wp.get(u)!, Wp.get(m)!, now, at, qrot(Wq.get(u)!, [0, 0, 1]));
      const set = (b: string, q: Q4) => {
        const p = rest[b].parent!;
        L.set(b, qnorm(qmul(qinv(Wq.get(p)!), q)));
        world(b);
      };
      set(u, qmul(s.upper, Wq.get(u)!));
      world(m);
      set(m, qmul(s.middle, Wq.get(m)!));
      world(e);
      set(e, face);
      if (rest[toes]) world(toes);
    }
    return { L, Wq, Wp };
  };
  // 발을 고정하지 않은 동작은 가장 낮게 딛는 순간이 바닥에 닿도록 엉덩이 높이를 맞춘다
  let dy = 0;
  if (!clip.pins.length && !paths.size) {
    let low = Infinity;
    for (let i = 0; i < n; i++) {
      const { Wp } = pose((i / (n - 1)) * clip.length, 0);
      for (const b of ['leftFoot', 'rightFoot', 'leftToes', 'rightToes']) if (rest[b]) low = Math.min(low, Wp.get(b)![1] - rest[b].pos[1]);
    }
    if (Number.isFinite(low)) dy = -low;
  }
  for (let i = 0; i < n; i++) {
    times[i] = (i / (n - 1)) * duration;
    const f = (i / (n - 1)) * clip.length;
    const { L, Wp } = pose(f, dy);
    for (const b of order) {
      const out = turns.get(b)!;
      let q: number[] = L.get(b)!;
      if (i && dot4(out.subarray(i * 4 - 4, i * 4) as unknown as number[], q) < 0) q = q.map((x) => -x);
      out.set(q, i * 4);
    }
    hips.set(Wp.get('hips')!, i * 3);
    for (const [k, t] of faces) faceOut.get(k)![i] = Math.min(1, Math.max(0, sampleKeys(t, f, false, loop)[0]));
    feet.push({ l: Wp.get('leftFoot')!, r: Wp.get('rightFoot')!, hips: Wp.get('hips')! });
  }
  return { duration, times, turns, hips, faces: faceOut, feet };
}

function pinWeight(clip: MoveClip, pin: PinRow, f: number): number {
  const end = pin.end ?? clip.length + 1;
  const ramp = (x: number) => x * x * (3 - 2 * x);
  if (f >= pin.start && f < end) return 1;
  if (pin.ease <= 0) return 0;
  if (f < pin.start) return f > pin.start - pin.ease ? ramp(1 - (pin.start - f) / pin.ease) : 0;
  return f < end + pin.ease ? ramp(1 - (f - end) / pin.ease) : 0;
}
