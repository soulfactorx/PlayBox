// anime-body(https://github.com/aigamedev916/anime-body, Apache License 2.0, Copyright 2026 The anime-body authors)의
// Rust 코드를 TypeScript로 옮기고 공방에 맞게 바꾼 것이다. 라이선스 전문은 이 폴더의 LICENSE, 표시는 NOTICE.
// 공방의 설정(슬라이더)을 anime-body의 치수와 움직임으로 바꿔 몸·얼굴·표정을 만든다.
import { smooth as sm } from '../geom';
import { sv } from '../sculpt';
import type { AvatarSpec } from '../spec';
import type { Vec3 } from '../skeleton';
import type { Kit, Lids, Moves } from './convert';
import { Field } from './grid';
import { FACE_MOVEMENTS, fitRatios, MOVEMENTS, RATIO_RANGE, Solver, TAPES, type TapeName } from './solve';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const up = (v: number) => Math.max(0, v);

/** VRM 표정 → 섞을 표정들 */
const PRESETS: Record<string, Record<string, number>> = {
  blink: { blink: 1 },
  happy: { joy: 1, smile: 0.75, soft: 0.6 },
  angry: { glare: 1.25, frown: 1.25 },
  sad: { droop: 0.9, worry: 1 },
  surprised: { wide: 1, raise: 1, shrink: 0.25, o: 0.35 },
  aa: { a: 1 },
  ih: { i: 1 },
  ou: { u: 1 },
  ee: { e: 1 },
  oh: { o: 1 },
};

export interface GenResult {
  /** 뼈 길이를 바꾸기 전의 점 (Kit 차례) */
  pos: Float32Array;
  /** 뼈 자리 (Kit.bones 차례) */
  bones: Vec3[];
  /** 표정마다 움직이는 점과 옮겨 간 자리 */
  morphs: { name: string; idx: Uint32Array; to: Float32Array }[];
  /** 임의의 점이 움직인 자리 */
  at: (p: Vec3) => Vec3;
}

export class AnimeBody {
  readonly solver: Solver;
  private readonly partOf: Int8Array;
  private readonly glint: Float32Array;
  private readonly brow: { i: number; side: number; u: number; mid: number }[] = [];
  private readonly front: FrontMap;
  /** 양쪽 눈썹의 가운데와 반너비 */
  private browBox = { cx: 0, half: 1 };

  constructor(readonly kit: Kit) {
    this.solver = new Solver(kit.body, kit.breast, kit.tapes, kit.marks);
    this.partOf = new Int8Array(kit.count);
    kit.parts.forEach((p, k) => {
      for (let i = p.from * 3; i < p.to * 3; i++) this.partOf[kit.idx[i]] = k;
    });
    this.glint = this.centres('glint');
    this.front = new FrontMap(kit);
    this.initBrow();
  }

  part(name: string): number {
    return this.kit.parts.findIndex((p) => p.name === name);
  }

  /** 이어진 조각마다 가운데 자리 (반짝임을 제자리에서 키우려고) */
  private centres(name: string): Float32Array {
    const { kit } = this;
    const r = kit.parts[this.part(name)];
    const root = new Map<number, number>();
    const find = (a: number): number => {
      let p = root.get(a) ?? a;
      while (p !== (root.get(p) ?? p)) p = root.get(p) ?? p;
      root.set(a, p);
      return p;
    };
    for (let k = r.from * 3; k < r.to * 3; k += 3) {
      const [a, b, c] = [kit.idx[k], kit.idx[k + 1], kit.idx[k + 2]];
      root.set(find(b), find(a));
      root.set(find(c), find(a));
    }
    const sum = new Map<number, number[]>();
    for (const v of root.keys()) {
      const s = sum.get(find(v)) ?? [0, 0, 0];
      s[0] += kit.pos[v * 3];
      s[1] += kit.pos[v * 3 + 1];
      s[2]++;
      sum.set(find(v), s);
    }
    const out = new Float32Array(kit.count * 2);
    for (const v of root.keys()) {
      const s = sum.get(find(v))!;
      out[v * 2] = s[0] / s[2];
      out[v * 2 + 1] = s[1] / s[2];
    }
    return out;
  }

