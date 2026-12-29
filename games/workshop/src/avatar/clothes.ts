// 옷: 기본 몸에서 본떠(garment.ts) 만든 상의·하의·양말·신발. 치마만 몸 둘레를 재서 주름을 직접 짠다.
import { boneIndex as bi, type Skeleton, type Vec3 } from './skeleton';
import { add, blend, clamp, cross, frames, lerp, MeshData, mul, norm, normWeights, smooth, sweep, type Weights } from './geom';
import { buildAccessories, type OutfitResult } from './outfit';
import type { AvatarSpec } from './spec';
import type { Shaped } from './shape';
import { Tailor, type Field, type FitOptions } from './garment';
import { darken, hexToRgb, lighten, mix, type MaterialDef } from './materials';
import type { ExtraBone, Rig, SpringChain } from './rig';

/** 옷이 덮어서 지워도 되는 몸: 모든 선보다 margin만큼 안쪽 */
interface Cover {
  fields: Field[];
  margin: number;
}

export interface ClothesResult extends OutfitResult {
  /** 옷 속에 완전히 가려진 몸 자리인지 */
  hidden: (p: Vec3) => boolean;
}

const lum = (hex: string): number => {
  const [r, g, b] = hexToRgb(hex);
  return 0.3 * r + 0.59 * g + 0.11 * b;
};

/** 높이와 방향마다 몸 둘레 반지름을 잰 표 */
class Girth {
  readonly nt = 64;
  readonly ny = 48;
  private r: Float32Array;
  constructor(pos: Float32Array, readonly y0: number, readonly y1: number, readonly cz: (y: number) => number, use: (x: number, y: number) => boolean) {
    const { nt, ny } = this;
    const r = (this.r = new Float32Array(nt * ny));
    for (let i = 0; i < pos.length; i += 3) {
      const y = pos[i + 1];
      if (y < y0 - 0.02 || y > y1 + 0.02 || !use(pos[i], y)) continue;
      const z = pos[i + 2] - cz(y);
      const a = ((Math.atan2(pos[i], z) / (Math.PI * 2) + 1) % 1) * nt;
      const v = Math.hypot(pos[i], z);
      const iy = Math.round(((y - y0) / (y1 - y0)) * (ny - 1));
      for (let dy = -1; dy <= 1; dy++) for (let da = 0; da <= 1; da++) {
        const yy = iy + dy;
        if (yy < 0 || yy >= ny) continue;
        const k = yy * nt + ((Math.floor(a) + da) % nt);
        if (v > r[k]) r[k] = v;
      }
    }
    // 빈칸 메우기 + 방향으로 고르기
    for (let y = 0; y < ny; y++) {
      for (let pass = 0; pass < nt; pass++) {
        let empty = 0;
        for (let t = 0; t < nt; t++) if (!r[y * nt + t]) {
          const l = r[y * nt + ((t + nt - 1) % nt)], q = r[y * nt + ((t + 1) % nt)];
          if (l || q) r[y * nt + t] = Math.max(l, q) * 0.98;
          else empty++;
        }
        if (!empty) break;
      }
    }
  }
  /** 볼록한 껍질처럼: 양다리 사이처럼 움푹한 곳을 메운다 */
  hull(): this {
    const { nt, ny, r } = this;
    for (let y = 0; y < ny; y++) {
      const row = r.slice(y * nt, y * nt + nt);
      const X = Array.from(row, (v, t) => [Math.sin((t / nt) * Math.PI * 2) * v, Math.cos((t / nt) * Math.PI * 2) * v]);
      const sup = Float64Array.from({ length: nt }, (_, t) => {
        const a = (t / nt) * Math.PI * 2, sa = Math.sin(a), ca = Math.cos(a);
        let s = 0;
        for (const p of X) s = Math.max(s, p[0] * sa + p[1] * ca);
        return s;
      });
      for (let t = 0; t < nt; t++) {
        // 방향 t에서 껍질까지의 거리 = min over n of support(n)/cos
        let best = Infinity;
        for (let k = -12; k <= 12; k++) {
          best = Math.min(best, sup[(t + k + nt) % nt] / Math.cos((k / nt) * Math.PI * 2));
        }
        r[y * nt + t] = Math.max(row[t], best);
      }
      for (let p = 0; p < 3; p++) {
        const q = r.slice(y * nt, y * nt + nt);
        for (let t = 0; t < nt; t++) r[y * nt + t] = Math.max(q[t], q[(t + nt - 1) % nt] * 0.3 + q[t] * 0.4 + q[(t + 1) % nt] * 0.3);
      }
    }
    // 높이 방향으로도 고르기
    for (let p = 0; p < 3; p++) for (let t = 0; t < nt; t++) for (let y = 1; y + 1 < ny; y++) r[y * nt + t] = Math.max(r[y * nt + t], (r[(y - 1) * nt + t] + r[(y + 1) * nt + t]) / 2);
    return this;
  }
  /** 위에서 아래로 늘어뜨리기: 아래로 갈수록 slope만큼만 좁아질 수 있다 */
  hang(slope: number, top = Infinity): this {
    const { nt, ny, r } = this;
    const dy = (this.y1 - this.y0) / (ny - 1);
    for (let y = ny - 2; y >= 0; y--) {
      if (this.y0 + y * dy > top) continue;
      for (let t = 0; t < nt; t++) r[y * nt + t] = Math.max(r[y * nt + t], r[(y + 1) * nt + t] - slope * dy);
    }
    return this;
  }
  at(a: number, y: number): number {
    const { nt, ny, r } = this;
    const ft = (((a / (Math.PI * 2)) % 1) + 1) % 1 * nt;
    const fy = clamp((y - this.y0) / (this.y1 - this.y0), 0, 1) * (ny - 1);
    const t0 = Math.floor(ft) % nt, t1 = (t0 + 1) % nt, u = ft - Math.floor(ft);
    const y0 = Math.min(ny - 1, Math.floor(fy)), y1 = Math.min(ny - 1, y0 + 1), v = fy - y0;
    return lerp(lerp(r[y0 * nt + t0], r[y0 * nt + t1], u), lerp(r[y1 * nt + t0], r[y1 * nt + t1], u), v);
  }
}

/** 높이와 방향마다, 그 자리 몸이 정해진 뼈들을 따라가는 정도 (0..1) */
class Share {
  private v: Float32Array;
  private readonly nt = 32;
  private readonly ny = 28;
  constructor(sh: Shaped, readonly y0: number, readonly y1: number, readonly cz: (y: number) => number, bones: Set<number>, use: (x: number) => boolean) {
    const { nt, ny } = this;
    const s = new Float32Array(nt * ny), c = new Float32Array(nt * ny);
    for (let i = 0; i * 3 < sh.pos.length; i++) {
      const x = sh.pos[i * 3], y = sh.pos[i * 3 + 1];
      const iy = Math.round(((y - y0) / (y1 - y0)) * (ny - 1));
      if (iy < 0 || iy >= ny || !use(x)) continue;
      const z = sh.pos[i * 3 + 2] - cz(y);
      const t = Math.floor(((Math.atan2(x, z) / (Math.PI * 2) + 1) % 1) * nt) % nt;
      const w = Math.hypot(x, z) ** 2; // 겉쪽 꼭짓점을 더 믿는다
      let b = 0;
      for (let k = 0; k < 4; k++) if (bones.has(sh.joints[i * 4 + k])) b += sh.weights[i * 4 + k];
      s[iy * nt + t] += b * w;
      c[iy * nt + t] += w;
    }
    const v = (this.v = new Float32Array(nt * ny));
    for (let y = 0; y < ny; y++) for (let t = 0; t < nt; t++) {
      let a = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dt = -1; dt <= 1; dt++) {
        const yy = y + dy;
        if (yy < 0 || yy >= ny) continue;
        const k = yy * nt + ((t + dt + nt) % nt);
        a += s[k]; n += c[k];
      }
      v[y * nt + t] = n ? a / n : 0;
    }
  }
  at(a: number, y: number): number {
    const { nt, ny, v } = this;
    const ft = (((a / (Math.PI * 2)) % 1) + 1) % 1 * nt - 0.5;
    const fy = clamp((y - this.y0) / (this.y1 - this.y0), 0, 1) * (ny - 1);
    const t0 = (Math.floor(ft) + nt) % nt, t1 = (t0 + 1) % nt, u = ft - Math.floor(ft);
    const y0 = Math.min(ny - 1, Math.floor(fy)), y1 = Math.min(ny - 1, y0 + 1), w = fy - y0;
    return lerp(lerp(v[y0 * nt + t0], v[y0 * nt + t1], u), lerp(v[y1 * nt + t0], v[y1 * nt + t1], u), w);
  }
}

const curve = (pts: [number, number][], x: number): number => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], smooth(pts[i - 1][0], pts[i][0], x));
  return pts[pts.length - 1][1];
};

/** 옷 한 벌 (소품 빼고)을 만든 결과와, 만들면서 더한 뼈 */
interface Core extends ClothesResult {
  extra: ExtraBone[];
  springs: SpringChain[];
  fits: Float32Array[];
}
const coreCache = new Map<string, Core>();

/** 옷에 영향을 주는 몸(턱 아래)과 옷 설정이 같으면 같은 열쇠 */
function coreKey(sh: Shaped, spec: AvatarSpec, rig: Rig | null): string {
  const d = sh.sk.d;
  const bits = new Uint32Array(sh.pos.buffer, sh.pos.byteOffset, sh.pos.length);
  let h = 2166136261;
  for (let i = 0; i < sh.pos.length; i += 3) {
    if (sh.pos[i + 1] > d.chinY) continue;
    h = Math.imul(h ^ bits[i], 16777619);
    h = Math.imul(h ^ bits[i + 1], 16777619);
    h = Math.imul(h ^ bits[i + 2], 16777619);
  }
  const o = spec.outfit;
  // 모양을 정하는 것만 (색은 뺀다)
  return [h, d.chinY, rig?.extra.length ?? -1, o.top, o.bottom, o.legwear, o.shoes, o.neck].join('|');
}

/** 옷과 소품. 얼굴이나 머리카락만 바꿀 때는 앞서 만든 옷을 그대로 쓴다 */
export function buildClothes(sh: Shaped, spec: AvatarSpec, rig: Rig | null): ClothesResult {
  const key = coreKey(sh, spec, rig);
  let core = coreCache.get(key);
  let materials = core?.materials;
  if (core) {
    // 모양은 그대로, 재질 색만 다시 정한다
    materials = buildCore(sh, spec, null, core.fits).materials;
    rig?.extra.push(...core.extra);
    rig?.springs.push(...core.springs);
  } else {
    const e0 = rig?.extra.length ?? 0, s0 = rig?.springs.length ?? 0;
    core = { ...buildCore(sh, spec, rig), extra: rig?.extra.slice(e0) ?? [], springs: rig?.springs.slice(s0) ?? [] };
    if (coreCache.size >= 6) coreCache.delete(coreCache.keys().next().value!);
    materials = core.materials;
    coreCache.set(key, core);
  }
  const mats: Record<string, MaterialDef> = { ...materials };
  const meshes = new Map<string, MeshData>();
  buildAccessories(sh.sk, spec.outfit.neck === 'none' ? spec : { ...spec, outfit: { ...spec.outfit, neck: 'none' } }, (k, color, outline = 0.0014) => {
    mats[k] ??= { color, outline, rim: 0.5 };
    let m = meshes.get(k);
    if (!m) meshes.set(k, (m = new MeshData(`cloth_${k}`, k)));
    return m;
  });
  const acc = [...meshes.values()].filter((m) => m.triCount > 0);
  for (const m of acc) m.computeNormals();
  return { meshes: [...core.meshes, ...acc], materials: mats, hidden: core.hidden };
}

