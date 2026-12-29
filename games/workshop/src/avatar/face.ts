// 얼굴: 눈(흰자·눈동자·동공·반짝임·속눈썹), 눈썹, 입, 코, 볼 홍조.
// 눈알은 코드로 그린 그림 한 장, 속눈썹·눈썹·입은 얼굴 앞면에 얇게 붙인 조각, 홍조·입술·코 그늘은 피부 그림에 칠한다.
// 눈 깜빡임은 눈 모양을 아래 눈꺼풀 선으로 눌러 모으는 모프로 만든다.
import { boneIndex as bi, type Skeleton, type Vec3 } from './skeleton';
import { FaceSurface } from './body';
import type { HeightField } from './skeleton';
import { clamp, lerp, MeshData, type Weights } from './geom';
import type { FaceSpec } from './spec';
import { darken, mix, type MaterialDef } from './materials';
import { cached, mix3, mul3, noiseWrap, paint, rgb, step, type RGB } from './texture';
import { sv } from './sculpt';

type P2 = [number, number];

const HEAD: Weights = [[bi("head"), 1]];

const ellipse = (cx: number, cy: number, rx: number, ry: number, n = 20): P2[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry] as P2;
  });

/** 반시계 방향으로 맞춘다 */
const ccw = (p: P2[]): P2[] => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s < 0 ? [...p].reverse() : p;
};

class FaceBuilder {
  meshes = new Map<string, MeshData>();
  constructor(
    private surf: HeightField,
    private base: number,
    private step: number,
  ) {}

  private mesh(mat: string): MeshData {
    let m = this.meshes.get(mat);
    if (!m) {
      m = new MeshData(`face_${mat}`, mat);
      this.meshes.set(mat, m);
    }
    return m;
  }

  private to3(x: number, y: number, layer: number): Vec3 {
    return [x, y, this.surf.z(x, y) + this.base + layer * this.step];
  }

  /** 볼록 다각형을 얼굴에 붙인다. blink: 꼭짓점 하나를 깜빡일 때 옮길 (x,y)를 돌려주는 함수 */
  poly(mat: string, pts: P2[], layer: number, morph?: Morphs, uv?: (x: number, y: number) => P2, rings = 3): void {
    if (pts.length < 3) return;
    const m = this.mesh(mat);
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const t0 = m.triCount;
    const center = this.add(m, cx, cy, layer, morph, uv);
    const ids: number[][] = [];
    for (let r = 1; r <= rings; r++) {
      const k = r / rings;
      ids.push(pts.map((p) => this.add(m, cx + (p[0] - cx) * k, cy + (p[1] - cy) * k, layer, morph, uv)));
    }
    const n = pts.length;
    for (let i = 0; i < n; i++) m.tri(center, ids[0][i], ids[0][(i + 1) % n]);
    for (let r = 0; r + 1 < rings; r++) for (let i = 0; i < n; i++) {
      const a = ids[r][i], b = ids[r][(i + 1) % n], c = ids[r + 1][(i + 1) % n], d = ids[r + 1][i];
      m.tri(a, d, c);
      m.tri(a, c, b);
    }
    this.faceForward(m, t0);
  }

  /** 아래 선 lo와 위 선 up 사이를 채운다 (점 수가 같아야 한다) */
  band(mat: string, lo: P2[], up: P2[], layer: number, morph?: Morphs): void {
    const m = this.mesh(mat);
    const t0 = m.triCount;
    const L = lo.map((p) => this.add(m, p[0], p[1], layer, morph));
    const M = lo.map((p, i) => this.add(m, (p[0] + up[i][0]) / 2, (p[1] + up[i][1]) / 2, layer, morph));
    const U = up.map((p) => this.add(m, p[0], p[1], layer, morph));
    for (const [A, B] of [[L, M], [M, U]]) for (let i = 0; i + 1 < lo.length; i++) {
      m.tri(A[i], A[i + 1], B[i + 1]);
      m.tri(A[i], B[i + 1], B[i]);
    }
    this.faceForward(m, t0);
  }