  private initBrow(): void {
    const { kit } = this;
    const k = this.part('brow');
    const vs: number[] = [];
    for (let i = 0; i < kit.count; i++) if (this.partOf[i] === k) vs.push(i);
    const xs = vs.map((i) => Math.abs(kit.pos[i * 3]));
    const lo = Math.min(...xs), hi = Math.max(...xs);
    this.browBox = { cx: (lo + hi) / 2, half: (hi - lo) / 2 };
    // 가운데 선: 자리마다 위아래 끝의 가운데
    const B = 12;
    const a = new Array(B).fill(Infinity), b = new Array(B).fill(-Infinity);
    const bin = (x: number) => clamp(Math.floor(((x - lo) / (hi - lo)) * B), 0, B - 1);
    vs.forEach((i, q) => {
      const c = bin(xs[q]);
      a[c] = Math.min(a[c], kit.pos[i * 3 + 1]);
      b[c] = Math.max(b[c], kit.pos[i * 3 + 1]);
    });
    const mids = a.map((v, c) => (Number.isFinite(v) ? (v + b[c]) / 2 : NaN));
    vs.forEach((i, q) => {
      const f = ((xs[q] - lo) / (hi - lo)) * B - 0.5;
      const c0 = clamp(Math.floor(f), 0, B - 1), c1 = Math.min(B - 1, c0 + 1);
      const m0 = Number.isNaN(mids[c0]) ? kit.pos[i * 3 + 1] : mids[c0], m1 = Number.isNaN(mids[c1]) ? m0 : mids[c1];
      this.brow.push({ i, side: Math.sign(kit.pos[i * 3]) || 1, u: (xs[q] - this.browBox.cx) / this.browBox.half, mid: lerp(m0, m1, clamp(f - c0, 0, 1)) });
    });
  }

  /** 설정 → 표준 몸과의 둘레 비율. scale(k)는 뼈 길이 바꾸기까지 끝났을 때 둘레가 몇 배가 되는지 */
  ratios(spec: AvatarSpec, scale: (k: TapeName) => number): number[] {
    const b = spec.body;
    const g = (k: string) => sv(b.sculpt, k);
    const m = clamp(b.masculine, 0, 1);
    const k = (clamp(b.build, 0.7, 1.4) - 1) / 0.25;
    const bust = clamp(b.bust, 0, 1) * (1 - m);
    const r: Record<TapeName, number> = {
      bust: (bust < 0.35 ? lerp(0.88, 1.03, bust / 0.35) : lerp(1.03, 1.21, (bust - 0.35) / 0.65)) + 0.05 * k + 0.05 * g('chestWidth') + 0.08 * m,
      waist: 1 + 0.1 * g('waist') + 0.06 * k + 0.1 * m,
      hip: 0.985 + 0.09 * g('hips') + 0.055 * k - 0.05 * m,
      thigh: 0.97 + 0.1 * g('thigh') + 0.055 * k - 0.02 * m,
      calf: 1 + 0.11 * g('calf') + 0.05 * k + 0.03 * m,
      neck: 1 + 0.1 * g('neckThick') + 0.03 * k + 0.12 * m,
    };
    // 직접 적은 치수(cm)가 있으면 그 값이 되게 거꾸로 계산한다
    TAPES.forEach((n, i) => {
      const cm = b.tape?.[n];
      if (typeof cm === 'number' && Number.isFinite(cm) && cm > 0) r[n] = cm / 100 / (this.solver.standard[i] * scale(n));
    });
    return fitRatios(TAPES.map((n) => r[n]));
  }