function buildCore(sh: Shaped, spec: AvatarSpec, rig: Rig | null, replay?: Float32Array[]): ClothesResult & { fits: Float32Array[] } {
  const o = spec.outfit;
  const sk: Skeleton = sh.sk;
  const d = sk.d;
  const ws = d.ws;
  const T = new Tailor(sh, replay);
  const meshes = new Map<string, MeshData>();
  const mats: Record<string, MaterialDef> = {};
  const covers: Cover[] = [];
  const M = (key: string, color: string, outline = 0.0014, more: Partial<MaterialDef> = {}): MeshData => {
    mats[key] ??= { color, outline, rim: 0.5, ...more };
    let m = meshes.get(key);
    if (!m) {
      m = new MeshData(`cloth_${key}`, key);
      meshes.set(key, m);
    }
    return m;
  };
  /** 몸에서 가장 가까운 꼭짓점의 가중치 (몸에 붙는 장식용) */
  const nearW = (p: Vec3): Weights => {
    let b = 0, bd = Infinity;
    for (let i = 0; i < T.n; i++) {
      const q = (sh.pos[i * 3] - p[0]) ** 2 + (sh.pos[i * 3 + 1] - p[1]) ** 2 + (sh.pos[i * 3 + 2] - p[2]) ** 2;
      if (q < bd) { bd = q; b = i; }
    }
    return [0, 1, 2, 3].map((k) => [sh.joints[b * 4 + k], sh.weights[b * 4 + k]] as [number, number]);
  };

  // ---------- 자리 ----------
  const ua = Math.abs(sk.pos.leftUpperArm[0]);
  const la = Math.abs(sk.pos.leftLowerArm[0]);
  const hd = Math.abs(sk.pos.leftHand[0]);
  const zn = d.neckZ ?? sk.pos.neck[2];
  const knee = sk.pos.leftLowerLeg[1];
  const ankle = sk.pos.leftFoot[1];
  const hipJ = sk.pos.leftUpperLeg[1];
  const nk = d.neckY;
  const waist = d.waistY;
  const skirted = o.bottom !== 'shorts' && o.bottom !== 'pants';
  const cz = (y: number) => lerp(sk.pos.hips[2], sk.pos.chest[2], clamp((y - sk.pos.hips[1]) / (sk.pos.chest[1] - sk.pos.hips[1]), 0, 1)) + 0.012 * ws;
  const armAxis = (ax: number): [number, number] => {
    const a = sk.pos.leftUpperArm, b = sk.pos.leftLowerArm, c = sk.pos.leftHand;
    const t1 = clamp((ax - a[0]) / (b[0] - a[0]), 0, 1), t2 = clamp((ax - b[0]) / (c[0] - b[0]), 0, 1);
    return ax < b[0] ? [lerp(a[1], b[1], t1), lerp(a[2], b[2], t1)] : [lerp(b[1], c[1], t2), lerp(b[2], c[2], t2)];
  };

  /** 허리 둘레만 촘촘히 잰 표 (치마 허리와 허리띠가 같이 쓴다) */
  let wg: Girth | null = null;
  const waistGirth = () => (wg ??= new Girth(sh.pos, waist - 0.08 * ws, waist + 0.03 * ws, cz, (x) => Math.abs(x) < ua * 1.6).hull());

  // ---------- 상의 ----------
  const topC = o.topColor;
  const hoodie = o.top === 'hoodie';
  const tucked = o.top === 'dress' || o.top === 'sailor' || o.top === 'tank' || (skirted && !hoodie);
  const longSleeve = o.top === 'sailor' || o.top === 'long' || hoodie;
  const hemY = o.top === 'dress' ? waist - 0.012 * ws : tucked ? waist - 0.022 * ws : skirted ? waist - 0.045 * ws : lerp(hipJ, waist, hoodie ? 0.2 : 0.3);
  const sleeveEnd = o.top === 'tank' ? ua : longSleeve ? hd - 0.006 * ws : ua + (la - ua) * (o.top === 'dress' ? 0.42 : 0.55);
  /** 소매 단 너비 (있으면 소매는 단 앞에서 끝나고 그 위로 볼록하게 모인다) */
  const cuffW = o.top === 'sailor' ? 0.045 * ws : o.top === 'long' ? 0.038 * ws : hoodie ? 0.05 * ws : 0;
  const bodyEnd = sleeveEnd - Math.max(0, cuffW - 0.005 * ws);
  /** 둥근 목선: 목 둘레의 타원체 바깥만 남긴다. r = 옆 반지름, rz = 앞뒤, drop = 앞이 내려오는 정도 (ws 배수) */
  const round = (r: number, rz: number, drop: number): Field => (p) => {
    const y = Math.min(0, p[1] - (nk + 0.012 * ws)) / (drop * ws);
    const z = (p[2] - zn - 0.004 * ws) / ((p[2] > zn ? rz : r * 0.95) * ws);
    return (Math.hypot(p[0] / (r * ws), z, y) - 1) * r * ws;
  };
  /** 목 위(얼굴)는 옷이 아니다 */
  const belowNeck: Field = (p) => nk + 0.03 * ws - p[1] + Math.max(0, Math.abs(p[0]) - ua * 0.75) * 3;
  const vee = (depth: number, half: number): Field => (p) => {
    const y0 = nk - depth * ws;
    return (y0 + (Math.abs(p[0]) / (half * ws)) * (depth - 0.008) * ws - p[1]) * 0.5 + Math.max(0, zn + (d.neckZ === undefined ? 0.03 : 0.004) * ws - p[2]) * 1.0;
  };
  const neckF: Field[] =
    o.top === 'sailor' ? [round(0.053, 0.07, 0.06), vee(0.121, 0.057)]
      : o.top === 'tank' ? [round(0.061, 0.1, 0.1)]
        : o.top === 'dress' ? [round(0.054, 0.072, 0.062)]
          : hoodie ? [round(0.055, 0.07, 0.055)]
            : o.top === 'long' ? [round(0.05, 0.066, 0.052)] : [round(0.057, 0.076, 0.068)];
  const armhole: Field = (p) => lerp(ua * 0.7, ua * 0.98, smooth(d.shoulderY + 0.02 * ws, d.shoulderY - 0.075 * ws, p[1])) - Math.abs(p[0]) + (p[1] < d.shoulderY - 0.1 * ws ? 0.2 : 0);
  const isTop: Field = (p) => Math.min(p[1] - hemY, belowNeck(p, p));
  const sleeveF: Field = o.top === 'tank' ? armhole : (p) => bodyEnd - Math.abs(p[0]);
  const topOff = (hoodie ? 0.0125 : o.top === 'tank' ? 0.0035 : 0.0055) * ws;
  /** 바지·치마 허리 위로 늘어지는 상의는 그만큼 더 띄운다 */
  const over = (p: Vec3) => (tucked ? 0 : (skirted ? 0.013 : 0.0075) * ws * smooth(waist + 0.07 * ws, waist + 0.012 * ws, p[1]) * (Math.abs(p[0]) < ua ? 1 : 0));
  const topRegion = (p: Vec3) => p[1] > hemY - 0.05 * ws;
  const loose = hoodie ? 1 : o.top === 'tank' ? 0.35 : tucked ? 0.75 : 0.95;
  const base1 = T.fit({ offset: (p) => topOff + over(p), smooth: hoodie ? 26 : 14, keep: 0.85, region: topRegion });
  const armpit = d.shoulderY - 0.085 * ws;
  const girth = new Girth(base1, hemY - 0.04 * ws, armpit, cz, (x) => Math.abs(x) < ua * 1.02).hang(tucked ? 0.42 : 0.12);
  const flareAt = (ax: number): number => {
    const t = clamp((ax - ua) / Math.max(0.02, bodyEnd - ua), 0, 1);
    if (o.top === 'tee') return 0.06 + 0.24 * t;
    if (o.top === 'dress') return 0.55 * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.12)); // 봉긋한 소매
    if (hoodie) return 0.12 + 0.3 * smooth(0.45, 0.9, t) - 0.2 * smooth(0.92, 1.0, t);
    if (longSleeve) return 0.05 + 0.42 * smooth(0.45, 0.9, t) - 0.24 * smooth(0.92, 1.0, t);
    return 0;
  };
  const topFit = (extra: number, folds = true): FitOptions => ({
    offset: (p) => topOff + extra * ws + over(p),
    smooth: hoodie ? 26 : 14,
    keep: 0.85,
    region: topRegion,
    shape: (p) => {
      const ax = Math.abs(p[0]);
      // 소매: 팔 축에서 넓힌다
      if (ax > ua * 0.9 && o.top !== 'tank') {
        const [ay, az] = armAxis(ax);
        const k = 1 + flareAt(ax) * smooth(ua * 0.9, ua * 1.25, ax);
        p = [p[0], ay + (p[1] - ay) * k, az + (p[2] - az) * k];
      }
      // 몸통: 가슴 아래는 아래로 늘어진다
      if (p[1] < armpit && ax < ua * 1.1) {
        const c = cz(p[1]);
        const a = Math.atan2(p[0], p[2] - c);
        const r = Math.hypot(p[0], p[2] - c);
        const g = girth.at(a, p[1]);
        // 치마 위로 내려오는 옷은 치마 허리보다 바깥에 있어야 한다
        const need = skirted && !tucked ? (waistGirth().at(a, p[1]) + (0.018 + extra) * ws + 0.5 * Math.max(0, waist - p[1])) * smooth(waist + 0.06 * ws, waist + 0.015 * ws, p[1]) : 0;
        const k = lerp(1, Math.max(1, need / Math.max(r, 1e-4), (g + extra * ws) / Math.max(r, 1e-4)), loose * smooth(armpit, armpit - 0.05 * ws, p[1]) * (tucked ? smooth(waist + 0.004 * ws, waist + 0.04 * ws, p[1]) : 1));
        p = [p[0] * k, p[1], c + (p[2] - c) * k];
      }
      return p;
    },
    fold: !folds ? undefined : (p) => {
      const ax = Math.abs(p[0]);
      const s = Math.sign(p[0]) || 1;
      let f = 0;
      const A = (hoodie ? 0.0042 : 0.0026) * ws;
      if (longSleeve) {
        // 팔꿈치와 소매 끝 위의 가로 주름
        const z = armAxis(ax)[1];
        const tw = (p[2] - z) * 38;
        f += A * 0.9 * Math.exp(-(((ax - la) / (0.055 * ws)) ** 2)) * Math.sin(ax * 190 / ws + tw);
        f += A * 0.8 * Math.exp(-(((ax - lerp(la, sleeveEnd, 0.72)) / (0.05 * ws)) ** 2)) * Math.sin(ax * 170 / ws - tw * 0.8 + 1);
      }
      // 겨드랑이에서 비스듬히 내려오는 주름, 허리 위의 세로 주름
      if (ax < ua * 1.1 && p[1] < d.shoulderY) {
        const dx = (ua - ax) / ws, dy = (d.shoulderY - p[1]) / ws;
        f += A * Math.exp(-(((dy - 0.14) / 0.09) ** 2)) * smooth(0.075, 0.0, dx) * Math.sin(dy * 95 + dx * 40);
        const a = Math.atan2(p[0], p[2] - cz(p[1]));
        const near = tucked ? smooth(waist + 0.1 * ws, waist + 0.03 * ws, p[1]) * smooth(waist + 0.01 * ws, waist + 0.03 * ws, p[1]) : smooth(hemY + 0.12 * ws, hemY, p[1]) * 0.8;
        f += A * 1.1 * near * (0.6 * Math.sin(a * 11 + s) + 0.4 * Math.sin(a * 17 + 2 * s));
      }
      return f;
    },
  });
  const P = T.fit(topFit(0));
  const top = M('top', topC);
  // 후드티는 밑단 시보리 앞에서 끝난다
  T.piece(top, P, [hoodie ? (p) => Math.min(p[1] - hemY - 0.03 * ws, belowNeck(p, p)) : isTop, ...neckF, sleeveF], { hem: hoodie ? 0.006 * ws : 0.0032 * ws, hemIn: (d.neckZ === undefined ? 0.018 : 0.008) * ws });
  covers.push({ fields: [isTop, ...neckF, o.top === 'tank' ? sleeveF : (p) => sleeveEnd - Math.abs(p[0])], margin: 0.02 * ws });

  const acc = o.accentColor;
  const stripeC = lum(acc) > 0.6 ? mix(darken(acc, 0.45), '#8a7a9a', 0.2) : '#f7f7fb';
  const band = (key: string, color: string, extra: number, fields: Field[], hem = 0.003, folds = true) => {
    T.piece(M(key, color), T.fit(topFit(extra, folds)), fields, { hem: hem * ws, hemIn: 0.01 * ws });
  };
  /** 소매 끝 단 */
  const cuff = (w: number, color: string, tight: number, key = 'accent') => {
    const Q = T.fit({
      offset: topOff + 0.002 * ws, smooth: 8, region: (p) => Math.abs(p[0]) > la && p[1] > waist,
      shape: (p) => {
        const [ay, az] = armAxis(Math.abs(p[0]));
        return [p[0], ay + (p[1] - ay) * tight, az + (p[2] - az) * tight];
      },
    });
    const f0: Field = (p) => sleeveEnd + 0.002 * ws - Math.abs(p[0]);
    const f1: Field = (p) => Math.abs(p[0]) - (sleeveEnd - w * ws);
    T.piece(M(key, color), Q, [(p) => p[1] - waist, f0, f1], { hem: 0.003 * ws, hemIn: 0.012 * ws });
  };

  if (o.top === 'sailor') {
    // 깃: 어깨를 덮고 등에는 네모나게, 앞은 V자로 모인다
    const w = ua * 0.86;
    const yB = nk - 0.15 * ws;
    const yV = nk - 0.148 * ws;
    // 깃 바깥 끝이 걸리는 어깨 위 높이
    let yS = -Infinity;
    for (let i = 0; i < sh.pos.length; i += 3) if (Math.abs(Math.abs(sh.pos[i]) - w) < 0.012 * ws && sh.pos[i + 1] < d.shoulderY + 0.06 * ws) yS = Math.max(yS, sh.pos[i + 1]);
    if (!Number.isFinite(yS)) yS = d.shoulderY + 0.012 * ws;
    yS -= 0.012 * ws;
    const collar: Field = (p) => {
      const ax = Math.abs(p[0]);
      const wb = lerp(d.chestHalf * 0.9, w, smooth(yS - 0.1 * ws, yS - 0.02 * ws, p[1]));
      if (p[2] < zn - 0.004) return Math.min(wb - ax, p[1] - yB);
      const t = clamp((p[1] - yV) / (yS - yV), 0, 1);
      const back = smooth(zn + 0.075 * ws, zn - 0.004, p[2]);
      const xo = lerp(lerp(0.006 * ws, w, Math.pow(t, 0.66)), wb, back);
      return Math.min((xo - ax) * lerp(0.72 + 0.28 * smooth(0.8, 1, t), 1, back), p[1] > yV ? 1 : p[1] - yV);
    };
    const neck2 = [round(0.0505, 0.067, 0.057), vee(0.1145, 0.0535)];
    const up: Field = (p) => Math.min(p[1] - (yV - 0.02 * ws), belowNeck(p, p));
    band('accent', acc, 0.0045, [up, ...neck2, collar], 0.0038, false);
    const L = (a: number, b: number): Field[] => [up, ...neck2.map((f): Field => (p, q) => f(p, q) - 0.0001), (p, q) => collar(p, q) - a * ws, (p, q) => b * ws - collar(p, q)];
    T.piece(M('trim', stripeC, 0), T.fit(topFit(0.0053, false)), L(0.0085, 0.0125), {});
    // 가슴 덧댐: V 안쪽을 가린다
    const Q = T.fit({ offset: topOff * 0.55, smooth: 10, region: topRegion });
    const dickey: Field[] = [(p) => p[1] - (nk - 0.16 * ws), (p) => nk - 0.05 * ws - p[1], (p) => p[2] - zn + 0.03, (p) => 0.075 * ws - Math.abs(p[0])];
    T.piece(M('inner2', mix(topC, stripeC, 0.12), 0.0008), Q, dickey, { hem: 0.002 * ws });
    covers.push({ fields: dickey, margin: 0.006 * ws });
    cuff(cuffW / ws, acc, 1.04);
    const c0 = sleeveEnd - cuffW;
    T.piece(M('trim', stripeC, 0), T.fit({ offset: topOff + 0.0029 * ws, smooth: 8, region: (p) => Math.abs(p[0]) > la && p[1] > waist, shape: (p) => { const [ay, az] = armAxis(Math.abs(p[0])); return [p[0], ay + (p[1] - ay) * 1.04, az + (p[2] - az) * 1.04]; } }),
      [(p) => p[1] - waist, (p) => Math.abs(p[0]) - (c0 + 0.008 * ws), (p) => c0 + 0.0125 * ws - Math.abs(p[0])], {});
    // 스카프 리본
    const by = yV + 0.004 * ws;
    const bz = frontZ(P, by, 0.012 * ws) + 0.012 * ws;
    const bowC = lum(acc) < 0.75 && Math.abs(lum(acc) - lum('#d9425f')) > 0.02 && acc !== '#22232a' ? '#d9425f' : mix(acc, '#d9425f', 0.7);
    bow(M('bow', bowC, 0.0012), [0, by, bz], [0, 0.12, 1], 0.062 * ws, nearW([0, by, bz]), 0.13 * ws);
  } else if (o.top === 'long') {
    // 셔츠: 깃, 앞여밈, 단추, 소매 단
    cuff(cuffW / ws, acc, 1.03);
    shirtCollar(acc);
    placket();
  } else if (o.top === 'tee') {
    band('accent', acc, 0.0012, [isTop, ...neckF, (p, q) => 0.009 * ws - neckF[0](p, q)], 0.002, false);
    band('accent', acc, 0.0012, [isTop, sleeveF, (p) => Math.abs(p[0]) - (sleeveEnd - 0.012 * ws)], 0.002, false);
  } else if (o.top === 'tank') {
    band('accent', acc, 0.001, [isTop, ...neckF, sleeveF, (p, q) => 0.006 * ws - Math.min(neckF[0](p, q), sleeveF(p, q))], 0.0018, false);
  } else if (hoodie) {
    cuff(cuffW / ws, darken(topC, 0.12), 1.0, 'rib');
    // 밑단 시보리
    band('rib', darken(topC, 0.12), -0.0022, [(p) => p[1] - (hemY - 0.004 * ws), (p) => hemY + 0.04 * ws - p[1]], 0.004, false);
    // 앞주머니
    const py = lerp(hemY, d.chestY, 0.16), ph = 0.12 * ws;
    const pocket: Field[] = [(p) => p[1] - py, (p) => p[2] - cz(p[1]) - 0.02, (p) => py + ph - p[1], (p) => 0.1 * ws - 0.035 * ws * smooth(py + ph * 0.25, py + ph, p[1]) - Math.abs(p[0])];
    band('top', topC, 0.004, pocket, 0.004, false);
    hood();
  } else if (o.top === 'dress') {
    // 흰 둥근 깃과 허리띠, 소매 단
    band('trim', '#fbfaf8', 0.004, [isTop, ...neckF, (p, q) => 0.04 * ws - neckF[0](p, q), (p) => Math.abs(p[0]) - 0.0035 * ws - Math.max(0, nk - 0.05 * ws - p[1]) * 0.3 + Math.max(0, zn + 0.02 * ws - p[2]) * 2], 0.003, false);
    band('trim', '#fbfaf8', 0.001, [isTop, sleeveF, (p) => Math.abs(p[0]) - (sleeveEnd - 0.014 * ws)], 0.002, false);
    const by = nk - 0.052 * ws;
    bow(M('bow', acc === topC ? mix(acc, '#d9425f', 0.7) : acc, 0.0012), [0, by, frontZ(P, by, 0.01 * ws) + 0.009 * ws], [0, 0.35, 1], 0.036 * ws, nearW([0, by, 0]), 0.05 * ws);
  }

  // ---------- 하의 ----------
  const botC = o.bottomColor;
  const waistBand = (key: string, color: string, y0: number, y1: number, off: number) => {
    const G = skirted ? waistGirth() : null;
    const Q = T.fit({
      offset: off * ws, smooth: 10, region: (p) => Math.abs(p[1] - waist) < 0.14 * ws,
      shape: !G ? undefined : (p) => {
        // 치마 허리보다 늘 조금 크게
        const c = cz(p[1]);
        const r = Math.hypot(p[0], p[2] - c) || 1e-4;
        const k = Math.max(1, (G.at(Math.atan2(p[0], p[2] - c), p[1]) + (0.0125 + 0.006 * smooth(waist + 0.006 * ws, waist - 0.018 * ws, p[1])) * ws) / r);
        return [p[0] * k, p[1], c + (p[2] - c) * k];
      },
    });
    T.piece(M(key, color), Q, [(p) => p[1] - y0, (p) => y1 - p[1]], { hem: 0.0045 * ws, hemIn: 0.008 * ws });
  };
  let skirtNo = 0;
  if (o.top === 'dress' && skirted) {
    skirt('top', topC, (waist - knee) * (o.bottom === 'long-skirt' ? 1.5 : o.bottom === 'mini' ? 0.58 : 0.82), o.bottom === 'pleated' ? 22 : 0, 0.5);
    waistBand('belt', acc === topC ? darken(topC, 0.3) : acc, waist - 0.018 * ws, waist + 0.014 * ws, 0.013);
  } else if (skirted) {
    if (o.bottom === 'mini') skirt('bottom', botC, (waist - knee) * 0.54, 0, 0.36);
    else if (o.bottom === 'pleated') skirt('bottom', botC, (waist - knee) * 0.64, 24, 0.42);
    else skirt('bottom', botC, (waist - ankle) * 0.84, 0, 0.62);
    if (tucked) waistBand('band', darken(botC, 0.12), waist - 0.02 * ws, waist + 0.014 * ws, 0.0125);
  }
  if (o.bottom === 'pants' || o.bottom === 'shorts') {
    const long = o.bottom === 'pants';
    const toY = long ? ankle + 0.004 * ws : hipJ - (hipJ - knee) * 0.5;
    const rT = d.legR[0];
    const need = (y: number) => long
      ? curve([[ankle, 0.76 * rT], [knee, 0.8 * rT], [lerp(knee, hipJ, 0.6), 1.02 * rT], [hipJ, 1.0 * rT]], y)
      : curve([[toY, 1.2 * rT], [hipJ - 0.05, 1.08 * rT]], y);
    const legC = (y: number, s: number): [number, number] => {
      const n = s > 0 ? 'left' : 'right';
      const a = sk.pos[`${n}UpperLeg`], b = sk.pos[`${n}LowerLeg`], c = sk.pos[`${n}Foot`];
      const t1 = clamp((a[1] - y) / (a[1] - b[1]), 0, 1), t2 = clamp((b[1] - y) / (b[1] - c[1]), 0, 1);
      return y > b[1] ? [lerp(a[0], b[0], t1), lerp(a[2], b[2], t1) + 0.012 * ws * (1 - t1)] : [lerp(b[0], c[0], t2), lerp(b[2], c[2], t2) - 0.006 * ws];
    };
    const topY = waist + 0.008 * ws;
    const fields: Field[] = [(p) => topY - p[1], (p) => p[1] - toY];
    const fit = (extra: number): FitOptions => ({
      offset: (0.0055 + extra) * ws,
      smooth: 16, keep: 0.8,
      region: (p) => p[1] < topY + 0.06 * ws,
      shape: (p) => {
        const s = Math.sign(p[0]) || 1;
        const [cx, c2] = legC(p[1], s);
        const k0 = smooth(d.crotchY + 0.015 * ws, d.crotchY - 0.09 * ws, p[1]);
        const dx = p[0] - cx, dz = p[2] - c2;
        const r = Math.hypot(dx, dz) || 1e-4;
        const k = lerp(1, Math.max(1, (need(p[1]) + extra * ws) / r), k0);
        const x = cx + dx * k;
        return [s > 0 ? Math.max(x, 0.0015) : Math.min(x, -0.0015), p[1], c2 + dz * k];
      },
      fold: (p) => {
        const s = Math.sign(p[0]) || 1;
        const [cx, c2] = legC(p[1], s);
        const a = Math.atan2((p[0] - cx) * s, p[2] - c2);
        const A = 0.0028 * ws;
        let f = 0;
        if (long) {
          f += A * 0.9 * Math.exp(-((a / 0.16) ** 2)) * smooth(hipJ, hipJ - 0.12, p[1]); // 앞 주름선
          f += A * 1.1 * Math.exp(-(((p[1] - knee) / (0.05 * ws)) ** 2)) * Math.sin(p[1] * 150 / ws + a * 2.2);
          f += A * 1.3 * smooth(ankle + 0.1 * ws, ankle + 0.04 * ws, p[1]) * smooth(toY, toY + 0.025 * ws, p[1]) * Math.sin(p[1] * 175 / ws + a * 1.6);
        }
        f += A * 0.9 * Math.exp(-(((p[1] - d.crotchY) / (0.035 * ws)) ** 2)) * smooth(0.02, 0.1, Math.abs(p[0])) * Math.sin((p[1] * 130 + Math.abs(p[0]) * 90) / ws);
        return f;
      },
    });
    T.piece(M('bottom', botC), T.fit(fit(0)), fields, { hem: 0.0035 * ws, hemIn: 0.006 * ws });
    covers.push({ fields, margin: 0.025 * ws });
    if (!long) T.piece(M('bottom', botC), T.fit(fit(0.0022)), [(p) => toY + 0.022 * ws - p[1], (p) => p[1] - (toY - 0.001)], { hem: 0.003 * ws, hemIn: 0.006 * ws });
    if (tucked) waistBand('belt', long ? darken(mix(botC, '#4a3428', 0.6), 0.25) : darken(botC, 0.18), waist - 0.02 * ws, waist + 0.013 * ws, 0.0095);
    if (long && tucked) {
      const bz = frontZ(T.fit({ offset: 0.0095 * ws, smooth: 10, region: (p) => Math.abs(p[1] - waist) < 0.05 }), waist - 0.004 * ws, 0.02 * ws);
      box(M('metal', '#c9b27a', 0.0008), [0, waist - 0.0035 * ws, bz + 0.003 * ws], [0.017 * ws, 0.0125 * ws, 0.0025 * ws], nearW([0, waist, bz]));
    }
  } else {
    // 치마 속 속바지 (기본 모델은 맨몸이라 늘 입힌다)
    const f: Field[] = [(p) => waist - 0.03 * ws - p[1], (p) => p[1] - (d.crotchY - 0.05 * ws)];
    T.piece(M('inner', mix(darken(o.top === 'dress' ? topC : botC, 0.45), '#2a2834', 0.55), 0.0008), T.fit({ offset: 0.003 * ws, smooth: 8, region: (p) => p[1] < waist }), f, { hem: 0.002 * ws });
    covers.push({ fields: f, margin: 0.006 * ws });
  }

  // ---------- 신발 ----------
  /** 신발이 덮는 곳 (양말을 그 안에서 자른다) */
  let shoeOpen: Field | null = null;
  shoes();

  // ---------- 양말·스타킹 ----------
  const legTo: Record<string, number> = { none: 0, socks: ankle + 0.075 * ws, knee: knee - 0.035 * ws, thigh: hipJ - (hipJ - knee) * 0.42, tights: waist - 0.02 * ws };
  if (o.legwear !== 'none') {
    const y1 = legTo[o.legwear];
    const c = o.legwearColor;
    const inShoe = shoeOpen as Field | null;
    const f: Field[] = [(p) => y1 - p[1], (_p, b) => (inShoe ? 0.02 * ws - inShoe(b, b) : 1)];
    const region = (p: Vec3) => p[1] < y1 + 0.05;
    T.piece(M('legwear', c, 0.001), T.fit({ offset: 0.0016 * ws, smooth: o.shoes === 'sandals' ? 10 : 2, region }), f, { hem: 0.0014 * ws });
    covers.push({ fields: [(p) => y1 - p[1]], margin: 0.008 * ws });
    if (o.legwear !== 'tights') {
      const h = (o.legwear === 'thigh' ? 0.024 : 0.018) * ws;
      T.piece(M('legband', lum(c) > 0.5 ? darken(c, 0.14) : lighten(c, 0.12), 0.001), T.fit({ offset: 0.0028 * ws, smooth: 2, region }), [(p) => y1 + 0.001 - p[1], (p) => p[1] - (y1 - h)], { hem: 0.0024 * ws, hemIn: 0.003 });
    }
  }

  if (o.neck === 'choker') {
    // 목에 붙는 띠 + 가운데 작은 장식
    const y = lerp(nk, d.chinY, 0.32);
    const N = T.fit({ offset: 0.0018 * ws, smooth: 4, region: (p) => Math.abs(p[1] - y) < 0.05 && Math.abs(p[0]) < 0.08 });
    const tilt = (p: Vec3) => y - (p[2] - zn) * 0.28;
    T.piece(M('neckAcc', '#1d1a22', 0.0008), N, [(p) => p[1] - tilt(p) + 0.0052 * ws, (p) => tilt(p) + 0.0052 * ws - p[1], (p) => 0.08 - Math.abs(p[0])], { hem: 0.0016 * ws, hemIn: 0.002 });
    let z = -Infinity;
    for (let i = 0; i < N.length; i += 3) if (Math.abs(N[i]) < 0.008 && Math.abs(N[i + 1] - y + 0.012 * ws) < 0.008) z = Math.max(z, N[i + 2]);
    if (Number.isFinite(z)) {
      const c: Vec3 = [0, tilt([0, 0, z]) - 0.007 * ws, z + 0.003 * ws];
      const g = M('gem', o.headColor, 0.0006);
      const w = nearW(c);
      const top = g.vert(add(c, [0, 0.0065 * ws, 0]), w), bot = g.vert(add(c, [0, -0.0085 * ws, 0]), w), f = g.vert(add(c, [0, 0, 0.004 * ws]), w), l = g.vert(add(c, [0.0055 * ws, 0, 0]), w), r = g.vert(add(c, [-0.0055 * ws, 0, 0]), w);
      for (const t of [[top, f, l], [top, r, f], [bot, l, f], [bot, f, r]]) g.tri(t[0], t[1], t[2]);
      g.orientOutward(g.triCount - 4, g.triCount, add(c, [0, 0, -0.004 * ws]));
    }
  }
  if (o.neck === 'scarf') scarf();

  const list = [...meshes.values()].filter((m) => m.triCount > 0);
  for (const m of list) m.computeNormals();
  const hidden = (p: Vec3) => covers.some((c) => c.fields.every((f) => f(p, p) > c.margin));
  return { meshes: list, materials: mats, hidden, fits: T.fits };

  // ================= 부품 =================

  /** 앞면 z: 가운데(|x| < hw) 높이 y에서 가장 앞 */
  function frontZ(X: Float32Array, y: number, hw: number): number {
    let z = -Infinity;
    for (let i = 0; i < X.length; i += 3) if (Math.abs(X[i]) < Math.max(hw, 0.012) && Math.abs(X[i + 1] - y) < 0.01 * ws + 0.004) z = Math.max(z, X[i + 2]);
    return Number.isFinite(z) ? z : cz(y) + 0.08 * ws;
  }

  function box(m: MeshData, c: Vec3, r: Vec3, w: Weights): void {
    const pts: Vec3[] = [];
    for (const z of [-1, 1]) for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pts.push([c[0] + x * r[0], c[1] + y * r[1], c[2] + z * r[2]]);
    const F = [[4, 5, 6, 7], [1, 0, 3, 2], [0, 4, 7, 3], [5, 1, 2, 6], [7, 6, 2, 3], [0, 1, 5, 4]];
    for (const f of F) {
      const v = f.map((k) => m.vert(pts[k], w));
      m.tri(v[0], v[1], v[2]);
      m.tri(v[0], v[2], v[3]);
    }
  }

  /** 나비매듭: 가운데가 조인 고리 두 개 + 매듭 + 끝이 갈라진 끈 두 개 */
  function bow(m: MeshData, c: Vec3, facing: Vec3, size: number, w: Weights, tailLen: number): void {
    const f = norm(facing);
    const sx = norm(cross([0, 1, 0], f));
    const uy = cross(f, sx);
    const at = (x: number, y: number, z: number): Vec3 => add(c, add(mul(sx, x), add(mul(uy, y), mul(f, z))));
    for (const s of [1, -1]) {
      // 고리: 길이 방향 u, 둘레 방향 v
      const nu = 10, nv = 14;
      const t0 = m.triCount;
      const st = m.count;
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const h = size * (0.12 + 0.36 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.66)), 1.1)) * Math.sqrt(Math.max(0.05, 1 - Math.pow(u, 7) * 0.9));
        const dp = size * (0.09 + 0.15 * Math.sin(Math.PI * u * 0.8)) * Math.sqrt(Math.max(0.08, 1 - Math.pow(u, 6) * 0.9));
        for (let k = 0; k < nv; k++) {
          const a = (k / nv) * Math.PI * 2;
          const pinch = 1 - 0.22 * Math.exp(-((Math.sin(a) / 0.35) ** 2)) * (1 - u) * (Math.cos(a) > 0 ? 1 : 0);
          m.vert(at(s * (u * size * 0.98), Math.sin(a) * h + u * size * 0.1 - u * u * size * 0.06, Math.cos(a) * dp * pinch + size * 0.05), w);
        }
      }
      for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) {
        const p = st + i * nv + k, q = st + i * nv + ((k + 1) % nv);
        m.tri(p, q, q + nv);
        m.tri(p, q + nv, p + nv);
      }
      const e = st + nu * nv;
      const ce = m.vert(at(s * size * 1.03, size * 0.045, size * 0.05), w);
      for (let k = 0; k < nv; k++) m.tri(ce, e + ((k + 1) % nv), e + k);
      m.orientOutward(t0, m.triCount);
      // 늘어진 끈
      const n = 8;
      const t1 = m.triCount;
      const rows: number[][] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const wd = size * lerp(0.1, 0.24, t);
        const x = s * (size * 0.08 + size * 0.42 * t);
        const y = -tailLen * t;
        const z = size * (0.05 + 0.05 * Math.sin(t * 5));
        const notch = i === n ? size * 0.14 : 0;
        const row: number[] = [];
        for (const [k, sd] of [[-1, 1], [0, 1], [1, 1], [1, -1], [0, -1], [-1, -1]]) row.push(m.vert(at(x + k * wd, y - (k === 0 ? -notch : notch * 0.4 * (k * s > 0 ? 1 : 0.2)), z + sd * size * 0.018 - Math.abs(k) * size * 0.02), w));
        rows.push(row);
      }
      for (let i = 0; i < n; i++) for (let k = 0; k < 6; k++) {
        const a = rows[i][k], b = rows[i][(k + 1) % 6], c2 = rows[i + 1][(k + 1) % 6], d2 = rows[i + 1][k];
        m.tri(a, b, c2);
        m.tri(a, c2, d2);
      }
      // 앞면이 앞을 보게
      const P0 = (i: number): Vec3 => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
      const [a, b, c3] = [rows[2][0], rows[2][1], rows[3][1]].map(P0);
      const nn = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c3[0] - a[0], c3[1] - a[1], c3[2] - a[2]]);
      if (nn[0] * f[0] + nn[1] * f[1] + nn[2] * f[2] < 0) for (let t = t1; t < m.triCount; t++) [m.idx[t * 3 + 1], m.idx[t * 3 + 2]] = [m.idx[t * 3 + 2], m.idx[t * 3 + 1]];
    }
    // 매듭
    const pts = [-1, -0.6, 0, 0.6, 1].map((k) => at(0, k * size * 0.19, size * 0.1));
    const fr = frames(pts, f);
    sweep(m, pts.map((p, i) => ({ c: p, a: fr[i].a, b: fr[i].b, r1: size * [0.1, 0.15, 0.13, 0.15, 0.1][i], r2: size * [0.07, 0.13, 0.13, 0.13, 0.07][i], w })), { segs: 10, capStart: true, capEnd: true });
  }

  /** 목도리: 목을 두 번 감고 앞에서 한 번 묶어 두 갈래로 늘어뜨린다 */
  function scarf(): void {
    const c = o.headColor;
    const m = M('neckAcc', c);
    const out = (hoodie ? 0.02 : o.top === 'sailor' || o.top === 'long' || o.top === 'dress' ? 0.006 : 0.003) * ws;
    const cN = () => zn + 0.004 * ws;
    const G = new Girth(P, nk - 0.05 * ws, nk + 0.06 * ws, cN, (x) => Math.abs(x) < 0.12 * ws);
    const wOf = (y: number) => blend(bi('upperChest'), bi('neck'), 0.25 + 0.35 * smooth(nk - 0.02 * ws, nk + 0.04 * ws, y));
    const nA = 48, nB = 18;
    /** 한 바퀴: h = 높이, half = 천 폭의 반, fat = 두께 */
    const wrap = (h: number, half: number, fat: number, gap: number, ph: number) => {
      const st = m.count, t0 = m.triCount;
      for (let i = 0; i < nA; i++) {
        const a = (i / nA) * Math.PI * 2;
        const front = (1 + Math.cos(a)) / 2;
        const side = Math.sin(a) ** 2;
        const y = nk + (h + 0.012 * side - 0.016 * front + 0.004 * Math.sin(a + ph)) * ws;
        const inner = Math.max(G.at(a, y), d.neckR * 1.02) + out;
        const r = Math.min(inner, d.neckR * 1.75 + out) + (gap + fat * 0.8) * ws;
        for (let k = 0; k < nB; k++) {
          const b = (k / nB) * Math.PI * 2;
          // 천이 접힌 결
          const f = 1 + 0.13 * Math.sin(b * 3 + a * 2 + ph) + 0.06 * Math.sin(b * 5 - a * 3 + ph);
          const u = Math.cos(b) * fat * f * ws, v = Math.sin(b) * half * f * ws;
          const rr = r + u - v * 0.35; // 아래로 갈수록 벌어진다
          m.vert([Math.sin(a) * rr, y + v, cN() + Math.cos(a) * rr], wOf(y + v));
        }
      }
      for (let i = 0; i < nA; i++) for (let k = 0; k < nB; k++) {
        const p = st + i * nB + k, q = st + ((i + 1) % nA) * nB + k, r = st + ((i + 1) % nA) * nB + ((k + 1) % nB), e = st + i * nB + ((k + 1) % nB);
        m.tri(p, q, r);
        m.tri(p, r, e);
      }
      // 바깥 방향: 앞 가운데(a = 0, b = 0)의 면이 앞을 봐야 한다
      const V = (i: number): Vec3 => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
      const [A, B, C] = [V(st), V(st + nB), V(st + nB + 1)];
      if (cross([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [C[0] - A[0], C[1] - A[1], C[2] - A[2]])[2] < 0) for (let t = t0; t < m.triCount; t++) [m.idx[t * 3 + 1], m.idx[t * 3 + 2]] = [m.idx[t * 3 + 2], m.idx[t * 3 + 1]];
    };
    wrap(0.034, 0.021, 0.013, 0.0, 0.4);
    wrap(0.004, 0.026, 0.017, 0.004, 2.1);
    // 늘어진 두 갈래
    const stripe = M('trim', lum(c) > 0.6 ? darken(c, 0.3) : '#f7f7fb', 0);
    const X = P;
    for (const [x0, len, lift] of [[0.028, 0.235, 0.021], [-0.004, 0.185, 0.014]] as const) {
      const n = 14, half = 0.027 * ws, th = 0.0055 * ws;
      const y0 = nk - 0.012 * ws;
      const mid: Vec3[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const y = y0 - len * ws * t;
        const x = (x0 + (x0 > 0 ? 0.014 : -0.03) * t) * ws;
        let z = -Infinity;
        for (let q = 0; q < X.length; q += 3) if (Math.abs(X[q] - x) < 0.028 * ws && Math.abs(X[q + 1] - y) < 0.014) z = Math.max(z, X[q + 2]);
        if (!Number.isFinite(z)) z = cz(y) + 0.09 * ws;
        // 위쪽은 감은 고리 앞에서 내려온다
        z = Math.max(z + lift * ws, i ? mid[i - 1][2] - 0.004 * ws : -1, t < 0.12 ? cN() + G.at(0, y0) + out + 0.03 * ws : -1);
        mid.push([x, y, z]);
      }
      // 옷 위에 매끈하게 걸리도록
      for (let p = 0; p < 4; p++) for (let i = 1; i < n; i++) mid[i][2] = Math.max(mid[i][2], (mid[i - 1][2] + mid[i + 1][2]) / 2);
      const ribbonTo = (mm: MeshData, i0: number, i1: number, grow: number) => {
        const st = mm.count, t0 = mm.triCount, seg = 12;
        for (let i = i0; i <= i1; i++) {
          const t = i / n, q = mid[i];
          const w = nearW([q[0], q[1], q[2] - 0.03 * ws]);
          const hw = half * lerp(0.72, 1, smooth(0, 0.3, t)) + grow;
          for (let k = 0; k < seg; k++) {
            const b = (k / seg) * Math.PI * 2;
            const u = Math.sign(Math.cos(b)) * Math.pow(Math.abs(Math.cos(b)), 0.6);
            const v = Math.sin(b);
            mm.vert([q[0] + u * hw, q[1], q[2] + v * (th + grow) + Math.cos(u * 2.6 + t * 2) * 0.0035 * ws - u * u * 0.006 * ws], w);
          }
        }
        for (let i = 0; i < i1 - i0; i++) for (let k = 0; k < seg; k++) {
          const p = st + i * seg + k, e = st + i * seg + ((k + 1) % seg);
          mm.tri(p, e, e + seg);
          mm.tri(p, e + seg, p + seg);
        }
        for (const [row, up] of [[0, 1], [i1 - i0, -1]]) for (let k = 1; k + 1 < seg; k++) mm.tri(st + row * seg, st + row * seg + k + (up > 0 ? 1 : 0), st + row * seg + k + (up > 0 ? 0 : 1));
        const a = mid[Math.floor((i0 + i1) / 2)];
        mm.orientOutward(t0, mm.triCount, [a[0], a[1], a[2]]);
      };
      ribbonTo(m, 0, n, 0);
      ribbonTo(stripe, n - 2, n - 1, 0.0012 * ws);
    }
    // 매듭
    const kz = cN() + Math.max(G.at(0, nk - 0.012 * ws), d.neckR) + out + 0.034 * ws;
    const pts = [-1, -0.55, 0, 0.55, 1].map((k): Vec3 => [(0.012 + k * 0.022) * ws, nk + (-0.006 - k * 0.012) * ws, kz - k * k * 0.012 * ws]);
    const fr = frames(pts, [0, 1, 0]);
    sweep(m, pts.map((p, i) => ({ c: p, a: fr[i].a, b: fr[i].b, r1: [0.012, 0.022, 0.024, 0.022, 0.012][i] * ws, r2: [0.006, 0.012, 0.014, 0.012, 0.006][i] * ws, w: wOf(nk) })), { segs: 12, capStart: true, capEnd: true });
  }

  /** 셔츠 깃: 목을 두르는 띠 + 앞에서 벌어지는 두 깃 */
  function shirtCollar(color: string): void {
    const neck = round(0.049, 0.065, 0.051);
    const spread: Field = (p) => Math.abs(p[0]) - 0.003 * ws - Math.max(0, nk - 0.022 * ws - p[1]) * 0.5 + Math.max(0, zn + 0.02 * ws - p[2]) * 2;
    const wide: Field = (p) => (0.03 + 0.024 * smooth(zn - 0.01, zn + 0.05, p[2])) * ws - neck(p, p);
    band('collar', color, 0.005, [isTop, neck, wide, spread], 0.0035, false);
  }

  /** 앞여밈과 단추 */
  function placket(): void {
    band('top', topC, 0.002, [isTop, ...neckF, (p) => p[2] - cz(p[1]) - 0.01, (p) => 0.0125 * ws - p[0], (p) => 0.0125 * ws + p[0]], 0.0016, false);
    const X = T.fit(topFit(0.002, false));
    const m = M('button', lum(topC) > 0.5 ? darken(acc, 0.1) : lighten(acc, 0.25), 0.0006);
    for (let i = 0; i < 6; i++) {
      const y = lerp(nk - 0.05 * ws, hemY + 0.05 * ws, i / 5);
      const z = frontZ(X, y, 0.006 * ws);
      const p: Vec3[] = [[0, y, z - 0.001], [0, y, z + 0.0018 * ws]];
      const w = nearW([0, y, z]);
      sweep(m, p.map((q) => ({ c: q, a: [1, 0, 0] as Vec3, b: [0, 1, 0] as Vec3, r1: 0.0048 * ws, r2: 0.0048 * ws, w })), { segs: 10, capEnd: true, capBulge: 0.15 });
    }
  }

  /** 후드: 목 뒤로 젖혀진 두꺼운 주머니 모양 + 앞 목둘레, 조임끈 */
  function hood(): void {
    const m = M('top', topC);
    const nA = 40, nB = 12;
    const st = m.count;
    const t0 = m.triCount;
    const yN = nk + 0.002 * ws;
    for (let i = 0; i < nA; i++) {
      const a = (i / nA) * Math.PI * 2; // 0 = 앞
      const back = (1 - Math.cos(a)) / 2;
      const rx = d.neckR * lerp(1.5, 1.75, back) + 0.012 * ws, rz = d.neckR * lerp(1.35, 1.7, back) + 0.01 * ws;
      const drop = lerp(0.03, 0.0, back) * ws;
      const fat = lerp(0.014, 0.036, Math.pow(back, 0.8)) * ws;
      const hang = lerp(0.012, 0.085, Math.pow(back, 1.6)) * ws;
      const dir: Vec3 = [Math.sin(a), 0, Math.cos(a)];
      const c: Vec3 = [Math.sin(a) * (rx + fat * 0.7), yN - drop - hang * 0.35, zn + 0.004 * ws + Math.cos(a) * (rz + fat * 0.7)];
      const w = blend(bi('upperChest'), bi('neck'), 0.12);
      for (let k = 0; k < nB; k++) {
        const b = (k / nB) * Math.PI * 2;
        const v = Math.sin(b), h = Math.cos(b);
        m.vert([c[0] + dir[0] * h * fat, c[1] + (v > 0 ? v * fat * 0.9 : v * (fat * 0.8 + hang * 0.65)), c[2] + dir[2] * h * fat], w);
      }
    }
    for (let i = 0; i < nA; i++) for (let k = 0; k < nB; k++) {
      const p = st + i * nB + k, q = st + ((i + 1) % nA) * nB + k, r = st + ((i + 1) % nA) * nB + ((k + 1) % nB), s = st + i * nB + ((k + 1) % nB);
      m.tri(p, q, r);
      m.tri(p, r, s);
    }
    // 바깥 방향 확인: 뒤쪽 가운데의 바깥(k=0) 면
    const chk = st + (nA / 2) * nB;
    const G = (i: number): Vec3 => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
    const [a, b, c] = [G(chk), G(chk + nB), G(chk + nB + 1)];
    if (cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])[2] > 0) for (let t = t0; t < m.triCount; t++) [m.idx[t * 3 + 1], m.idx[t * 3 + 2]] = [m.idx[t * 3 + 2], m.idx[t * 3 + 1]];
    const cord = M('accent2', acc, 0.0008);
    for (const s of [1, -1]) {
      const pts: Vec3[] = [];
      for (let i = 0; i <= 8; i++) {
        const y = nk - 0.05 * ws - i * 0.0135 * ws;
        const x = s * (0.024 + 0.004 * Math.sin(i * 0.7)) * ws;
        let z = -Infinity;
        for (let q = 0; q < P.length; q += 3) if (Math.abs(P[q] - x) < 0.012 && Math.abs(P[q + 1] - y) < 0.012) z = Math.max(z, P[q + 2]);
        pts.push([x, y, (Number.isFinite(z) ? z : cz(y) + 0.09 * ws) + 0.004 * ws]);
      }
      const fr = frames(pts, [0, 0, 1]);
      sweep(cord, pts.map((p, i) => ({ c: p, a: fr[i].a, b: fr[i].b, r1: (i >= 7 ? 0.0042 : 0.0028) * ws, r2: (i >= 7 ? 0.0042 : 0.0028) * ws, w: nearW(p) })), { segs: 7, capStart: true, capEnd: true });
    }
  }

  /** 치마: 몸 둘레(허리~밑단)를 재서 감싸고, 주름은 옆으로 접힌 칼주름으로 짠다 */
  function skirt(key: string, color: string, length: number, pleats: number, flare: number): void {
    const m = M(key, color, 0.0014, { rim: 0.25 });
    const y0 = waist - 0.006 * ws, y1 = y0 - length;
    const G = new Girth(sh.pos, y1, waist + 0.03 * ws, cz, (x, y) => y < waist + 0.05 * ws && Math.abs(x) < ua * 1.6).hull();
    const G2 = waistGirth();
    const body = (a: number, y: number) => lerp(G.at(a, y), G2.at(a, y), smooth(waist - 0.075 * ws, waist - 0.03 * ws, y)) + 0.0085 * ws;
    const rows = pleats ? 12 : 14;
    const waves = pleats ? 0 : length > 0.45 * ws ? 9 : 7;
    /** 기본 반지름: 허리에서 엉덩이까지는 몸을 따라가고, 그 아래로 퍼진다 */
    const hipA = Math.max(d.hipY, hipJ);
    const R = (a: number, t: number): number => {
      const y = lerp(y0, y1, t);
      let r = body(a, y);
      const hip = body(a, hipA);
      if (y < hipA) {
        const u = (hipA - y) / Math.max(0.01, hipA - y1);
        r = Math.max(r + 0.004 * ws, hip * (1 + flare * (0.35 * u + 0.35 * u * u) * Math.min(1, length / (0.35 * ws))) + 0.01 * ws * u);
      } else r = Math.max(r, lerp(body(a, y0), hip, Math.pow((y0 - y) / Math.max(0.01, y0 - hipA), 0.9)) * 1.0);
      return r;
    };
    // 흔들리는 뼈 사슬: 치마 둘레에 8줄
    const NCH = 8;
    let chainW: ((t: number) => Weights)[] | null = null;
    if (rig && length > 0.12) {
      chainW = [];
      const sn = skirtNo++;
      for (let k = 0; k < NCH; k++) {
        const a = (k / NCH) * Math.PI * 2;
        const path: Vec3[] = [];
        for (let i = 0; i <= 10; i++) {
          const y = lerp(y0, y1, i / 10), r = R(a, i / 10) * 0.97;
          path.push([Math.sin(a) * r, y, cz(y) + Math.cos(a) * r]);
        }
        chainW.push(rig.chain(`skirt${sn}_${k}`, 'hips', path, { stiffness: 2.2, gravity: 0.15, drag: 0.6, hitRadius: 0.025, colliderGroups: ['legs', 'body'] }, [0.2, 0.45, 0.7, 1]));
      }
    }
    // 그 자리 바로 안쪽 몸이 다리를 얼마나 따라가는지 (치마가 허벅지와 같이 움직이게)
    const SPLIT = 0.5;
    const LEG = new Set([bi('leftUpperLeg'), bi('rightUpperLeg'), bi('leftLowerLeg'), bi('rightLowerLeg')]);
    const legs = new Share(sh, y1, waist, cz, LEG, (x) => Math.abs(x) < ua * 1.6);
    const weightAt = (a: number, x: number, t: number): Weights => {
      const y = lerp(y0, y1, t);
      const deep = Math.max(legs.at(a, y), smooth(hipJ + 0.02 * ws, hipJ - 0.12 * ws, y));
      // 앞뒤 한가운데는 두 다리의 중간을 따라가야 달릴 때 두 다리 사이에서 천이 한 줄로 꺾이지 않고 펼쳐진다
      const l = smooth(-SPLIT, SPLIT, x / (d.hipHalf + 1e-3));
      const k = Math.min(1, 1.05 * deep);
      const lw: Weights = [[bi('hips'), 1 - k], [bi('leftUpperLeg'), k * l], [bi('rightUpperLeg'), k * (1 - l)]];
      if (!chainW) return lw;
      const f = ((a / (Math.PI * 2)) % 1) * NCH;
      const k0 = Math.floor(f) % NCH, k1 = (k0 + 1) % NCH, u = f - Math.floor(f);
      // 무릎 위는 허벅지에 붙어 다니고, 그 아래로만 흔들린다
      const free = clamp((y0 - knee - 0.05 * ws) / length, 0.15, 0.7);
      const c = 0.17 * smooth(free, Math.min(1, free + 0.6), t);
      const out: Weights = lw.map(([b, w]) => [b, w * (1 - c)]);
      for (const [b, w] of chainW[k0](t)) out.push([b, w * c * (1 - u)]);
      for (const [b, w] of chainW[k1](t)) out.push([b, w * c * u]);
      return normWeights(out);
    };
    // 둘레의 점들: [각도, 깊이(0 = 겉, 1 = 접혀 들어간 안쪽)]
    const cols: [number, number][] = [];
    if (pleats) {
      const w = (Math.PI * 2) / pleats;
      for (let i = 0; i < pleats; i++) {
        const a = i * w;
        // 겉면은 한쪽으로 기울어 다음 주름 밑으로 들어간다
        cols.push([a, 0.0], [a + w * 0.3, 0.08], [a + w * 0.62, 0.22], [a + w * 0.96, 0.42], [a + w * 0.8, 1.0], [a + w * 0.985, 0.72]);
      }
    } else for (let i = 0; i < 72; i++) cols.push([(i / 72) * Math.PI * 2, 0]);
    const nc = cols.length;
    const pt = (j: number, t: number, extra = 0): Vec3 => {
      const [a, dep] = cols[j];
      const y = lerp(y0, y1, t);
      let r = R(a, t) + extra;
      if (pleats) r += (0.012 * ws * lerp(0.12, 1, smooth(0.0, 0.75, t)) * (0.35 - dep));
      else r += Math.sin(a * waves + 0.6) * 0.012 * ws * smooth(0.25, 1, t) * (length > 0.45 * ws ? 1.7 : 1) + Math.sin(a * (waves + 4)) * 0.004 * ws * smooth(0.4, 1, t);
      return [Math.sin(a) * r, y + (pleats ? 0 : Math.sin(a * waves + 0.6) * 0.003 * ws * t), cz(y) + Math.cos(a) * r];
    };
    const grid = (mm: MeshData, ts: number[], extra: number, flip: boolean) => {
      const st = mm.count;
      for (const t of ts) for (let j = 0; j < nc; j++) {
        const p = pt(j, t, extra);
        mm.vert(p, weightAt(cols[j][0], p[0], t));
      }
      for (let i = 0; i + 1 < ts.length; i++) for (let j = 0; j < nc; j++) {
        const a = st + i * nc + j, b = st + i * nc + ((j + 1) % nc), c = b + nc, e = a + nc;
        if (flip) { mm.tri(a, b, c); mm.tri(a, c, e); } else { mm.tri(a, c, b); mm.tri(a, e, c); }
      }
    };
    const ts = Array.from({ length: rows + 1 }, (_, i) => i / rows);
    grid(m, ts, 0, false);
    // 안감 (뒤집힌 면, 조금 어둡게)
    grid(M('lining', darken(color, 0.38), 0, { rim: 0 }), ts.filter((t) => t > 0.2), -0.0022 * ws, true);
    // 밑단 줄무늬
    if (pleats) {
      const c = lum(color) > 0.6 ? mix(darken(color, 0.4), '#7a6a8a', 0.2) : '#f7f7fb';
      const h = 0.0055 * ws / length;
      const at = 1 - 0.03 * ws / length;
      grid(M('trim', c, 0), [at - h, at], 0.0011 * ws, false);
    } else {
      grid(M(key === 'top' ? 'trimD' : 'trimS', lum(color) > 0.6 ? darken(color, 0.16) : lighten(color, 0.16), 0), [1 - 0.02 * ws / length, 1.002], 0.0012 * ws, false);
    }
  }

  function shoes(): void {
    const col = o.shoesColor;
    const sneaker = o.shoes === 'sneakers';
    const sandals = o.shoes === 'sandals';
    const boots = o.shoes === 'boots' || o.shoes === 'long-boots';
    const soleC = sneaker ? '#f4f3f0' : sandals ? '#c9a27a' : darken(col, 0.5);
    // 긴 바지를 입으면 통이 바지 속에 들어가므로 짧게 만든다
    const inPants = boots && o.bottom === 'pants';
    const topY = inPants ? ankle + 0.03 * ws : o.shoes === 'long-boots' ? knee + 0.02 * ws : o.shoes === 'boots' ? ankle + (knee - ankle) * 0.5 : ankle + 0.01 * ws;
    const region = (p: Vec3) => p[1] < topY + 0.06 * ws;
    // 발 방향과 길이
    const dirOf = (s: number) => {
      const n = s > 0 ? 'left' : 'right';
      const a = sk.pos[`${n}Foot`], b = sk.pos[`${n}Toes`];
      const v = norm([b[0] - a[0], 0, b[2] - a[2]]);
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < sh.pos.length; i += 3) {
        if (sh.pos[i] * s <= 0 || sh.pos[i + 1] > ankle * 0.9) continue;
        const q = (sh.pos[i] - a[0]) * v[0] + (sh.pos[i + 2] - a[2]) * v[2];
        lo = Math.min(lo, q); hi = Math.max(hi, q);
      }
      // 발볼 자리의 너비·높이·가운데 (신발 앞코를 여기서부터 둥글게 만든다)
      const side = norm(cross([0, 1, 0], v));
      let vl = Infinity, vh = -Infinity, h = 0;
      for (let i = 0; i < sh.pos.length; i += 3) {
        if (sh.pos[i] * s <= 0 || sh.pos[i + 1] > ankle * 0.9) continue;
        const u = ((sh.pos[i] - a[0]) * v[0] + (sh.pos[i + 2] - a[2]) * v[2] - lo) / (hi - lo);
        if (u < 0.58 || u > 0.7) continue;
        const q = (sh.pos[i] - a[0]) * side[0] + (sh.pos[i + 2] - a[2]) * side[2];
        vl = Math.min(vl, q); vh = Math.max(vh, q); h = Math.max(h, sh.pos[i + 1]);
      }
      return { a, v, lo, hi, side, vc: (vl + vh) / 2, vw: (vh - vl) / 2, h };
    };
    const F = { l: dirOf(1), r: dirOf(-1) };
    /** 발 위의 자리: 0 = 뒤꿈치, 1 = 발끝 */
    const along = (p: Vec3) => {
      const f = p[0] > 0 ? F.l : F.r;
      return ((p[0] - f.a[0]) * f.v[0] + (p[2] - f.a[2]) * f.v[2] - f.lo) / (f.hi - f.lo);
    };
    /** 종아리 단면: 높이마다 [가운데 x, 가운데 z, 반지름] (종아리는 뼈보다 뒤로 볼록하다) */
    const shaft = [1, -1].map((s) => Array.from({ length: 9 }, (_, i) => {
      const y = lerp(ankle, knee, i / 8);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let k = 0; k < sh.pos.length; k += 3) {
        const x = sh.pos[k] * s;
        if (x <= 0 || x > ua || Math.abs(sh.pos[k + 1] - y) > 0.012 * ws) continue;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        z0 = Math.min(z0, sh.pos[k + 2]); z1 = Math.max(z1, sh.pos[k + 2]);
      }
      const leg = sk.pos.leftLowerLeg;
      return Number.isFinite(x0) ? [((x0 + x1) / 2) * s, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2] : [leg[0] * s, leg[2], d.legR[2]];
    }));
    const thick = (sneaker ? 0.0075 : boots ? 0.007 : 0.005) * ws;
    const low = 0.004 * ws;
    /** 앞코가 시작되는 자리 */
    const TOE = 0.6;
    /** 앞코 단면: S = 0(발볼) ~ 1(코끝) */
    const toeSection = (f: ReturnType<typeof dirOf>, S: number, extra: number) => ({
      c: f.vc * (1 - 0.3 * S),
      w: (f.vw + thick * 0.8 + extra * ws) * Math.pow(Math.max(0.0005, 1 - Math.pow(S, 2.7)), 0.5),
      h: (lerp(f.h + thick, 0.037 * ws * d.foot, smooth(0, 0.62, S)) + extra * ws) * Math.pow(Math.max(0.0005, 1 - Math.pow(S, 3.6)), 0.5),
    });
    /** 앞코를 이어 붙인다 (S0 ~ 코끝) */
    const toe = (m: MeshData, S0: number, extra: number) => {
      for (const s of [1, -1]) {
        const f = s > 0 ? F.l : F.r;
        const nm = s > 0 ? 'left' : 'right';
        const tp = sk.pos[`${nm}Toes`];
        const u1 = f.hi + thick + extra * ws, uT = lerp(f.lo, f.hi, TOE);
        const t0 = m.triCount;
        const nr = 12, nk2 = 20;
        const st = m.count;
        for (let i = 0; i <= nr; i++) {
          const S = lerp(S0, 1, Math.sin((Math.PI / 2) * (i / nr)));
          const e = toeSection(f, S, extra);
          const u = lerp(uT, u1, S);
          for (let k = 0; k <= nk2; k++) {
            const a = Math.PI * (k / nk2);
            const v = e.c + Math.cos(a) * e.w, y = Math.max(low, Math.sin(a) * e.h);
            const p: Vec3 = [f.a[0] + f.v[0] * u + f.side[0] * v, y, f.a[2] + f.v[2] * u + f.side[2] * v];
            m.vert(p, blend(bi(`${nm}Foot`), bi(`${nm}Toes`), smooth(-0.02, 0.02, (p[0] - tp[0]) * f.v[0] + (p[2] - tp[2]) * f.v[2])));
          }
        }
        for (let i = 0; i < nr; i++) for (let k = 0; k < nk2; k++) {
          const a = st + i * (nk2 + 1) + k;
          m.tri(a, a + 1, a + nk2 + 2);
          m.tri(a, a + nk2 + 2, a + nk2 + 1);
        }
        m.orientOutward(t0, m.triCount, [f.a[0] + f.v[0] * uT, 0, f.a[2] + f.v[2] * uT]);
      }
    };
    const notToe: Field = (p) => TOE + 0.035 - along(p);
    const fit = (extra: number): FitOptions => ({
      offset: (p) => thick + extra * ws + (boots && p[1] > ankle * 0.8 ? 0.004 * ws : 0),
      smooth: boots ? 34 : 30, keep: 0.75, region, free: true,
      shape: (p) => {
        // 발끝은 둥글게 도톰하게, 바닥은 평평하게
        const s = along(p);
        let y = p[1];
        const k0 = y < ankle ? smooth(0.46, 0.62, s) : 0;
        if (k0 > 0) {
          // 발볼부터는 단면을 매끈한 타원으로 바꿔 앞코(toe)와 이어지게 한다
          const f = p[0] > 0 ? F.l : F.r;
          const v = (p[0] - f.a[0]) * f.side[0] + (p[2] - f.a[2]) * f.side[2];
          const u = (p[0] - f.a[0]) * f.v[0] + (p[2] - f.a[2]) * f.v[2];
          const e = toeSection(f, clamp((s - TOE) / (1 - TOE), 0, 1), extra);
          const dv = v - e.c, up = Math.max(0, y);
          const l = Math.hypot(dv / e.w, up / e.h) || 1e-4;
          const nv = lerp(v, e.c + dv / l, k0), ny = lerp(Math.max(y, low), Math.max(low, up / l), k0);
          return [f.a[0] + f.v[0] * u + f.side[0] * nv, ny, f.a[2] + f.v[2] * u + f.side[2] * nv];
        }
        if (boots && y > ankle * 1.05) {
          // 통: 종아리에서 넉넉하게
          const S = shaft[p[0] > 0 ? 0 : 1];
          const f = clamp((y - ankle) / (knee - ankle), 0, 1) * 8;
          const i = Math.min(7, Math.floor(f));
          const mid = (k: number) => lerp(S[i][k], S[i + 1][k], f - i);
          const cx = mid(0), c2 = mid(1);
          const need = lerp(S[0][2] * 1.3, Math.max(mid(2), S[4][2] * 0.9) + 0.007 * ws, smooth(ankle, ankle + (knee - ankle) * 0.6, y)) + extra * ws;
          const r = Math.hypot(p[0] - cx, p[2] - c2) || 1e-4;
          const k = lerp(1, Math.max(1, need / r), smooth(ankle * 1.05, ankle * 1.5, y));
          return [cx + (p[0] - cx) * k, y, c2 + (p[2] - c2) * k];
        }
        return [p[0], Math.max(y, low), p[2]];
      },
      fold: boots ? (p) => 0.0022 * ws * Math.exp(-(((p[1] - ankle * 1.25) / (0.03 * ws)) ** 2)) * Math.sin(p[1] * 210 / ws + (p[2] - F.l.a[2]) * 30) : undefined,
    });
    // 신발 목 선: 뒤꿈치는 높고 발등으로 갈수록 낮다
    const open: Field = boots
      ? (p) => topY - p[1]
      : sneaker
        ? (p) => curve([[0, ankle * 0.98], [0.2, ankle * 0.82], [0.36, ankle * 0.98], [0.46, ankle * 1.0], [0.6, ankle * 2]], along(p)) - p[1]
        : (p) => curve([[0, ankle * 0.82], [0.22, ankle * 0.64], [0.4, ankle * 0.72], [0.47, ankle * 0.86], [0.56, ankle * 1.6]], along(p)) - p[1];
    const shoe = M('shoes', col);
    if (!sandals) {
      const X = T.fit(fit(0));
      shoeOpen = open;
      T.piece(shoe, X, [open, notToe], { hem: 0.004 * ws, hemIn: 0.007 * ws });
      toe(shoe, 0.02, 0);
      covers.push({ fields: [open], margin: 0.012 * ws });
    }
    if (o.shoes === 'loafers') {
      const Y = T.fit(fit(0.0036));
      T.piece(M('shoes2', darken(col, 0.22)), Y, [open, (p) => along(p) - 0.5, (p) => 0.62 - along(p), (p) => p[1] - 0.014 * ws], { hem: 0.0034 * ws, hemIn: 0.003 * ws });
      T.piece(shoe, T.fit(fit(0.0022)), [open, (p) => p[1] - 0.01, (p) => 0.007 * ws - open(p, p), (p) => 0.5 - along(p)], { hem: 0.0022 * ws, hemIn: 0.003 * ws });
    } else if (sneaker) {
      const w2 = lum(col) > 0.75 ? '#c9ccd6' : '#f7f6f4';
      toe(M('shoes2', w2), 0.52, 0.0014);
      T.piece(M('shoes2', w2), T.fit(fit(0.0028)), [open, (p) => 0.13 - along(p), (p) => p[1] - 0.012], { hem: 0.0028 * ws, hemIn: 0.004 * ws });
      // 옆 줄무늬
      for (const k of [0, 1]) T.piece(M('shoes2', w2), T.fit(fit(0.0026)), [open, (p) => p[1] - 0.018 * ws, (p) => 0.052 * ws - p[1], (p) => along(p) - 0.414 - k * 0.085 - (p[1] / ws - 0.03) * 2.2, (p) => 0.466 + k * 0.085 + (p[1] / ws - 0.03) * 2.2 - along(p)], { hem: 0.0026 * ws, hemIn: 0.003 * ws });
      // 끈
      const X = T.fit(fit(0.003));
      for (const s of [1, -1]) for (let i = 0; i < 4; i++) {
        const u = 0.5 + i * 0.065;
        const f = s > 0 ? F.l : F.r;
        const side = norm(cross([0, 1, 0], f.v));
        const pts: Vec3[] = [];
        for (let k = -3; k <= 3; k++) {
          const q = lerp(f.lo, f.hi, u);
          const x = f.a[0] + f.v[0] * q + side[0] * k * 0.0055 * ws, z = f.a[2] + f.v[2] * q + side[2] * k * 0.0055 * ws;
          let y = 0;
          for (let j = 0; j < X.length; j += 3) if (X[j + 1] < ankle * 1.6 && (X[j] - x) ** 2 + (X[j + 2] - z) ** 2 < 0.00007) y = Math.max(y, X[j + 1]);
          pts.push([x, y + 0.001, z]);
        }
        const fr = frames(pts, [0, 1, 0]);
        sweep(M('lace', '#ffffff', 0.0007), pts.map((p, j) => ({ c: p, a: fr[j].a, b: fr[j].b, r1: 0.0032 * ws, r2: 0.0018 * ws, w: nearW(p) })), { segs: 6, capStart: true, capEnd: true });
      }
    } else if (inPants) {
      // 바지 밑으로 앞코와 발등만 보인다
    } else if (boots) {
      T.piece(M('shoes2', darken(col, 0.25)), T.fit(fit(0.002)), [(p) => topY + 0.002 - p[1], (p) => p[1] - (topY - 0.022 * ws)], { hem: 0.004 * ws, hemIn: 0.01 * ws });
      T.piece(M('shoes2', darken(col, 0.25)), T.fit(fit(0.0036)), [(p) => 0.011 * ws + (p[1] - ankle * 1.12 - (0.5 - along(p)) * 0.02), (p) => 0.011 * ws - (p[1] - ankle * 1.12 - (0.5 - along(p)) * 0.02), (p) => 0.75 - along(p)], { hem: 0.0036 * ws });
    } else if (sandals) {
      const X = T.fit({ offset: 0.0055 * ws, smooth: 8, keep: 1, region });
      const st = (f: Field[]) => T.piece(shoe, X, [(p) => ankle * 1.5 - p[1], (p) => p[1] - 0.008, ...f], { hem: 0.005 * ws, hemIn: 0.004 * ws });
      // 좁은 띠는 양쪽 선을 따로 자른다 (|x|로 자르면 큰 삼각형이 통째로 빠진다)
      st([(p) => along(p) - 0.65, (p) => 0.75 - along(p)]);
      st([(p) => along(p) - 0.49, (p) => 0.55 - along(p)]);
      st([(p) => p[1] - ankle * 0.96 + 0.007 * ws, (p) => ankle * 0.96 + 0.007 * ws - p[1]]);
      st([(p) => 0.05 - along(p), (p) => ankle * 0.98 - p[1]]);
    }
    // 밑창: 신발 바닥 둘레를 재서 두께를 준다
    const X = T.fit(sandals ? { offset: 0.0035 * ws, smooth: 24, region } : fit(0.001));
    const H = (sneaker ? 0.022 : boots ? 0.018 : 0.013) * ws;
    const sole = M('sole', soleC, 0.0011);
    for (const s of [1, -1]) {
      const f = s > 0 ? F.l : F.r;
      const n = 36;
      const mid = (f.lo + f.hi) / 2;
      const c: Vec3 = [f.a[0] + f.v[0] * mid, 0, f.a[2] + f.v[2] * mid];
      const side = norm(cross([0, 1, 0], f.v));
      const L = (f.hi - f.lo) / 2;
      // 늘어난 좌표(앞뒤를 줄인)에서 재면 앞뒤로 긴 발도 고르게 나뉜다
      const Wd = L * 0.42;
      const sup = new Float32Array(n);
      for (let i = 0; i < X.length; i += 3) {
        if (X[i] * s <= 0 || X[i + 1] > 0.032 * ws) continue;
        const px = X[i] - c[0], pz = X[i + 2] - c[2];
        const u = (px * f.v[0] + pz * f.v[2]) / L, v = (px * side[0] + pz * side[2]) / Wd;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2;
          sup[k] = Math.max(sup[k], u * Math.cos(a) + v * Math.sin(a));
        }
      }
      if (!sandals) for (let i = 0; i <= 12; i++) {
        // 앞코까지 감싼다
        const S = i / 12;
        const e = toeSection(f, S, 0.001);
        const u = (lerp(lerp(f.lo, f.hi, TOE), f.hi + thick, S) - mid) / L;
        for (const q of [-1, 1]) for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2;
          sup[k] = Math.max(sup[k], u * Math.cos(a) + ((e.c + q * e.w) / Wd) * Math.sin(a));
        }
      }
      const ring = (y: number, grow: number): Vec3[] => Array.from({ length: n }, (_, k) => {
        // 받침 함수 → 껍질 점
        const a = (k / n) * Math.PI * 2;
        const h = sup[k], dh = ((sup[(k + 1) % n] - sup[(k + n - 1) % n]) / 2) / ((Math.PI * 2) / n);
        const u = h * Math.cos(a) - dh * Math.sin(a), v = h * Math.sin(a) + dh * Math.cos(a);
        const g = 1 + grow / Wd, gu = 1 + grow / L;
        return [c[0] + f.v[0] * u * L * gu + side[0] * v * Wd * g, y, c[2] + f.v[2] * u * L * gu + side[2] * v * Wd * g];
      });
      const nm = s > 0 ? 'left' : 'right';
      const toe = sk.pos[`${nm}Toes`];
      const wt = (p: Vec3): Weights => blend(bi(`${nm}Foot`), bi(`${nm}Toes`), smooth(-0.02, 0.02, (p[0] - toe[0]) * f.v[0] + (p[2] - toe[2]) * f.v[2]));
      const t0 = sole.triCount;
      const st = sole.count;
      const lv: [number, number][] = [[0, -0.001], [0.002, 0.002], [H * 0.8, 0.0032], [H, 0.0022], [H, -0.006]];
      for (const [y, g] of lv) for (const p of ring(y, g * ws)) sole.vert(p, wt(p));
      for (let i = 0; i + 1 < lv.length; i++) for (let k = 0; k < n; k++) {
        const a = st + i * n + k, b = st + i * n + ((k + 1) % n);
        sole.tri(a, b, b + n);
        sole.tri(a, b + n, a + n);
      }
      const cb = sole.vert([c[0], 0, c[2]], wt(c));
      for (let k = 0; k < n; k++) sole.tri(cb, st + ((k + 1) % n), st + k);
      if (sandals) {
        const ct = sole.vert([c[0], H, c[2]], wt(c));
        const e = st + (lv.length - 1) * n;
        for (let k = 0; k < n; k++) sole.tri(ct, e + k, e + ((k + 1) % n));
      }
      sole.orientOutward(t0, sole.triCount, [c[0], H / 2, c[2]]);
    }
  }
}