  /** 선 모양 띠: 중심선 pts, 위치마다 두께 */
  strip(mat: string, pts: P2[], width: (t: number) => number, layer: number, morph?: Morphs): void {
    if (pts.length < 2) return;
    const m = this.mesh(mat);
    const t0 = m.triCount;
    const L: number[] = [];
    const R: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l, ny = dx / l;
      const w = width(i / (pts.length - 1)) / 2;
      L.push(this.add(m, pts[i][0] + nx * w, pts[i][1] + ny * w, layer, morph));
      R.push(this.add(m, pts[i][0] - nx * w, pts[i][1] - ny * w, layer, morph));
    }
    for (let i = 0; i + 1 < pts.length; i++) {
      m.tri(L[i], R[i], R[i + 1]);
      m.tri(L[i], R[i + 1], L[i + 1]);
    }
    this.faceForward(m, t0);
  }

  private add(m: MeshData, x: number, y: number, layer: number, morph?: Morphs, uv?: (x: number, y: number) => P2): number {
    const i = m.vert(this.to3(x, y, layer), HEAD, uv?.(x, y));
    if (morph) {
      for (const [name, fn] of Object.entries(morph)) {
        const [nx, ny] = fn(x, y);
        const p = this.to3(x, y, layer);
        const q = this.to3(nx, ny, layer);
        m.setMorph(name, i, [q[0] - p[0], q[1] - p[1], q[2] - p[2]]);
      }
    }
    return i;
  }

  /** 삼각형이 +Z(앞)를 보게 */
  private faceForward(m: MeshData, t0: number): void {
    for (let t = t0; t < m.triCount; t++) {
      const [a, b, c] = [m.idx[t * 3] * 3, m.idx[t * 3 + 1] * 3, m.idx[t * 3 + 2] * 3];
      const P = m.pos;
      const nz = (P[b] - P[a]) * (P[c + 1] - P[a + 1]) - (P[b + 1] - P[a + 1]) * (P[c] - P[a]);
      if (nz < 0) {
        const k = t * 3;
        [m.idx[k + 1], m.idx[k + 2]] = [m.idx[k + 2], m.idx[k + 1]];
      }
    }
  }
}

type Morphs = Record<string, (x: number, y: number) => P2>;

interface EyeShape {
  /** 위 눈꺼풀 높이, 아래 높이 (눈 반너비 기준) */
  top: number;
  bottom: number;
  /** 바깥 눈꼬리 올라감 (+) / 처짐 (-) */
  tilt: number;
  /** 눈동자 크기 */
  iris: number;
  /** 속눈썹 두께 */
  lash: number;
  /** 위 눈꺼풀에서 가장 높은 곳 (- 안쪽 ~ + 바깥쪽) */
  peak: number;
}

const EYES: Record<FaceSpec['eyeStyle'], EyeShape> = {
  round: { top: 0.94, bottom: 0.7, tilt: 0.05, iris: 0.71, lash: 0.2, peak: -0.05 },
  sharp: { top: 0.72, bottom: 0.5, tilt: 0.15, iris: 0.62, lash: 0.21, peak: 0.1 },
  droopy: { top: 0.86, bottom: 0.64, tilt: -0.12, iris: 0.7, lash: 0.19, peak: -0.2 },
  cat: { top: 0.8, bottom: 0.56, tilt: 0.24, iris: 0.62, lash: 0.23, peak: 0.2 },
  sleepy: { top: 0.54, bottom: 0.6, tilt: -0.02, iris: 0.68, lash: 0.22, peak: 0 },
};

export interface FaceResult {
  meshes: MeshData[];
  materials: Record<string, MaterialDef>;
  /** 피부 그림에 부드럽게 칠할 것 (홍조, 눈두덩, 입술, 코 그늘) */
  skinPaint: (x: number, y: number, c: RGB) => RGB;
  /** 위 함수가 쓰는 값들 (그림 기억용 이름) */
  paintKey: string;
  /** 피부 그림 전체에 곱할 색 (앞에서 본 그림, 있으면) */
  overlay?: (fr: { x0: number; x1: number; y0: number; y1: number }, w: number, h: number) => Float32Array;
}

/** 눈알 하나를 그린다: 흰자, 위 눈꺼풀 그늘, 눈동자(테두리·색 번짐·동공·반짝임). 좌표는 눈 반너비를 1로 둔 값. */
interface EyePaint {
  hex: string;
  /** +1 = 캐릭터 왼눈. 반짝임이 두 눈 모두 같은 쪽에 오게 */
  side: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  pupil: number;
  shine: number;
  lid: (u: number) => number;
}
const EYE_SPAN = 1.3;