  build(spec: AvatarSpec, scale: (k: TapeName) => number): GenResult {
    const { kit } = this;
    const f = spec.face, b = spec.body;
    const fs = (k: string) => sv(f.sculpt, k);
    const bs = (k: string) => sv(b.sculpt, k);
    const m = clamp(b.masculine, 0, 1);
    const heavy = up((clamp(b.build, 0.7, 1.4) - 1) / 0.25);

    // ---------- 몸 ----------
    const amounts = this.solver.solve({ girths: this.ratios(spec, scale), shoulder: 1, leg: 1, arm: 1, fat: 0.3 * heavy });
    amounts[MOVEMENTS.indexOf('rib')] += 0.05 * bs('chestWidth') + 0.05 * m;
    const fields = [new Field(kit.body, amounts), new Field(kit.breast, amounts.slice(MOVEMENTS.length))];

    // ---------- 얼굴 ----------
    const style = STYLE[f.eyeStyle] ?? STYLE.round;
    const eyeScale = clamp(f.eyeSize, 0.6, 1.5) * lerp(1.2, 1.1, m);
    const size = clamp((eyeScale - 1) * 100, -10, 9);
    const warp = eyeScale / (1 + size / 100);
    const width = clamp(style.width + 11 * fs('eyeWidth'), -15 - size, 13 - size);
    const open = clamp(style.open + (clamp(f.eyeRound ?? 0.5, 0, 1) - 0.5) * 30 + 5 * fs('upperArch') - 9 * m, -28 - size, 20 - size);
    const iris = clamp((clamp(f.irisSize ?? 1, 0.75, 1.3) - 1) * 80, -18, Math.min(14, 14 + width));
    const tilt = ((clamp(style.tilt + clamp(f.eyeTilt ?? 0, -1, 1) * 5, -8, 6)) * Math.PI) / 180;
    const angle = Math.atan2(kit.turn[0] * Math.sin(tilt), Math.cos(tilt) + kit.turn[1] * Math.sin(tilt));
    const corner = clamp(style.corner + 4 * fs('outerCorner'), -5, 5);
    const smile = f.mouth === 'open' ? 0.5 : 0;
    const face: Record<(typeof FACE_MOVEMENTS)[number], number> = {
      face_width: (6 * fs('headWidth') + 1.5 * m) / 1000,
      jaw_width: clamp((clamp(f.jaw ?? 0.45, 0, 1) - 0.45) * 13 - 2 + 3 * m, -8, 6) / 1000,
      chin_length: clamp((clamp(f.faceLength ?? 0.45, 0, 1) - 0.45) * 10 - 1.2 + 1.5 * m, -5, 6) / 1000,
      chin_forward: (4 * fs('chinForward')) / 1000,
      nose_forward: clamp((clamp(f.nose ?? 1, 0, 1.6) - 1) * 4.5 - 1.6, -4, 3) / 1000,
      nose_length: clamp(3.5 * fs('noseLength'), -3, 4) / 1000,
      mouth_width: clamp((clamp(f.mouthSize ?? 1, 0.5, 1.6) - 1) * 16 - 1 + smile, -8, 8) / 1000,
      mouth_height: (4 * clamp(f.mouthHeight ?? 0, -1, 1)) / 1000,
      eye_spacing: clamp(((clamp(f.eyeGap, 0.8, 1.2) - 1) / 0.15) * 4.5, -4, 6) / 1000,
      eye_height: (5 * clamp(f.eyeHeight, -1, 1)) / 1000 - 0.0008,
      tilt: Math.sin(angle),
      tilt2: 1 - Math.cos(angle),
      fat: clamp((clamp(f.cheek ?? 0.35, 0, 1) - 0.35) * 1.3 + 0.08, -0.2, 1),
      eye_width: (size + width) / 100,
      eye_open: (size + open) / 100,
      eye_corner: corner / 1000,
      upper_lid: clamp(style.peak, -2, 2) / 1000,
      lower_lid: clamp(style.lower - 2 * fs('lowerArch'), -2, 3) / 1000,
    };
    fields.push(new Field(kit.face, FACE_MOVEMENTS.map((k) => face[k])));
    const tweak = new Tweaks(kit, spec, warp);

    // ---------- 표준 자세에서 미리 옮길 것: 눈동자 모양·시선, 입 모양, 눈썹 ----------
    const own = new Float32Array(kit.pos);
    const forms: Record<string, number> = {
      iris_tall: up(-open) / 28, iris_wide: up(-width) / 12, iris_slim: up(width) / 12, iris_big: up(iris) / 14, iris_little: up(-iris) / 18,
    };
    const mix = (src: Record<string, Moves>, w: Record<string, number>) => {
      for (const [k, v] of Object.entries(w)) {
        const e = src[k];
        if (!v || !e) continue;
        for (let i = 0; i < e.idx.length; i++) for (let c = 0; c < 3; c++) own[e.idx[i] * 3 + c] += v * e.move[i * 3 + c];
      }
    };
    mix(kit.forms, forms);
    const [pi, pg] = [this.part('iris'), this.part('glint')];
    const gx = fs('irisX') * 0.0026, gy = fs('irisY') * 0.0022;
    const shine = 1 + 0.5 * fs('highlight');
    const inIris: number[] = [];
    for (let i = kit.skin; i < kit.count; i++) {
      const p = this.partOf[i];
      if (p !== pi && p !== pg) continue;
      inIris.push(i);
      const s = Math.sign(kit.pos[i * 3]) || 1;
      if (p === pg) {
        own[i * 3] += (kit.pos[i * 3] - this.glint[i * 2]) * (shine - 1);
        own[i * 3 + 1] += (kit.pos[i * 3 + 1] - this.glint[i * 2 + 1]) * (shine - 1);
      }
      own[i * 3] += s * gx;
      own[i * 3 + 1] += gy;
      const [x0, y0] = [kit.pos[i * 3], kit.pos[i * 3 + 1]];
      const [x1, y1] = [own[i * 3], own[i * 3 + 1]];
      if (x0 !== x1 || y0 !== y1) own[i * 3 + 2] = kit.pos[i * 3 + 2] + deep(kit.lids, x1, y1, 0) - deep(kit.lids, x0, y0, 0);
      else own[i * 3 + 2] = kit.pos[i * 3 + 2];
    }
    const opn = 1 + 0.45 * fs('mouthOpen');
    const mouths: Record<string, Record<string, number>> = {
      smile: {}, flat: {}, cat: {}, small: { u: 0.35, o: 0.12 * opn }, open: { smile: 0.55 * opn, a: 0.3 * opn },
    };
    const mouth = mouths[f.mouth] ?? {};
    mix(kit.expressions, mouth);
    this.placeBrow(own, spec);

    const T = [0, 0, 0];
    const map = (x: number, y: number, z: number, out: { [k: number]: number }, o: number) => {
      T[0] = 0; T[1] = 0; T[2] = 0;
      for (const g of fields) g.add(x, y, z, T);
      tweak.add(x, y, z, T);
      out[o] = x + T[0];
      out[o + 1] = y + T[1];
      out[o + 2] = z + T[2];
    };
    const pos = new Float32Array(kit.count * 3);
    for (let i = 0; i < kit.count; i++) map(own[i * 3], own[i * 3 + 1], own[i * 3 + 2], pos, i * 3);
    const at = (p: Vec3): Vec3 => {
      const o: Vec3 = [0, 0, 0];
      map(p[0], p[1], p[2], o, 0);
      return o;
    };
    const bones = kit.bones.map((_, k) => at([kit.place[k * 3], kit.place[k * 3 + 1], kit.place[k * 3 + 2]]));

    // ---------- 표정: 옮겨 간 자리도 같은 움직임을 지나게 한다 ----------
    const joyArc = Math.min(0.62, 0.022 * up(-open) + 0.09 * up(corner));
    const irisSet = new Uint8Array(kit.count);
    for (const i of inIris) irisSet[i] = 1;
    const D = new Float32Array(kit.count * 3);
    const morphs: GenResult['morphs'] = [];
    for (const [name, mixOf] of Object.entries(PRESETS)) {
      const touched: number[] = [];
      const seen = new Uint8Array(kit.count);
      let eye = 0;
      const addMove = (e: Moves | undefined, w: number) => {
        if (!e || !w) return;
        for (let i = 0; i < e.idx.length; i++) {
          const v = e.idx[i];
          if (!seen[v]) {
            seen[v] = 1;
            touched.push(v);
            D[v * 3] = D[v * 3 + 1] = D[v * 3 + 2] = 0;
          }
          for (let c = 0; c < 3; c++) D[v * 3 + c] += w * e.move[i * 3 + c];
        }
      };
      const mouthMix = ['a', 'i', 'u', 'e', 'o', 'smile'];
      const opens = mouthMix.some((k) => mixOf[k]);
      for (const [k, w] of Object.entries(mixOf)) {
        addMove(kit.expressions[k], w);
        if (k === 'joy') addMove(kit.forms.joy_arc, joyArc * w);
        const t = kit.lids.names.indexOf(k);
        if (t > 0) eye = t;
      }
      // 이미 벌린 입에서 시작하면 그만큼 되돌리고 벌린다
      if (opens) for (const [k, w] of Object.entries(mouth)) addMove(kit.expressions[k], -w * (name === 'happy' ? 0.5 : 0.85));
      const idx = Uint32Array.from(touched.sort((p, q) => p - q));
      const to = new Float32Array(idx.length * 3);
      idx.forEach((v, i) => {
        const x = own[v * 3] + D[v * 3], y = own[v * 3 + 1] + D[v * 3 + 1];
        let z = own[v * 3 + 2] + D[v * 3 + 2];
        // 제자리가 아닌 눈동자는 눈꺼풀 뒤로 들어가는 깊이를 새 자리에서 다시 찾는다
        if (irisSet[v] && eye && (own[v * 3] !== kit.pos[v * 3] || own[v * 3 + 1] !== kit.pos[v * 3 + 1])) z = kit.pos[v * 3 + 2] - deep(kit.lids, kit.pos[v * 3], kit.pos[v * 3 + 1], 0) + deep(kit.lids, x, y, eye);
        map(x, y, z, to, i * 3);
      });
      morphs.push({ name, idx, to });
    }
    return { pos, bones, morphs, at };
  }

