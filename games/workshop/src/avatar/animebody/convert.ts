// anime-body(https://github.com/aigamedev916/anime-body, Apache License 2.0, Copyright 2026 The anime-body authors)의
// Rust 코드를 TypeScript로 옮기고 공방에 맞게 바꾼 것이다. 라이선스 전문은 이 폴더의 LICENSE, 표시는 NOTICE.
// 사용자가 고른 body_gen.bin에서 공방에 필요한 것만 꺼내 작은 꾸러미(Kit)로 만든다. 꾸러미는 폰 안에만 저장한다.
// (모델 데이터는 "모델 데이터 이용 조건 1.1"을 따르므로, 이 저장소나 사이트에는 데이터도 여기서 나온 값도 넣지 않는다.)
import type { Vec3 } from '../skeleton';
import type { GridData } from './grid';
import { BREAST_MOVEMENTS, FACE_MOVEMENTS, MOVEMENTS, TAPES, type TapeLoops } from './solve';
import { Table } from './table';

export const KIT_VERSION = 1;

export interface Moves {
  idx: Uint32Array;
  move: Float32Array;
}
export interface Picture {
  w: number;
  h: number;
  /** RGB */
  px: Uint8Array;
}
export interface PartRange {
  name: string;
  /** 삼각형 범위 */
  from: number;
  to: number;
}
export interface Lids {
  names: string[];
  zero: Vec3;
  start: [number, number];
  step: number;
  size: [number, number];
  deep: Float32Array;
}
export interface Kit {
  version: number;
  /** 점 수. 앞의 skin개가 피부(머리+몸) */
  count: number;
  skin: number;
  pos: Float32Array;
  /** 얼굴 그늘을 매끈하게 하는 방향과 그 몫 (피부만) */
  shade: Float32Array;
  /** 그림 자리 (왼쪽 위가 원점) */
  uv: Float32Array;
  joints: Uint8Array;
  weights: Float32Array;
  idx: Uint32Array;
  parts: PartRange[];
  /** 머리 삼각형 꼭짓점마다의 그림 자리 */
  headUv: Float32Array;
  bones: { name: string; parent: number }[];
  place: Float64Array;
  expressions: Record<string, Moves>;
  forms: Record<string, Moves>;
  lids: Lids;
  body: GridData;
  breast: GridData;
  face: GridData;
  /** 눈 기울기를 얼굴 면의 각도로 바꾸는 두 수 */
  turn: [number, number];
  tapes: TapeLoops[];
  /** 줄자 점마다 가장 가까운 피부 점 */
  tapeNear: Uint32Array[];
  marks: Vec3[];
  /** 얼굴 그림(홍조, 입술, 코)의 앞부분만: 그림에서 차지하는 범위 */
  tint: Picture & { u0: number; v0: number; u1: number; v1: number };
  /** 눈·속눈썹 그림 */
  features: Picture;
  /** 왼쪽·오른쪽 눈동자 자리 [왼, 위, 오른, 아래] (0..1) */
  iris: [number[], number[]];
  /** 그려진 눈동자의 색 (색상, 채도, 밝기) */
  irisColour: number[];
  land: { top: number; chin: Vec3; eye: Vec3; eyeHalf: number; noseTip: Vec3; mouth: Vec3; ear: Vec3; skullC: Vec3; skullR: Vec3 };
}

/** PNG를 풀어 정해진 크기의 RGB로. 브라우저는 createImageBitmap, 시험은 다른 방법을 넣는다. */
export type DecodePicture = (png: Uint8Array, size: number) => Promise<Picture>;

const TINT_SIZE = 2048;
const TINT = { u0: 0.27, v0: 0.12, u1: 0.73, v1: 0.31 };
const FEATURE_SIZE = 1024;