function eyeImage(p: EyePaint, key: string) {
  return cached(`eye:${key}`, () => {
    const base = rgb(p.hex);
    const lum = 0.3 * base[0] + 0.59 * base[1] + 0.11 * base[2];
    const deep = mix3(mul3(base, base), [0.07, 0.04, 0.16], 0.55); // 짙은 테두리·윗그늘
    const bright = mix3(base, [1, 1, 1], lum > 0.6 ? 0.55 : 0.42);
    const glow = mix3(mix3(base, [0.75, 0.95, 1], 0.35), [1, 1, 1], 0.35);
    const pupil = mix3(deep, [0.02, 0.01, 0.05], 0.72);
    const hx = -0.34 * p.side; // 화면에서 늘 같은 쪽 위
    return paint(384, 384, (tu, tv) => {
      const u = (tu * 2 - 1) * EYE_SPAN;
      const v = (1 - tv * 2) * EYE_SPAN;
      const under = p.lid(u) - v; // 위 눈꺼풀에서 내려온 거리
      let c: RGB = mix3([1, 1, 1], [0.9, 0.9, 0.96], step(0.55, 1.05, Math.abs(u)));
      c = mix3(c, [0.66, 0.64, 0.8], step(0.36, 0.2, under) * 0.85);
      const dx = (u - p.cx) / p.rx;
      const dy = (v - p.cy) / p.ry;
      const r = Math.hypot(dx, dy);
      if (r < 1.06) {
        const a = Math.atan2(dy, dx);
        let i = mix3(bright, base, step(-0.75, 0.0, dy));
        i = mix3(i, deep, step(-0.05, 0.95, dy) * 0.82);
        // 가운데에서 뻗는 결
        const ray = noiseWrap((a / (Math.PI * 2)) * 44, 44, 3) * 0.6 + noiseWrap((a / (Math.PI * 2)) * 90, 90, 7) * 0.4;
        i = mix3(i, dy < 0.1 ? bright : deep, (ray - 0.42) * 0.55 * step(0.25, 0.55, r) * step(0.98, 0.75, r));
        // 아래쪽에 맺힌 빛
        const g = step(0.42, 0.62, r) * step(0.9, 0.7, r) * step(0.15, -0.55, dy);
        i = mix3(i, glow, g * 0.75);
        // 짙은 테두리
        i = mix3(i, deep, step(0.8, 0.94, r) * (0.72 + 0.28 * step(-0.6, 0.4, dy)));
        // 동공
        const rp = Math.hypot(dx / (0.39 * p.pupil), (dy - 0.02) / (0.43 * p.pupil));
        i = mix3(i, pupil, step(1.12, 0.86, rp));
        i = mix3(i, mix3(deep, base, 0.5), step(1.5, 1.12, rp) * step(1.0, 1.14, rp) * 0.5);
        // 속눈썹 그늘
        i = mix3(i, mul3(i, [0.42, 0.4, 0.6]), step(0.44, 0.24, under));
        c = mix3(c, i, step(1.03, 0.975, r));
        // 반짝임: 큰 것 하나, 맞은편 아래 작은 것 하나, 옅은 색 빛 하나
        const s = p.shine;
        const h1 = Math.hypot((dx - hx) / (0.27 * s), (dy - 0.4) / (0.25 * s) + (dx - hx) * 0.35);
        const h2 = Math.hypot((dx + hx * 1.15) / (0.12 * s), (dy + 0.42) / (0.11 * s));
        const h3 = Math.hypot((dx - hx * 0.9) / (0.11 * s), (dy - 0.02) / (0.08 * s));
        c = mix3(c, [1, 1, 1], step(1.1, 0.9, h1));
        c = mix3(c, [1, 1, 1], step(1.18, 0.82, h2) * 0.92);
        c = mix3(c, glow, step(1.3, 0.6, h3) * 0.8);
      }
      return c;
    });
  }, true);
}