  private placeBrow(own: Float32Array, spec: AvatarSpec): void {
    const f = spec.face;
    const g = (k: string) => sv(f.sculpt, k);
    const s = { soft: [0, 0, 1], straight: [0, -0.0028, 1.05], angry: [-0.0045, -0.001, 1.05], worried: [0.004, 0, 0.95], thick: [0, 0, 1.7] }[f.brow] ?? [0, 0, 1];
    const dy = clamp(f.browHeight ?? 0, -1, 1) * 0.0055 - 0.0005;
    const inner = s[0] + g('browAngle') * 0.0045; // 안쪽 끝을 올리는 양
    const arch = s[1] + g('browArch') * 0.0028;
    const thick = s[2] * clamp(f.browThick ?? 1, 0.5, 2) * lerp(1.15, 1.5, clamp(spec.body.masculine, 0, 1));
    const len = 1 + 0.2 * g('browLength');
    const gap = g('browGap') * 0.004;
    const { cx, half } = this.browBox;
    const P = this.kit.pos;
    for (const b of this.brow) {
      const x = b.side * (cx + b.u * half * len + gap);
      const y = b.mid + (P[b.i * 3 + 1] - b.mid) * thick + dy + inner * (0.45 - b.u * 0.55) + arch * (1 - b.u * b.u);
      own[b.i * 3 + 2] = P[b.i * 3 + 2] + this.front.z(x, y) - this.front.z(P[b.i * 3], P[b.i * 3 + 1]);
      own[b.i * 3] = x;
      own[b.i * 3 + 1] = y;
    }
  }
}