export async function convertAnimeBody(buf: ArrayBuffer, decode: DecodePicture): Promise<Kit> {
  const t = new Table(buf);
  const n0 = t.u('points_70k')[0];
  const P = t.f('points') as Float32Array;
  const UV = t.f('uv') as Float32Array;
  const SH = t.f('shade') as Float32Array;
  const J = t.u('bone_index');
  const W = t.f('bone_weight');
  const T = t.u('triangles_70k');
  const starts = [...t.u('parts_70k')];
  const names = t.names('part_name');
  if (names[0] !== 'head' || names[1] !== 'mouth' || names[2] !== 'body') throw new Error('이 버전의 body_gen.bin은 아직 못 읽어요. v0.2.0 파일을 골라 주세요');

  // 1) 머리와 몸은 한 겹의 피부로 잇는다 (같은 자리의 점을 하나로). 그다음 나머지 부분을 붙인다.
  const to = new Int32Array(n0).fill(-1);
  const from: number[] = [];
  const same = new Map<string, number>();
  const idx: number[] = [];
  const headUv: number[] = [];
  const parts: PartRange[] = [];
  for (const p of [0, 2]) for (let k = starts[p] * 3; k < starts[p + 1] * 3; k += 3) {
    const tri: number[] = [];
    for (let c = 0; c < 3; c++) {
      const v = T[k + c];
      if (to[v] < 0) {
        const key = `${Math.round(P[v * 3] * 1e6)},${Math.round(P[v * 3 + 1] * 1e6)},${Math.round(P[v * 3 + 2] * 1e6)}`;
        const has = same.get(key);
        if (has !== undefined) to[v] = has;
        else {
          to[v] = from.length;
          same.set(key, from.length);
          from.push(v);
        }
      }
      tri.push(to[v]);
    }
    if (p === 0) for (let c = 0; c < 3; c++) headUv.push(UV[T[k + c] * 2], 1 - UV[T[k + c] * 2 + 1]);
    idx.push(...tri);
  }
  parts.push({ name: 'skin', from: 0, to: idx.length / 3 });
  const skin = from.length;
  names.forEach((name, p) => {
    if (p === 0 || p === 2) return;
    const a = idx.length / 3;
    const own = new Map<number, number>();
    for (let k = starts[p] * 3; k < starts[p + 1] * 3; k++) {
      const v = T[k];
      let i = own.get(v);
      if (i === undefined) {
        own.set(v, (i = from.length));
        // 피부와 겹치는 점이 아니면 표정이 이 점을 찾을 수 있게 적어 둔다
        if (to[v] < 0) to[v] = i;
        from.push(v);
      }
      idx.push(i);
    }
    parts.push({ name, from: a, to: idx.length / 3 });
  });
  const n = from.length;
  const pick = (src: ArrayLike<number>, k: number, out: Float32Array | Uint8Array, m = n) => {
    for (let i = 0; i < m; i++) for (let c = 0; c < k; c++) out[i * k + c] = src[from[i] * k + c];
    return out;
  };
  const pos = pick(P, 3, new Float32Array(n * 3)) as Float32Array;
  const uv = pick(UV, 2, new Float32Array(n * 2)) as Float32Array;
  for (let i = 0; i < n; i++) uv[i * 2 + 1] = 1 - uv[i * 2 + 1];

  // 2) 표정과 눈 모양: 가벼운 모델에 있는 점만
  const moves = (kind: string): Record<string, Moves> => {
    const nm = t.names(`${kind}_name`);
    const st = t.u(`${kind}_start`);
    const at = t.u(`${kind}_point`);
    const mv = t.f(`${kind}_move`);
    const out: Record<string, Moves> = {};
    nm.forEach((name, e) => {
      const near = new Map<number, number>();
      for (let k = st[e]; k < st[e + 1]; k++) if (at[k] < n0) near.set(at[k], k);
      const I: number[] = [], M: number[] = [];
      const seen = new Uint8Array(n);
      const put = (i: number, k: number) => {
        if (seen[i]) return;
        const d = Math.hypot(mv[k * 3], mv[k * 3 + 1], mv[k * 3 + 2]);
        if (d < 1e-6) return;
        seen[i] = 1;
        I.push(i);
        M.push(mv[k * 3], mv[k * 3 + 1], mv[k * 3 + 2]);
      };
      // 이어 붙인 피부 점은 붙기 전 점 가운데 아무 것이나 움직임이 같다
      for (const [v, k] of near) if (to[v] >= 0) put(to[v], k);
      for (let i = skin; i < n; i++) {
        const k = near.get(from[i]);
        if (k !== undefined) put(i, k);
      }
      out[name] = { idx: Uint32Array.from(I), move: Float32Array.from(M) };
    });
    return out;
  };

  // 3) 격자
  const grid = (g: string, m: string, kinds: readonly string[]): GridData => {
    const got = t.names(`${m}_name`);
    if (got.join() !== kinds.join()) throw new Error('이 버전의 body_gen.bin은 아직 못 읽어요. v0.2.0 파일을 골라 주세요');
    return {
      step: t.f(`${g}_step`)[0],
      origin: [...t.f(`${g}_origin`)] as Vec3,
      size: [...t.u(`${g}_size`)] as unknown as Vec3,
      nodes: t.u(`${g}_node`).slice() as Uint32Array,
      moves: Float32Array.from(t.f(m)),
      kinds: kinds.length,
    };
  };

  // 4) 줄자: 재는 높이에서 표준 몸을 잘라 둘레의 점으로 바꿔 둔다 (폰에서 다시 재는 일을 가볍게)
  const tt = t.u('tape_triangle');
  const ts = t.u('tape_triangle_start');
  const ls = t.u('tape_level_start');
  const lv = t.f('tape_level');
  const longest = t.u('tape_longest');
  const tapes: TapeLoops[] = TAPES.map((_, k) => {
    const loops: Float32Array[] = [];
    for (let l = ls[k]; l < ls[k + 1]; l++) {
      const y = lv[l * 3 + 1];
      const pts: Vec3[] = [];
      for (let q = ts[k]; q < ts[k + 1]; q++) for (let c = 0; c < 3; c++) {
        const a = tt[q * 3 + c] * 3, b = tt[q * 3 + ((c + 1) % 3)] * 3;
        if (P[a + 1] > y === P[b + 1] > y) continue;
        const s = (y - P[a + 1]) / (P[b + 1] - P[a + 1]);
        pts.push([P[a] + s * (P[b] - P[a]), y, P[a + 2] + s * (P[b + 2] - P[a + 2])]);
      }
      loops.push(thin(pts, 120));
    }
    return { loops, longest: longest[k] !== 0 };
  });
  const tapeNear = tapes.map((tp) => {
    const all = tp.loops.flatMap((l) => [...l]);
    const out = new Uint32Array(all.length / 3);
    for (let i = 0; i < out.length; i++) {
      let best = Infinity;
      for (let v = 0; v < skin; v++) {
        const dy = pos[v * 3 + 1] - all[i * 3 + 1];
        if (dy * dy >= best) continue;
        const d = (pos[v * 3] - all[i * 3]) ** 2 + dy * dy + (pos[v * 3 + 2] - all[i * 3 + 2]) ** 2;
        if (d < best) {
          best = d;
          out[i] = v;
        }
      }
    }
    return out;
  });

  // 5) 그림
  const head = await decode(t.get('colour_head').data as Uint8Array, TINT_SIZE);
  const x0 = Math.floor(TINT.u0 * head.w), x1 = Math.ceil(TINT.u1 * head.w), y0 = Math.floor(TINT.v0 * head.h), y1 = Math.ceil(TINT.v1 * head.h);
  const tint = { w: x1 - x0, h: y1 - y0, px: new Uint8Array((x1 - x0) * (y1 - y0) * 3), u0: x0 / head.w, v0: y0 / head.h, u1: x1 / head.w, v1: y1 / head.h };
  for (let y = 0; y < tint.h; y++) tint.px.set(head.px.subarray(((y + y0) * head.w + x0) * 3, ((y + y0) * head.w + x1) * 3), y * tint.w * 3);
  const features = await decode(t.get('colour_parts').data as Uint8Array, FEATURE_SIZE);
  const bx = [...t.u('iris_box')].map((v) => v / 2048);

  // 6) 얼굴 기준점
  const joints = pick(J, 4, new Uint8Array(n * 4)) as Uint8Array;
  const weights = pick(W, 4, new Float32Array(n * 4)) as Float32Array;
  const bones = t.names('bone_name').map((name, i) => ({ name, parent: t.u('bone_parent')[i] === i ? -1 : t.u('bone_parent')[i] }));
  const place = Float64Array.from(t.f('bone_place'));
  const land = landmarks(pos, skin, idx, parts, joints, weights, bones.findIndex((b) => b.name === 'head'));

  const size = t.u('lid_size');
  return {
    version: KIT_VERSION, count: n, skin, pos, uv,
    shade: pick(SH, 4, new Float32Array(skin * 4), skin) as Float32Array,
    joints, weights, idx: Uint32Array.from(idx), parts, headUv: Float32Array.from(headUv), bones, place,
    expressions: moves('expression'), forms: moves('form'),
    lids: {
      names: t.names('lid_name'), zero: [...t.f('lid_zero')] as Vec3, start: [...t.f('lid_start')] as [number, number],
      step: t.f('lid_step')[0], size: [size[0], size[1]], deep: (t.f('lid_deep') as Float32Array).slice(),
    },
    body: grid('grid', 'movement', MOVEMENTS),
    breast: grid('breast_grid', 'breast_movement', BREAST_MOVEMENTS),
    face: grid('face_grid', 'face_movement', FACE_MOVEMENTS),
    turn: [...t.f('face_turn')] as [number, number],
    tapes, tapeNear,
    marks: [0, 1, 2, 3].map((k) => [...t.f('marks').slice(k * 3, k * 3 + 3)] as Vec3),
    tint, features, iris: [bx.slice(0, 4), bx.slice(4, 8)], irisColour: [...t.f('iris_colour')], land,
  };
}