export function buildFace(sk: Skeleton, f: FaceSpec, skin: string, hairColor: string): FaceResult {
  const d = sk.d;
  const surf = d.surf ?? new FaceSurface(sk);
  const ry = d.headR[1];
  const hc = d.headC;
  const fb = new FaceBuilder(surf, d.headH * 0.0022, d.headH * 0.0016);
  const mats: Record<string, MaterialDef> = {};
  const flat = (key: string, color: string) => {
    mats[key] = { color, flat: true, outline: 0 };
    return key;
  };

  const base = EYES[f.eyeStyle] ?? EYES.round;
  const round = lerp(0.8, 1.2, clamp(f.eyeRound ?? 0.5, 0, 1));
  const shape: EyeShape = {
    top: base.top * round,
    bottom: base.bottom * round,
    tilt: base.tilt + clamp(f.eyeTilt ?? 0, -1, 1) * 0.18,
    iris: base.iris * clamp(f.irisSize ?? 1, 0.75, 1.3),
    lash: base.lash * clamp(f.lashes ?? 1, 0.4, 1.8),
    peak: base.peak,
  };
  const { W, ex, ey } = eyeLayout(sk, f);
  const g = (k: string) => sv(f.sculpt, k);
  const ew = 1 + 0.16 * g('eyeWidth');
  const pTop = 2.2 - 0.6 * g('upperArch');
  const pBot = 2.35 - 0.7 * g('lowerArch');
  const cornerIn = g('innerCorner') * 0.2;
  const cornerOut = g('outerCorner') * 0.2;
  // 눈머리는 살짝 낮고 눈꼬리는 살짝 높다
  const cornerY = (u: number) => lerp(-0.1 + cornerIn, 0.03 + cornerOut, (u + 1) / 2);
  const bulge = (u: number, pk: number, p: number) => {
    const s = clamp(u > pk ? (u - pk) / (1 - pk) : (u - pk) / (1 + pk), -1, 1);
    return Math.pow(1 - Math.pow(Math.abs(s), p), 1 / 1.7);
  };
  /** 위·아래 눈꺼풀 선 (u: 눈머리 -1 ~ 눈꼬리 +1) */
  const lidT = (u: number) => lerp(cornerY(u), shape.top, bulge(u, shape.peak, pTop));
  const lidB = (u: number) => lerp(cornerY(u), -shape.bottom, bulge(u, 0.12, pBot));
  /** 선을 고르게 나누기 위한 u (양 끝에서 촘촘하게) */
  const us = (n: number) => Array.from({ length: n + 1 }, (_, i) => -Math.cos((Math.PI * i) / n));

  const lashCol = mix(darken(hairColor, 0.62), '#1a1118', 0.62);
  const lash = flat('lash', lashCol);
  const lashSoft = flat('lashSoft', mix(lashCol, darken(skin, 0.35), 0.5));
  const crease = flat('crease', mix(darken(mix(skin, '#c0605a', 0.4), 0.16), lashCol, 0.12));
  const brow = flat('brow', mix(darken(hairColor, 0.22), lashCol, 0.22));
  const mouthLine = flat('mouthLine', mix('#8e3b3f', darken(skin, 0.55), 0.35));
  const mouthIn = flat('mouthIn', '#a8434f');
  const tongue = flat('tongue', '#e2878a');
  const teeth = flat('teeth', '#fdf8f6');
  const nose = flat('nose', darken(mix(skin, '#c0605a', 0.35), 0.12));

  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    const irisHex = side === -1 && f.iris2 ? f.iris2 : f.iris;
    // 이 눈의 로컬 좌표 (u: 바깥쪽 +, v: 위 +) → 얼굴 좌표
    const cx = side * ex;
    const toF = (u: number, v: number): P2 => [cx + side * u * W * ew, ey + v * W + shape.tilt * u * W];
    const localU = (x: number) => ((x - cx) * side) / (W * ew);
    const localV = (x: number, y: number) => (y - ey - shape.tilt * localU(x) * W) / W;
    // 감은 눈: 아래 눈꺼풀 쪽 선으로 모은다
    const closeY = (u: number) => ey - shape.bottom * W * 0.42 + shape.tilt * 0.5 * u * W - 0.17 * W * (1 - u * u);
    const squash = (k: number) => (x: number, y: number): P2 => {
      const yc = closeY(localU(x));
      return [x, yc + (y - yc) * k];
    };
    const blinkMorph = (k: number): Morphs => ({
      blink: squash(k),
      [side === 1 ? 'blinkLeft' : 'blinkRight']: squash(k),
    });
    // 표정: 웃음(^^), 놀람(눈 크게), 화남(위 눈꺼풀 내려옴), 슬픔(눈꼬리 처짐)
    const happyY = (u: number) => ey - shape.bottom * W * 0.25 + shape.tilt * u * W + 0.34 * W * (1 - u * u);
    const ecx = cx, ecy = ey;
    const expr = (k: number, kHappy: number): Morphs => ({
      ...blinkMorph(k),
      happy: (x, y) => {
        const yc = happyY(localU(x));
        return [x, yc + (y - yc) * kHappy];
      },
      surprised: (x, y) => [ecx + (x - ecx) * 1.06, ecy + (y - ecy) * 1.16],
      angry: (x, y) => [x, y > ecy ? ecy + (y - ecy) * 0.76 - Math.max(0, -localU(x)) * 0.14 * W : y],
      sad: (x, y) => {
        const u = localU(x);
        return [x, ecy + (y - ecy) * 0.86 - Math.max(0, u) * 0.14 * W];
      },
    });

    // ---------- 눈알 (그림 한 장) ----------
    const irisR = shape.iris;
    const irisRy = irisR * (shape.top > 0.65 ? 1.2 : 1.1);
    const icx = -0.02 + g('irisX') * 0.16;
    const icy = Math.min(0.05, shape.top - irisRy * 0.86) + g('irisY') * 0.14;
    const ep: EyePaint = {
      hex: irisHex, side, cx: icx, cy: icy, rx: irisR / ew, ry: irisRy,
      pupil: 1 + 0.45 * g('pupilSize'), shine: 1 + 0.5 * g('highlight'), lid: lidT,
    };
    const key = [irisHex, side, icx, icy, ep.rx, irisRy, ep.pupil, ep.shine, shape.top, shape.peak, pTop, cornerIn, cornerOut].map((v) => (typeof v === 'number' ? v.toFixed(3) : v)).join(',');
    mats[`eye${s}`] = { color: '#ffffff', flat: true, outline: 0, tex: eyeImage(ep, key) };
    const ring = us(22);
    const outline = ccw([...ring.map((u) => toF(u, lidT(u) + 0.03)), ...ring.slice(1, -1).reverse().map((u) => toF(u, lidB(u)))]);
    fb.poly(`eye${s}`, outline, 0, expr(0.01, 0.01), (x, y) => [(localU(x) / EYE_SPAN + 1) / 2, (1 - localV(x, y) / EYE_SPAN) / 2], 6);

    // ---------- 위 속눈썹: 눈꺼풀 선 위로 두께가 붙고, 눈꼬리에서 날렵하게 빠진다 ----------
    const flick = 1 + 0.7 * g('lashFlick');
    // 속눈썹은 눈꺼풀 선을 그대로 따라 내려간다 (두께 유지)
    const follow = (close: (u: number) => number, keep: number, up = 0) => (x: number, y: number): P2 => {
      const u = localU(x);
      const L = ey + W * (lidT(clamp(u, -1, 1)) + shape.tilt * u);
      const over = Math.max(0, Math.abs(u) - 1); // 눈꼬리 날개는 덜 움직인다
      return [x, lerp(close(clamp(u, -1, 1)) + (y - L) * keep + up * W, y, clamp(over * 1.2, 0, 0.6))];
    };
    const lashExpr = (keep: number, up = 0): Morphs => ({
      ...expr(1, 1),
      blink: follow(closeY, keep, up),
      [side === 1 ? 'blinkLeft' : 'blinkRight']: follow(closeY, keep, up),
      happy: follow(happyY, keep, up),
    });
    const mLash = lashExpr(0.85);
    const lw = shape.lash;
    const thickAt = (u: number) => lw * (0.3 + 0.75 * step(-1, 0.1, u) + 0.12 * step(0.2, 0.9, u)) * (0.5 + 0.5 * step(-1.02, -0.8, u));
    const lo: P2[] = [], up: P2[] = [];
    for (const u of us(26)) {
      const e = 1e-3;
      const sl = (lidT(clamp(u + e, -1, 1)) - lidT(clamp(u - e, -1, 1))) / (2 * e);
      const n = Math.hypot(sl, 1);
      const w = thickAt(u);
      const nx = clamp(-sl / n, -0.75, 0.75), ny = Math.sqrt(1 - nx * nx);
      lo.push(toF(u, lidT(u) - 0.02));
      up.push(toF(u + nx * w * 0.8, lidT(u) + ny * w));
    }
    // 눈꼬리 날개
    const tipU = 1.1 + 0.16 * flick;
    const tipV = cornerY(1) + 0.16 + 0.12 * flick;
    lo.push(toF(1.03, cornerY(1) - 0.045), toF((1.03 + tipU) / 2, (cornerY(1) - 0.02 + tipV) / 2 - 0.035), toF(tipU, tipV));
    up.push(toF(1.05 + lw * 0.25, cornerY(1) + lw * 0.95 + 0.1), toF((1.06 + tipU) / 2 + 0.01, (cornerY(1) + lw * 0.9 + tipV) / 2 + 0.05), toF(tipU, tipV));
    fb.band(lash, lo, up, 2, mLash);
    // 삐친 가닥
    const hair = (u0: number, du: number, dv: number, w: number) => {
      const v0 = lidT(clamp(u0, -1, 1)) + thickAt(u0) * 0.6;
      fb.strip(lash, [toF(u0, v0), toF(u0 + du * 0.55, v0 + dv * 0.45), toF(u0 + du, v0 + dv)], (t) => W * w * (1 - t * 0.96), 2, mLash);
    };
    hair(0.86, 0.2 * flick, 0.2 * flick, 0.12 * (lw / 0.2));
    hair(0.62, 0.15 * flick, 0.21 * flick, 0.1 * (lw / 0.2));
    // 아래 속눈썹: 바깥쪽 절반만 가늘게
    const ll = g('lowerLash') * 2;
    if (ll > 0.05) {
      const bot: P2[] = [];
      for (let i = 0; i <= 10; i++) {
        const u = lerp(0.98, -0.25, i / 10);
        bot.push(toF(u, lidB(u) - 0.012));
      }
      fb.strip(lashSoft, bot, (t) => W * 0.062 * ll * (1 - t * 0.85), 1, expr(0.02, 0.02));
    }
    // 쌍꺼풀 선
    const cr: P2[] = [];
    for (let i = 0; i <= 14; i++) {
      const u = lerp(-0.66, 1.0, i / 14);
      cr.push(toF(u, lidT(u) + thickAt(u) + 0.12 + 0.05 * step(-0.2, 1, u)));
    }
    fb.strip(crease, cr, (t) => W * 0.045 * Math.sin(Math.PI * Math.pow(t, 0.8)), 0, lashExpr(1, 0.12));

    // ---------- 눈썹 ----------
    const bl = clamp(f.brow === 'thick' ? 1.6 : 1, 0.5, 2);
    const by = ey + W * (Math.max(shape.top, 0.72) + 0.62 + clamp(f.browHeight ?? 0, -1, 1) * 0.35);
    const bShape: Record<FaceSpec['brow'], { inner: number; outer: number; arch: number }> = {
      soft: { inner: -0.02, outer: -0.08, arch: 0.17 },
      straight: { inner: 0.0, outer: 0.02, arch: 0.05 },
      angry: { inner: -0.32, outer: 0.18, arch: 0.05 },
      worried: { inner: 0.24, outer: -0.14, arch: 0.08 },
      thick: { inner: 0, outer: -0.04, arch: 0.12 },
    };
    const bs = bShape[f.brow] ?? bShape.soft;
    const bpts: P2[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const bl2 = 1 + 0.22 * g('browLength');
      const u = lerp(-0.8 * bl2 + 0.3 * g('browGap'), 1.08 * bl2, t);
      const ang = g('browAngle') * 0.28;
      const v = lerp(bs.inner + ang, bs.outer - ang * 0.4, t) + (bs.arch + g('browArch') * 0.14) * Math.sin(Math.PI * Math.pow(t, 1.25));
      bpts.push([cx + side * u * W, by + v * W]);
    }
    const bmid = cx;
    fb.strip(brow, bpts, (t) => W * 0.14 * bl * clamp(f.browThick ?? 1, 0.5, 2) * (0.62 + 0.38 * step(0, 0.16, t)) * (1 - 0.88 * Math.pow(t, 1.7)), 0, {
      angry: (x, y) => {
        const u = ((x - bmid) * side) / W;
        return [x, y - (0.25 - 0.18 * u) * W * 0.6];
      },
      sad: (x, y) => {
        const u = ((x - bmid) * side) / W;
        return [x, y + (0.2 - 0.2 * u) * W * 0.6];
      },
      surprised: (x, y) => [x, y + W * 0.22],
    });
  }

  // ---------- 코: 그림자는 피부 그림에, 점·선은 얇은 조각으로 ----------
  const ny = d.lm ? d.lm.noseY : d.headC[1] - ry * (0.42 - 0.08 * g('noseY')) * d.lowerY;
  const nt = 1 + 0.5 * g('noseTip');
  const nw = 1 + 0.4 * g('noseWidth');
  switch (f.noseStyle ?? 'shadow') {
    case 'dot':
      fb.poly(nose, ccw(ellipse(0, ny - W * 0.1, W * 0.045 * nt * nw, W * 0.032 * nt, 12)), 0);
      break;
    case 'line':
      fb.strip(nose, [[W * 0.03 * nw, ny + W * 0.26 * nt], [W * 0.075 * nw, ny + W * 0.08], [W * 0.1 * nw, ny - W * 0.06], [W * 0.02, ny - W * 0.13 * nt]], (t) => W * 0.045 * Math.sin(Math.PI * (0.12 + 0.8 * t)), 0);
      break;
    default:
      break;
  }

  // 입
  const my = (d.lm ? d.lm.mouthY : hc[1] - ry * lerp(0.6, 0.56, d.slim) * d.lowerY) + clamp(f.mouthHeight ?? 0, -1, 1) * W * 0.35;
  const mw = W * 0.55 * clamp(f.mouthSize ?? 1, 0.5, 1.6);
  /** 입 표정. mid(x): 선으로 그린 입은 선의 가운데 높이 (두께가 눌리거나 뒤집히지 않게) */
  const mouthMorphs = (mid?: (x: number) => number): Morphs => {
    const line = (k: number, shift: (x: number) => number) => (y: number, x: number) => {
      const c = mid ? mid(x) : my;
      return my + (c - my) * k + shift(x) + (y - c) * (mid ? 1 : Math.abs(k));
    };
    const happy = line(1.6, () => -W * 0.02);
    const surprised = line(1.8, () => 0);
    const sad = line(mid ? -0.6 : 0.6, (x) => -W * 0.05 - (Math.abs(x) / mw) * W * 0.05);
    const angry = line(0.3, (x) => (Math.abs(x) / mw) * W * -0.06);
    return {
      happy: (x, y) => [x * 1.15, happy(y, x)],
      surprised: (x, y) => [x * 0.75, surprised(y, x)],
      sad: (x, y) => [x, sad(y, x)],
      angry: (x, y) => [x * 0.85, angry(y, x)],
    };
  };
  const mouthMorph = mouthMorphs();
  // 입꼬리·기울기·두께·벌림
  const corner = g('mouthCorner'), tiltM = g('mouthX');
  const thk = 1 + 0.5 * g('mouthThick');
  const opn = 1 + 0.5 * g('mouthOpen');
  const adj = (p: P2): P2 => [p[0], p[1] + corner * W * 0.1 * (p[0] / mw) ** 2 + tiltM * W * 0.08 * (p[0] / mw)];
  const A = (pts: P2[]) => pts.map(adj);
  const curve = (w: number, depth: number, n = 10): P2[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const x = lerp(-w, w, t);
      return [x, my - depth * Math.sin(Math.PI * t)] as P2;
    });
  const lineW = (t: number) => W * 0.062 * thk * (0.35 + 0.65 * Math.pow(Math.sin(Math.PI * t), 0.6));
  /** 벌린 입: 윗선 + 안쪽(어두운 색) + 윗니 + 혀 */
  const openMouth = (hw: number, depth: number, sag: number) => {
    const n = 20;
    const yT = (x: number) => my + W * 0.06 - sag * (1 - (x / hw) ** 2);
    const yB = (x: number) => yT(x) - depth * Math.pow(Math.max(0, 1 - Math.abs(x / hw) ** 2.3), 0.62);
    const xs = Array.from({ length: n + 1 }, (_, i) => -hw * Math.cos((Math.PI * i) / n));
    const T = A(xs.map((x) => [x, yT(x)] as P2)), B = A(xs.map((x) => [x, yB(x)] as P2));
    fb.band(mouthIn, B, T, 0, mouthMorph);
    const tz = Math.min(depth * 0.26, W * 0.09);
    fb.band(teeth, A(xs.map((x) => [x * 0.86, Math.max(yB(x * 0.86), yT(x * 0.86) - tz)] as P2)), A(xs.map((x) => [x * 0.86, yT(x * 0.86)] as P2)), 1, mouthMorph);
    fb.band(tongue, A(xs.map((x) => [x * 0.66, yB(x * 0.66)] as P2)), A(xs.map((x) => [x * 0.66, Math.max(yB(x * 0.66), yB(0) + depth * 0.36 * (1 - (x / hw) ** 2))] as P2)), 1, mouthMorph);
    fb.strip(mouthLine, T, (t) => W * 0.055 * thk * (0.6 + 0.4 * Math.sin(Math.PI * t)), 2, mouthMorph);
    fb.strip(mouthLine, B.slice(3, -3), (t) => W * 0.03 * thk * Math.sin(Math.PI * t), 2, mouthMorph);
  };
  switch (f.mouth) {
    case 'smile':
      fb.strip(mouthLine, A(curve(mw * 0.82, W * 0.13, 16)), lineW, 1, mouthMorphs((x) => adj([x, my - W * 0.13 * Math.sin((Math.PI * (clamp(x / (mw * 0.82), -1, 1) + 1)) / 2)])[1]));
      break;
    case 'small':
      openMouth(mw * 0.34, W * 0.2 * opn, W * 0.01);
      break;
    case 'open':
      openMouth(mw * 0.78, W * 0.46 * opn, W * 0.05);
      break;
    case 'cat': {
      const pts: P2[] = [];
      for (let i = 0; i <= 28; i++) {
        const t = i / 28;
        const x = lerp(-mw * 0.85, mw * 0.85, t);
        pts.push([x, my - W * 0.14 * Math.pow(Math.abs(Math.sin(Math.PI * 2 * t)), 0.8) + W * 0.05]);
      }
      fb.strip(mouthLine, A(pts), (t) => W * 0.055 * thk * (0.5 + 0.5 * Math.sin(Math.PI * t)), 1, mouthMorphs(() => my));
      break;
    }
    default:
      fb.strip(mouthLine, A(curve(mw * 0.6, -W * 0.02, 10)), lineW, 1, mouthMorphs((x) => adj([x, my])[1]));
  }

  // ---------- 피부 그림에 칠할 것 ----------
  const bk = 1 + 0.4 * g('blushSize');
  const blushC: RGB = mul3(rgb(skin), [1, 0.7, 0.68]);
  const lipC: RGB = mul3(rgb(skin), [0.98, 0.72, 0.7]);
  const lidC: RGB = mul3(rgb(skin), [0.97, 0.78, 0.76]);
  const noseC: RGB = mul3(rgb(skin), [0.93, 0.68, 0.64]);
  const noseShadow = (f.noseStyle ?? 'shadow') === 'shadow';
  // 아주 옅은 곳은 0으로 쳐서 빨리 지나간다
  const gauss = (a: number, b: number) => {
    const q = a * a + b * b;
    return q > 5.5 ? 0 : Math.exp(-q);
  };
  const tint = (c: RGB, to: RGB, k: number): RGB => (k > 0 ? mix3(c, to, k) : c);
  const skinPaint = (x: number, y: number, c0: RGB): RGB => {
    let c = c0;
    const ax = Math.abs(x);
    // 볼
    if (f.blush) c = tint(c, blushC, 0.62 * gauss((ax - ex * 1.08) / (W * 0.72 * bk), (y - (ey - W * (shape.bottom + 0.5))) / (W * 0.36 * bk)));
    // 눈두덩과 눈 밑
    const u = (ax - ex) / (W * ew);
    const v = (y - ey - shape.tilt * u * W) / W;
    c = tint(c, lidC, 0.55 * gauss(u / 1.0, (v - shape.top * 0.8) / 0.42));
    c = tint(c, lidC, 0.4 * gauss((u - 0.5) / 0.6, (v + shape.bottom + 0.02) / 0.16));
    // 입술
    c = tint(c, lipC, 0.5 * gauss(x / (mw * 0.55), (y - (my - W * 0.17)) / (W * 0.12)) * (f.mouth === 'open' ? 0.4 : 1));
    c = tint(c, noseC, 0.32 * gauss(x / (mw * 0.3), (y - (my - W * 0.42)) / (W * 0.05)) * (f.mouth === 'open' ? 0 : 1));
    // 코 밑 그늘과 코끝
    if (noseShadow) {
      c = tint(c, noseC, 0.95 * step(1.15, 0.6, Math.hypot((x - W * 0.035) / (W * 0.13 * nw), (y - (ny - W * 0.17)) / (W * 0.055 * nt))));
      c = tint(c, noseC, 0.3 * gauss((x - W * 0.09 * nw) / (W * 0.06), (y - ny) / (W * 0.2)));
    }
    return c;
  };
  const paintKey = [skin, f.blush, ex, ey, W, ew, bk, shape.top, shape.bottom, shape.tilt, mw, my, ny, nt, nw, f.noseStyle, f.mouth].map((v) => (typeof v === 'number' ? v.toFixed(4) : String(v))).join(',');

  const meshes = [...fb.meshes.values()];
  for (const m of meshes) m.computeNormals();
  return { meshes, materials: mats, skinPaint, paintKey };
}

/** 눈 위치: 반너비 W, 중심 x(±ex), 높이 ey. 안경 같은 소품도 이걸로 맞춘다. */
export function eyeLayout(sk: Skeleton, f: FaceSpec): { W: number; ex: number; ey: number } {
  const d = sk.d;
  if (d.eye) return d.eye;
  const [rx, ry] = d.headR;
  const big = clamp(f.eyeSize, 0.6, 1.5) * lerp(1.18, 1, d.slim);
  if (d.lm) {
    const W = d.lm.eyeW * 1.07 * big;
    const ex = d.lm.eyeX * 0.925 * clamp(f.eyeGap, 0.8, 1.2) + (W - d.lm.eyeW) * 0.35;
    const ey = d.lm.eyeY + clamp(f.eyeHeight, -1, 1) * ry * 0.06;
    return { W, ex, ey };
  }
  const W = rx * 0.235 * big;
  const ex = rx * lerp(0.36, 0.38, d.slim) * clamp(f.eyeGap, 0.8, 1.2) + (W - rx * 0.235) * 0.45;
  const ey = d.headC[1] - ry * 0.17 + clamp(f.eyeHeight, -1, 1) * ry * 0.06;
  return { W, ex, ey };
}