interface EyeStyle {
  width: number;
  open: number;
  /** 도 */
  tilt: number;
  /** mm */
  corner: number;
  peak: number;
  lower: number;
}
const STYLE: Record<AvatarSpec['face']['eyeStyle'], EyeStyle> = {
  round: { width: 0, open: 7, tilt: 0, corner: 0, peak: 0, lower: 0 },
  sharp: { width: 4, open: -15, tilt: 3.5, corner: 2.5, peak: 0.8, lower: 1.4 },
  droopy: { width: 2, open: 1, tilt: -7, corner: -4.5, peak: -0.8, lower: -0.6 },
  cat: { width: 3, open: -3, tilt: 6, corner: 5, peak: 1.6, lower: 0.8 },
  sleepy: { width: 2, open: -26, tilt: -1.5, corner: -0.5, peak: 0, lower: 0 },
};

/** 눈동자·흰자의 깊이: 앞에서 본 자리마다 눈꺼풀 뒤로 들어간 만큼 (m) */
export function deep(l: Lids, x: number, y: number, table: number): number {
  const place = (v: number, k: number) => clamp((1000 * (v - l.zero[k]) - l.start[k]) / l.step, 0, l.size[k] - 1.001);
  const a = place(Math.abs(x), 0), b = place(y, 1);
  const i = a | 0, j = b | 0;
  const u = a - i, v = b - j;
  const look = (t: number) => {
    const at = (p: number, q: number) => l.deep[(t * l.size[0] + p) * l.size[1] + q];
    return (at(i, j) * (1 - v) + at(i, j + 1) * v) * (1 - u) + (at(i + 1, j) * (1 - v) + at(i + 1, j + 1) * v) * u;
  };
  return (look(0) + (table ? look(table) : 0)) / 1000;
}

