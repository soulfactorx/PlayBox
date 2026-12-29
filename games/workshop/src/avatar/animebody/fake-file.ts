// 시험용 가짜 body_gen.bin. anime-body의 데이터는 저장소에 둘 수 없으므로, 공방 기본 모델과 간단한 식으로 같은 형식의 파일을 만든다.
import type { BaseData } from '../base';
import { BONE_NAMES, BONE_PARENT } from '../skeleton';
import type { Picture } from './convert';
import { BREAST_MOVEMENTS, FACE_MOVEMENTS, MOVEMENTS, TAPES } from './solve';
import { crc32 } from './table';

type Data = Uint8Array | Uint32Array | Float32Array | Float64Array;

export function fakeFile(base: BaseData): ArrayBuffer {
  const tables: { name: string; data: Data; columns: number }[] = [];
  const add = (name: string, data: Data, columns = 1) => void tables.push({ name, data, columns });
  const text = (name: string, list: readonly string[]) => add(name, new TextEncoder().encode(list.join('\n')));

  // 기본 모델을 위로 조금 옮겨 쓰고, 얼굴 부분은 작은 네모로 대신한다
  const pos = [...base.pos], uv: number[] = [], jn: number[] = [...base.joints], wt: number[] = [...base.weights];
  for (let i = 0; i < base.count; i++) uv.push(0.5 + base.pos[i * 3], 0.7 + (base.pos[i * 3 + 1] - 1.4));
  const head = BONE_NAMES.indexOf('head');
  const L = base.landmarks;
  const parts: Record<string, number[]> = { head: [], mouth: [], body: [] };
  for (let t = 0; t < base.idx.length; t += 3) {
    const tri = [...base.idx.slice(t, t + 3)];
    const inHead = tri.every((v) => [0, 1, 2, 3].some((k) => base.joints[v * 4 + k] === head && base.weights[v * 4 + k] > 0.6));
    parts[inHead ? 'head' : 'body'].push(...tri);
  }
  const quad = (part: string, x: number, y: number, z: number, w: number, h: number) => {
    const b = pos.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(x + u * w, y + v * h, z);
      uv.push(0.5 + u * 0.2, 0.5 + v * 0.2);
      jn.push(head, 0, 0, 0);
      wt.push(1, 0, 0, 0);
    }
    (parts[part] ??= []).push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  quad('mouth', 0, L.mouth[1], L.mouth[2] - 0.002, 0.02, 0.004);
  const names = ['head', 'mouth', 'body', 'white', 'iris', 'glint', 'teeth', 'tongue', 'lash', 'fold', 'lower', 'brow'];
  for (const s of [1, -1]) {
    const [x, y, z] = [L.eye[0] * s, L.eye[1], 0.02];
    quad('white', x, y, z, 0.02, 0.015);
    quad('iris', x, y, z + 0.001, 0.01, 0.012);
    quad('glint', x, y + 0.004, z + 0.002, 0.002, 0.002);
    quad('lash', x, y + 0.016, z + 0.002, 0.022, 0.003);
    quad('fold', x, y + 0.022, z + 0.002, 0.02, 0.001);
    quad('lower', x, y - 0.016, z + 0.002, 0.02, 0.001);
    quad('brow', x, y + 0.03, z + 0.002, 0.018, 0.002);
  }
  quad('teeth', 0, L.mouth[1], L.mouth[2] - 0.004, 0.01, 0.002);
  quad('tongue', 0, L.mouth[1], L.mouth[2] - 0.005, 0.01, 0.002);
  const n = pos.length / 3;
  const tris: number[] = [], starts = [0];
  for (const p of names) {
    for (const v of parts[p]) tris.push(v);
    starts.push(tris.length / 3);
  }
  add('points', Float32Array.from(pos), 3);
  add('uv', Float32Array.from(uv), 2);
  add('shade', new Float32Array(n * 4).fill(0), 4);
  add('bone_index', Uint8Array.from(jn), 4);
  add('bone_weight', Float32Array.from(wt), 4);
  add('points_70k', Uint32Array.of(n));
  add('triangles_70k', Uint32Array.from(tris), 3);
  add('parts_70k', Uint32Array.from(starts));
  text('part_name', names);
  const extra = ['leftMiddleProximal', 'rightMiddleProximal'];
  text('bone_name', [...BONE_NAMES, ...extra]);
  add('bone_parent', Uint32Array.from([...BONE_NAMES.map((b, i) => (BONE_PARENT[b] ? BONE_NAMES.indexOf(BONE_PARENT[b]!) : i)), BONE_NAMES.indexOf('leftHand'), BONE_NAMES.indexOf('rightHand')]));
  add('bone_place', Float64Array.from([...BONE_NAMES.flatMap((b) => base.rest[b].head), ...base.rest.leftHand.tail, ...base.rest.rightHand.tail]), 3);

  // 표정: 깜빡이면 눈 부분이 내려오고, 말하면 입이 내려온다
  const eyes = ['white', 'iris', 'glint', 'lash', 'fold', 'lower', 'brow'].flatMap((p) => parts[p]);
  const mouth = ['mouth', 'teeth', 'tongue'].flatMap((p) => parts[p]);
  const moves = (kind: string, list: [string, number[], number][]) => {
    const at: number[] = [], mv: number[] = [], st = [0];
    for (const [, vs, dy] of list) {
      const own = [...new Set(vs)].sort((a, b) => a - b);
      for (const v of own) {
        at.push(v);
        mv.push(0, dy, 0);
      }
      st.push(at.length);
    }
    text(`${kind}_name`, list.map((l) => l[0]));
    add(`${kind}_start`, Uint32Array.from(st));
    add(`${kind}_point`, Uint32Array.from(at));
    add(`${kind}_move`, Float32Array.from(mv), 3);
  };
  moves('expression', [
    ...['blink', 'joy', 'wide', 'narrow', 'raise', 'worry', 'frown', 'soft', 'half', 'glare', 'droop', 'squint', 'shrink'].map((k, i): [string, number[], number] => [k, eyes, -0.004 - i * 1e-4]),
    ...['a', 'i', 'u', 'e', 'o', 'smile'].map((k, i): [string, number[], number] => [k, mouth, -0.006 + i * 1e-4]),
  ]);
  moves('form', ['iris_tall', 'iris_wide', 'iris_slim', 'iris_big', 'iris_little', 'joy_arc'].map((k) => [k, parts.iris, 0.0005]));
  text('lid_name', ['rest', 'blink', 'joy']);
  add('lid_zero', Float64Array.of(L.eye[0], L.eye[1], 0));
  add('lid_start', Float64Array.of(-20, -20));
  add('lid_step', Float64Array.of(10));
  add('lid_size', Uint32Array.of(5, 5));
  add('lid_deep', new Float32Array(75));

  // 격자: 움직임마다 간단한 식
  const grid = (g: string, m: string, kinds: readonly string[], origin: number[], size: number[], step: number, f: (kind: string, x: number, y: number, z: number) => number[]) => {
    const [nx, ny, nz] = size;
    const total = nx * ny * nz;
    const val = new Float64Array(total * kinds.length * 3);
    for (let i = 0; i < total; i++) {
      const x = origin[0] + ((i / (ny * nz)) | 0) * step, y = origin[1] + (((i / nz) | 0) % ny) * step, z = origin[2] + (i % nz) * step;
      kinds.forEach((k, q) => f(k, x, y, z).forEach((v, c) => (val[i * kinds.length * 3 + c * kinds.length + q] = v)));
    }
    add(`${g}_step`, Float64Array.of(step));
    add(`${g}_origin`, Float64Array.from(origin), 3);
    add(`${g}_size`, Uint32Array.from(size), 3);
    add(`${g}_node`, Uint32Array.from({ length: total }, (_, i) => i));
    text(`${m}_name`, kinds);
    add(m, val, kinds.length * 3);
  };
  const bell = (v: number, c: number, r: number) => Math.exp(-(((v - c) / r) ** 2));
  const LEVEL: Record<string, [number, number]> = { calf: [0.35, 0.12], thigh: [0.75, 0.1], hip: [0.87, 0.07], waist: [1.0, 0.06], rib: [1.13, 0.07], neck: [1.28, 0.03] };
  grid('grid', 'movement', MOVEMENTS, [0, -0.2, -0.4], [18, 36, 16], 0.05, (k, x, y, z) => {
    if (k === 'leg') return [0, Math.min(y, 0.8), 0];
    if (k === 'trunk') return [0, Math.max(0, Math.min(y, 1.25) - 0.8), 0];
    if (k === 'shoulder') return [Math.min(x, 0.12), 0, 0];
    if (k === 'arm') return [Math.max(0, x - 0.12), 0, 0];
    const at = LEVEL[k];
    if (!at) return [0, 0, 0];
    const w = bell(y, at[0], at[1]) * (x > 0.25 ? 0 : 1);
    return [x * w, 0, (z + 0.05) * w];
  });
  grid('breast_grid', 'breast_movement', BREAST_MOVEMENTS, [0, 0.9, -0.1], [8, 10, 8], 0.04, (_, _x, y, z) => [0, 0, z > 0 ? 0.02 * bell(y, 1.13, 0.05) : 0]);
  grid('face_grid', 'face_movement', FACE_MOVEMENTS, [0, 1.25, -0.2], [8, 14, 14], 0.025, (k, x, y) => (k === 'face_width' ? [x * 10 * bell(y, 1.4, 0.06), 0, 0] : [0, 0, 0]));
  add('face_turn', Float64Array.of(1, 0));
  add('marks', Float64Array.from([0, 1.5, 0, 0, 0.8, 0, 0.12, 1.2, -0.05, 0.56, 1.2, -0.05]), 3);

  // 줄자: 몸통은 팔을 뺀 삼각형, 다리는 왼쪽만
  const tape: number[] = [], ts = [0], lv: number[] = [], ls = [0];
  const heights: Record<string, number> = { bust: 1.13, waist: 1.0, hip: 0.87, thigh: 0.72, calf: 0.35, neck: 1.285 };
  for (const k of TAPES) {
    const y = heights[k];
    const leg = k === 'thigh' || k === 'calf';
    for (let t = 0; t < parts.body.length; t += 3) {
      const tri = parts.body.slice(t, t + 3);
      const ys = tri.map((v) => pos[v * 3 + 1]);
      if (Math.min(...ys) > y + 0.02 || Math.max(...ys) < y - 0.02) continue;
      if (tri.some((v) => Math.abs(pos[v * 3]) > 0.25 || (leg && pos[v * 3] < 0))) continue;
      tape.push(...tri);
    }
    ts.push(tape.length / 3);
    lv.push(0, y, 0);
    ls.push(lv.length / 3);
  }
  text('tape_name', TAPES);
  add('tape_triangle', Uint32Array.from(tape), 3);
  add('tape_triangle_start', Uint32Array.from(ts));
  add('tape_level', Float64Array.from(lv), 3);
  add('tape_level_start', Uint32Array.from(ls));
  add('tape_longest', Uint8Array.from(TAPES.map(() => 1)));
  add('colour_head', new Uint8Array(4));
  add('colour_parts', new Uint8Array(4));
  add('iris_box', Uint32Array.of(1024, 600, 1500, 1400, 500, 600, 1024, 1400), 4);
  add('iris_colour', Float64Array.of(86, 0.37, 0.74));

  // 파일로 묶기
  let size = 16 + tables.length * 64;
  const at = tables.map((t) => {
    size = Math.ceil(size / 8) * 8;
    const o = size;
    size += t.data.byteLength;
    return o;
  });
  const buf = new ArrayBuffer(size);
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  u8.set(new TextEncoder().encode('BODYGEN1'));
  dv.setUint32(12, tables.length, true);
  tables.forEach((t, i) => {
    const h = 16 + i * 64;
    u8.set(new TextEncoder().encode(t.name), h);
    dv.setUint32(h + 32, t.data instanceof Uint8Array ? 0 : t.data instanceof Uint32Array ? 1 : t.data instanceof Float32Array ? 2 : 3, true);
    dv.setUint32(h + 36, t.columns, true);
    dv.setBigUint64(h + 40, BigInt(t.data.length / t.columns), true);
    dv.setBigUint64(h + 48, BigInt(at[i]), true);
    u8.set(new Uint8Array(t.data.buffer, t.data.byteOffset, t.data.byteLength), at[i]);
  });
  dv.setUint32(8, crc32(u8, 12), true);
  return buf;
}

export const fakePicture = async (_png: Uint8Array, size: number): Promise<Picture> => ({ w: size, h: size, px: new Uint8Array(size * size * 3).fill(200) });