/** 둘레 점을 가운데에서 본 각도로 고르게 줄인다 (가장 바깥 점만 남긴다: 줄자는 볼록하게 감긴다) */
function thin(pts: Vec3[], n: number): Float32Array {
  const cx = pts.reduce((s, p) => s + p[0], 0) / (pts.length || 1);
  const cz = pts.reduce((s, p) => s + p[2], 0) / (pts.length || 1);
  const best: (Vec3 | null)[] = new Array(n).fill(null);
  const far = new Float64Array(n);
  for (const p of pts) {
    const dx = p[0] - cx, dz = p[2] - cz;
    const k = Math.min(n - 1, Math.floor(((Math.atan2(dz, dx) / Math.PI + 1) / 2) * n));
    const r = Math.hypot(dx, dz);
    if (r > far[k]) {
      far[k] = r;
      best[k] = p;
    }
  }
  return Float32Array.from(best.filter((p): p is Vec3 => !!p).flat());
}

function landmarks(pos: Float32Array, skin: number, idx: number[], parts: PartRange[], J: Uint8Array, W: Float32Array, headBone: number): Kit['land'] {
  const inHead = (i: number) => {
    let s = 0;
    for (let k = 0; k < 4; k++) if (J[i * 4 + k] === headBone) s += W[i * 4 + k];
    return s > 0.6;
  };
  const head: number[] = [];
  for (let i = 0; i < skin; i++) if (inHead(i)) head.push(i);
  const p = (i: number): Vec3 => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  const top = Math.max(...head.map((i) => pos[i * 3 + 1]));
  const max = (list: number[], f: (q: Vec3) => number) => p(list.reduce((a, b) => (f(p(b)) > f(p(a)) ? b : a), list[0]));
  const vertsOf = (name: string) => {
    const r = parts.find((q) => q.name === name)!;
    return [...new Set(idx.slice(r.from * 3, r.to * 3))];
  };
  const box = (list: number[], x = 1) => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const i of list) for (let a = 0; a < 3; a++) {
      const v = a === 0 ? pos[i * 3] * x : pos[i * 3 + a];
      lo[a] = Math.min(lo[a], v);
      hi[a] = Math.max(hi[a], v);
    }
    return { lo, hi };
  };
  const white = box(vertsOf('white').filter((i) => pos[i * 3] > 0));
  const eye: Vec3 = [(white.lo[0] + white.hi[0]) / 2, (white.lo[1] + white.hi[1]) / 2, white.hi[2]];
  const mid = head.filter((i) => Math.abs(pos[i * 3]) < 0.004);
  const mb = box(vertsOf('mouth'));
  const mouth: Vec3 = [0, (mb.lo[1] + mb.hi[1]) / 2, mb.hi[2]];
  const noseTip = max(mid.filter((i) => pos[i * 3 + 1] > mouth[1] + 0.01 && pos[i * 3 + 1] < eye[1]), (q) => q[2]);
  const chin = max(mid.filter((i) => pos[i * 3 + 1] < mouth[1] - 0.005 && pos[i * 3 + 2] > mouth[2] - 0.05), (q) => q[2] * 0.6 - q[1]);
  const ear = max(head, (q) => q[0]);
  // 머리통: 눈보다 위, 귀 위쪽
  const cap = box(head.filter((i) => pos[i * 3 + 1] > eye[1] + 0.03));
  const H = top - chin[1];
  return {
    top, chin: [0, chin[1], chin[2]], eye, eyeHalf: (white.hi[0] - white.lo[0]) / 2, noseTip: [0, noseTip[1], noseTip[2]], mouth, ear,
    skullC: [0, top - H * 0.475, (cap.lo[2] + cap.hi[2]) / 2],
    skullR: [cap.hi[0], H * 0.475, (cap.hi[2] - cap.lo[2]) / 2],
  };
}