/** 표준 얼굴의 앞면 높이 (눈썹을 옮길 때 이마를 따라가게) */
class FrontMap {
  private readonly n = 96;
  private readonly g: Float32Array;
  private readonly x0: number;
  private readonly y0: number;
  private readonly s: number;
  constructor(kit: Kit) {
    const n = this.n;
    const R = kit.land.skullR[0];
    this.x0 = -R;
    this.y0 = kit.land.eye[1] - 0.01;
    this.s = (2 * R) / (n - 1);
    const g = (this.g = new Float32Array(n * n).fill(-1));
    const P = kit.pos, I = kit.idx;
    const r = kit.parts[0];
    for (let t = r.from * 3; t < r.to * 3; t += 3) {
      const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
      if (P[a + 1] < this.y0 || P[a + 2] < 0) continue;
      const q = [a, b, c].map((v) => [(P[v] - this.x0) / this.s, (P[v + 1] - this.y0) / this.s, P[v + 2]]);
      const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
      if (area <= 1e-9) continue;
      const lo = (k: number) => Math.max(0, Math.floor(Math.min(q[0][k], q[1][k], q[2][k])));
      const hi = (k: number) => Math.min(n - 1, Math.ceil(Math.max(q[0][k], q[1][k], q[2][k])));
      for (let y = lo(1); y <= hi(1); y++) for (let x = lo(0); x <= hi(0); x++) {
        const w0 = ((q[1][0] - x) * (q[2][1] - y) - (q[1][1] - y) * (q[2][0] - x)) / area;
        const w1 = ((q[2][0] - x) * (q[0][1] - y) - (q[2][1] - y) * (q[0][0] - x)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-3 || w1 < -1e-3 || w2 < -1e-3) continue;
        g[y * n + x] = Math.max(g[y * n + x], w0 * q[0][2] + w1 * q[1][2] + w2 * q[2][2]);
      }
    }
  }
  z(x: number, y: number): number {
    const n = this.n;
    const a = clamp((x - this.x0) / this.s, 0, n - 1.001), b = clamp((y - this.y0) / this.s, 0, n - 1.001);
    const i = a | 0, j = b | 0;
    const at = (p: number, q: number) => this.g[q * n + p];
    return lerp(lerp(at(i, j), at(i + 1, j), a - i), lerp(at(i, j + 1), at(i + 1, j + 1), a - i), b - j);
  }
}

/** anime-body에 없는 조정(이마, 관자놀이, 귀, 팔뚝 등): 자리마다 부드러운 식으로 더 움직인다 */
class Tweaks {
  private readonly ops: ((x: number, y: number, z: number, o: number[]) => void)[] = [];
  private readonly neckY: number;
  private readonly bodyOps: ((x: number, y: number, z: number, o: number[]) => void)[] = [];

  constructor(kit: Kit, spec: AvatarSpec, eyeWarp: number) {
    const L = kit.land;
    const f = spec.face;
    const g = (k: string) => sv(f.sculpt, k);
    const h = (k: string) => sv(spec.body.sculpt, k);
    const m = clamp(spec.body.masculine, 0, 1);
    this.neckY = L.chin[1] - 0.03;
    const H = L.top - L.chin[1];
    const [, cy, cz] = L.skullC;
    const zf = L.eye[2];
    const bump = (c: Vec3, r: Vec3) => (x: number, y: number, z: number) => {
      const t = Math.hypot((x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]);
      const w = up(1 - t);
      return w * w * (3 - 2 * w);
    };
    const op = (v: number, fn: (x: number, y: number, z: number, o: number[]) => void) => {
      if (Math.abs(v) > 1e-4) this.ops.push(fn);
    };
    const sg = (x: number) => (x < 0 ? -1 : 1);

    // 눈 크기: 눈 둘레를 통째로 부드럽게 키운다
    op(eyeWarp - 1, (x, y, z, o) => {
      if (z < zf - 0.06) return;
      const s = sg(x);
      const dx = Math.abs(x) - L.eye[0], dy = y - L.eye[1];
      const w = 1 - sm(0.8, 1.55, Math.hypot(dx / 0.03, dy / 0.026));
      o[0] += s * dx * (eyeWarp - 1) * w;
      o[1] += dy * (eyeWarp - 1) * w;
    });
    // 눈머리 높이
    const ic = g('innerCorner');
    op(ic, (x, y, z, o) => {
      if (z < zf - 0.05) return;
      o[1] += ic * 0.0028 * (1 - sm(0.3, 1, Math.hypot((Math.abs(x) - (L.eye[0] - L.eyeHalf)) / 0.016, (y - L.eye[1]) / 0.02)));
    });
    // 속눈썹 길이: 눈 둘레 바깥으로 나온 끝만 (부분별 처리가 필요 없게 얼굴 앞으로 나온 것만)
    // 얼굴형
    const fh = g('foreheadHeight');
    op(fh, (_x, y, _z, o) => void (o[1] += 0.1 * fh * up(y - (L.eye[1] + 0.03))));
    const fw = g('foreheadWidth');
    const bw = bump([0, L.eye[1] + 0.06, 0.03], [0.11, 0.05, 0.1]);
    op(fw, (x, y, z, o) => void (o[0] += 0.12 * fw * x * bw(x, y, z)));
    const fr = g('foreheadRound');
    const br = bump([0, L.eye[1] + 0.055, zf + 0.005], [0.06, 0.045, 0.05]);
    op(fr, (x, y, z, o) => void (o[2] += 0.008 * fr * br(x, y, z)));
    const mirror = (c: Vec3, r: Vec3) => {
      const q = bump(c, r);
      return (x: number, y: number, z: number) => q(Math.abs(x), y, z);
    };
    const tw = g('templeWidth');
    const bt = mirror([0.077, L.eye[1] + 0.028, 0.045], [0.03, 0.034, 0.045]);
    op(tw, (x, y, z, o) => void (o[0] += sg(x) * 0.006 * tw * bt(x, y, z)));
    const cw = g('cheekboneWidth'), ch = g('cheekboneHeight');
    const bc = mirror([0.066, L.eye[1] - 0.026, 0.055], [0.032, 0.026, 0.045]);
    op(Math.abs(cw) + Math.abs(ch), (x, y, z, o) => {
      const w = bc(x, y, z);
      o[0] += sg(x) * 0.006 * cw * w;
      o[1] += 0.005 * ch * w;
    });
    const ja = g('jawAngle') + 0.35 * m;
    const bj = mirror([0.058, L.mouth[1] - 0.008, 0.02], [0.045, 0.036, 0.07]);
    op(ja, (x, y, z, o) => {
      const w = bj(x, y, z);
      o[0] += sg(x) * 0.0055 * ja * w;
      o[1] -= 0.0015 * ja * w;
    });
    const jh = g('jawHeight');
    const bh = mirror([0.046, L.mouth[1] - 0.012, 0.04], [0.045, 0.03, 0.07]);
    op(jh, (x, y, z, o) => void (o[1] += 0.006 * jh * bh(x, y, z)));
    // 턱 끝: 뾰족하게(chin) ↔ 넓게(chinWidth)
    const cwid = 0.32 * g('chinWidth') - (clamp(f.chin ?? 0.6, 0, 1) - 0.6) * 0.5 + 0.12 * m;
    const bk = bump([0, L.chin[1] + 0.004, L.chin[2]], [0.036, 0.026, 0.045]);
    op(cwid, (x, y, z, o) => void (o[0] += cwid * x * bk(x, y, z)));
    const fd = g('faceDepth');
    op(fd, (_x, y, z, o) => {
      const w = sm(zf - 0.07, zf, z) * sm(L.chin[1] - 0.01, L.chin[1] + 0.03, y) * (1 - sm(L.eye[1], L.eye[1] + 0.08, y));
      o[2] += 0.16 * fd * (z - (zf - 0.03)) * w;
    });
    // 코
    const nt = g('noseTip');
    const N = L.noseTip;
    const bn = bump(N, [0.014, 0.013, 0.02]);
    op(nt, (x, y, z, o) => {
      const w = 0.4 * nt * bn(x, y, z);
      o[0] += x * w;
      o[1] += (y - N[1]) * w;
      o[2] += (z - N[2] + 0.004) * w;
    });
    const nw = g('noseWidth');
    const bnw = bump([0, N[1], N[2] - 0.006], [0.022, 0.02, 0.03]);
    op(nw, (x, y, z, o) => void (o[0] += 0.4 * nw * x * bnw(x, y, z)));
    const ny = g('noseY');
    const bny = bump([0, N[1] + 0.003, N[2] - 0.005], [0.022, 0.027, 0.035]);
    op(ny, (x, y, z, o) => void (o[1] += 0.0055 * ny * bny(x, y, z)));
    // 입: 꼬리, 기울기, 고양이 입, 무표정
    const M = L.mouth;
    const corner = 0.0026 * g('mouthCorner') + (f.mouth === 'flat' ? -0.0022 : f.mouth === 'smile' ? 0.0009 : 0);
    const skew = g('mouthX') * 0.0022;
    const cat = f.mouth === 'cat' ? 0.0026 : 0;
    const hw = 0.021;
    op(Math.abs(corner) + Math.abs(skew) + cat, (x, y, z, o) => {
      if (z < M[2] - 0.045) return;
      const u = x / hw;
      const w = 1 - sm(0.55, 1.6, Math.hypot(x / 0.028, (y - M[1]) / 0.017));
      if (w <= 0) return;
      const c = Math.min(1, u * u);
      o[1] += w * (corner * c + skew * clamp(u, -1.2, 1.2) + (cat ? cat * (Math.cos(clamp(u, -1, 1) * Math.PI * 2) * 0.75 + 0.35 * c) : 0));
    });
    // 귀
    const E = L.ear;
    const er: Vec3 = [0.03, 0.036, 0.036];
    const ec: Vec3 = [E[0], E[1] + 0.002, E[2] + 0.004];
    const be = mirror(ec, er);
    const ear = (x: number, y: number, z: number) => clamp(be(x, y, z) * 2.2, 0, 1) * sm(E[0] - 0.013, E[0] - 0.004, Math.abs(x));
    const es = g('earSize'), eh = g('earHeight'), ep = g('earPointy'), ea = g('earAngle');
    op(Math.abs(es) + Math.abs(eh) + ep + Math.abs(ea), (x, y, z, o) => {
      const w = ear(x, y, z);
      if (w <= 0) return;
      const s = sg(x);
      const rx = s * (E[0] - 0.01);
      o[0] += (x - rx) * 0.35 * es * w + s * 0.5 * ea * up(ec[2] + 0.004 - z) * w;
      o[1] += (y - ec[1]) * 0.35 * es * w + 0.012 * eh * w;
      o[2] += (z - ec[2]) * 0.35 * es * w;
      const t = clamp((y - ec[1] + 0.004) / 0.03, 0, 1) ** 2 * w * ep;
      o[0] += s * 0.014 * t;
      o[1] += 0.036 * t;
      o[2] -= 0.014 * t;
    });
    void cy; void cz; void H;

    // ---------- 몸 ----------
    const bone = (n: string): Vec3 => {
      const k = kit.bones.findIndex((b) => b.name === n);
      return [kit.place[k * 3], kit.place[k * 3 + 1], kit.place[k * 3 + 2]];
    };
    const [ua, la, hd] = [bone('leftUpperArm'), bone('leftLowerArm'), bone('leftHand')];
    const kUp = 0.2 * h('upperArm') + 0.1 * m, kLo = 0.2 * h('forearm') + 0.08 * m;
    if (Math.abs(kUp) + Math.abs(kLo) > 1e-4) this.bodyOps.push((x, y, z, o) => {
      const X = Math.abs(x);
      if (X < ua[0]) return;
      const t = X < la[0] ? (X - ua[0]) / (la[0] - ua[0]) : (X - la[0]) / (hd[0] - la[0]);
      const [a, b] = X < la[0] ? [ua, la] : [la, hd];
      if (t > 1.05) return;
      const e = sm(la[0] - 0.05, la[0] + 0.05, X);
      const k = kUp * (1 - e) * sm(ua[0], ua[0] + 0.07, X) + kLo * e * (1 - sm(hd[0] - 0.05, hd[0], X));
      o[1] += (y - lerp(a[1], b[1], t)) * k;
      o[2] += (z - lerp(a[2], b[2], t)) * k;
    });
    const [ul, ll, ft] = [bone('leftUpperLeg'), bone('leftLowerLeg'), bone('leftFoot')];
    const kn = 0.15 * h('knee'), an = 0.2 * h('ankle');
    if (Math.abs(kn) + Math.abs(an) > 1e-4) this.bodyOps.push((x, y, z, o) => {
      if (y > ll[1] + 0.12 || y < 0.03) return;
      const [a, b] = y > ll[1] ? [ul, ll] : [ll, ft];
      const t = clamp((y - a[1]) / (b[1] - a[1]), 0, 1);
      const k = kn * Math.exp(-(((y - ll[1]) / 0.055) ** 2)) + an * Math.exp(-(((y - ft[1] - 0.025) / 0.04) ** 2));
      o[0] += (x - sg(x) * lerp(a[0], b[0], t)) * k;
      o[2] += (z - lerp(a[2], b[2], t)) * k;
    });
  }

  add(x: number, y: number, z: number, o: number[]): void {
    const list = y > this.neckY ? this.ops : this.bodyOps;
    for (const f of list) f(x, y, z, o);
  }
}

export { RATIO_RANGE, TAPES, type TapeName };
