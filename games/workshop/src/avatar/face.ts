// 얼굴: 눈(흰자·눈동자·동공·반짝임·속눈썹), 눈썹, 입, 코, 볼 홍조.
// 모두 얼굴 앞면에 얇게 붙인 평평한 모양이다 (그림 파일 없이 색만으로 그린다).
// 눈 깜빡임은 눈 모양을 아래 눈꺼풀 선으로 눌러 모으는 모프로 만든다.
import { boneIndex as bi, type Skeleton, type Vec3 } from './skeleton';
import { FaceSurface } from './body';
import type { HeightField } from './skeleton';
import { clamp, lerp, MeshData, type Weights } from './geom';
import type { FaceSpec } from './spec';
import { darken, lighten, mix, type MaterialDef } from './materials';
import { sv } from './sculpt';

type P2 = [number, number];

const HEAD: Weights = [[bi("head"), 1]];

/** 볼록 다각형 subject를 볼록 다각형 clip 안쪽만 남긴다 (Sutherland–Hodgman). 둘 다 반시계 방향. */
export function clipConvex(subject: P2[], clip: P2[]): P2[] {
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    const inside = (p: P2) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0;
    const inter = (p: P2, q: P2): P2 => {
      const x1 = a[0], y1 = a[1], x2 = b[0], y2 = b[1], x3 = p[0], y3 = p[1], x4 = q[0], y4 = q[1];
      const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4) || 1e-12;
      const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
      return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
    };
    const input = out;
    out = [];
    for (let k = 0; k < input.length; k++) {
      const p = input[k], q = input[(k + 1) % input.length];
      if (inside(q)) {
        if (!inside(p)) out.push(inter(p, q));
        out.push(q);
      } else if (inside(p)) out.push(inter(p, q));
    }
  }
  return out;
}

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
  poly(mat: string, pts: P2[], layer: number, morph?: Morphs): void {
    if (pts.length < 3) return;
    const m = this.mesh(mat);
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const rings = 3;
    const t0 = m.triCount;
    const center = this.add(m, cx, cy, layer, morph);
    const ids: number[][] = [];
    for (let r = 1; r <= rings; r++) {
      const k = r / rings;
      ids.push(pts.map((p) => this.add(m, cx + (p[0] - cx) * k, cy + (p[1] - cy) * k, layer, morph)));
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

  private add(m: MeshData, x: number, y: number, layer: number, morph?: Morphs): number {
    const i = m.vert(this.to3(x, y, layer), HEAD);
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
}

const EYES: Record<FaceSpec['eyeStyle'], EyeShape> = {
  round: { top: 1.18, bottom: 0.95, tilt: 0.06, iris: 0.74, lash: 0.2 },
  sharp: { top: 0.9, bottom: 0.62, tilt: 0.16, iris: 0.68, lash: 0.22 },
  droopy: { top: 1.08, bottom: 0.82, tilt: -0.16, iris: 0.74, lash: 0.19 },
  cat: { top: 0.95, bottom: 0.7, tilt: 0.3, iris: 0.62, lash: 0.24 },
  sleepy: { top: 0.62, bottom: 0.8, tilt: -0.05, iris: 0.76, lash: 0.22 },
};

export interface FaceResult {
  meshes: MeshData[];
  materials: Record<string, MaterialDef>;
}

export function buildFace(sk: Skeleton, f: FaceSpec, skin: string, hairColor: string): FaceResult {
  const d = sk.d;
  const surf = d.surf ?? new FaceSurface(sk);
  const ry = d.headR[1];
  const hc = d.headC;
  const fb = new FaceBuilder(surf, d.headH * 0.0035, d.headH * 0.0022);
  const mats: Record<string, MaterialDef> = {};
  const flat = (key: string, color: string) => {
    mats[key] = { color, flat: true, outline: 0 };
    return key;
  };

  const base = EYES[f.eyeStyle] ?? EYES.round;
  const round = lerp(0.82, 1.18, clamp(f.eyeRound ?? 0.5, 0, 1));
  const shape: EyeShape = {
    top: base.top * round,
    bottom: base.bottom * round,
    tilt: base.tilt + clamp(f.eyeTilt ?? 0, -1, 1) * 0.18,
    iris: base.iris * clamp(f.irisSize ?? 1, 0.75, 1.3),
    lash: base.lash * clamp(f.lashes ?? 1, 0.4, 1.8),
  };
  const { W, ex, ey } = eyeLayout(sk, f);
  const g = (k: string) => sv(f.sculpt, k);
  const ew = 1 + 0.16 * g('eyeWidth');
  const archT = 0.12 - 0.12 * g('upperArch');
  const archB = 0.25 - 0.2 * g('lowerArch');
  const cornerIn = g('innerCorner') * 0.2;
  const cornerOut = g('outerCorner') * 0.2;
  /** 눈 윤곽: 각도 a(0..2π, 0 = 바깥 눈꼬리, π/2 = 위)에서의 로컬 좌표 */
  const lid = (a: number, lift = 0): P2 => {
    const c = Math.cos(a), sn = Math.sin(a);
    let v = sn > 0 ? sn * shape.top * (1 - archT * c * c) + lift : sn * shape.bottom * (1 - archB * Math.max(0, c)) - lift;
    v += cornerIn * Math.max(0, -c) ** 2 + cornerOut * Math.max(0, c) ** 2;
    return [c * (c > 0 ? 1.04 : 0.96), v];
  };
  const lashCol = mix(darken(hairColor, 0.55), '#1b1420', 0.6);

  const sclera = flat('eyeWhite', '#fbfcff');
  const lash = flat('lash', lashCol);
  const hi = flat('eyeHi', '#ffffff');
  const brow = flat('brow', mix(darken(hairColor, 0.25), lashCol, 0.3));
  const mouthLine = flat('mouthLine', '#6b3a3c');
  const mouthIn = flat('mouthIn', '#c2565f');
  const nose = flat('nose', darken(skin, 0.14));
  const blush = flat('blush', mix(skin, '#ff8f9c', 0.45));

  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    const irisHex = side === -1 && f.iris2 ? f.iris2 : f.iris;
    const irisDark = flat(`iris${s}D`, darken(irisHex, 0.55));
    const irisMain = flat(`iris${s}`, irisHex);
    const irisLight = flat(`iris${s}H`, lighten(irisHex, 0.45));
    const pupil = flat(`pupil${s}`, darken(irisHex, 0.8));
    // 이 눈의 로컬 좌표 (u: 바깥쪽 +, v: 위 +) → 얼굴 좌표
    const cx = side * ex;
    const toF = (u: number, v: number): P2 => [cx + side * u * W * ew, ey + v * W + shape.tilt * u * W];
    // 흰자 윤곽 (로컬, 반시계)
    const outline: P2[] = [];
    const N = 28;
    for (let i = 0; i < N; i++) outline.push(lid((i / N) * Math.PI * 2));
    const scl = ccw(outline.map(([u, v]) => toF(u, v)));
    // 감은 눈: 아래 눈꺼풀 쪽 선으로 모은다
    const closeY = (u: number) => ey - shape.bottom * W * 0.35 + shape.tilt * u * W - 0.12 * W * (1 - u * u);
    const localU = (x: number) => ((x - cx) * side) / (W * ew);
    const squash = (k: number) => (x: number, y: number): P2 => {
      const yc = closeY(localU(x));
      return [x, yc + (y - yc) * k];
    };
    const blinkMorph = (k: number): Morphs => ({
      blink: squash(k),
      [side === 1 ? 'blinkLeft' : 'blinkRight']: squash(k),
    });
    // 표정: 웃음(^^), 놀람(눈 크게), 화남(위 눈꺼풀 내려옴), 슬픔(눈꼬리 처짐)
    const happyY = (u: number) => ey - shape.bottom * W * 0.15 + shape.tilt * u * W + 0.3 * W * (1 - u * u);
    const ecx = cx, ecy = ey;
    const expr = (k: number, kHappy: number): Morphs => ({
      ...blinkMorph(k),
      happy: (x, y) => {
        const yc = happyY(localU(x));
        return [x, yc + (y - yc) * kHappy];
      },
      surprised: (x, y) => [ecx + (x - ecx) * 1.1, ecy + (y - ecy) * 1.14],
      angry: (x, y) => [x, y > ecy ? ecy + (y - ecy) * 0.7 - (localU(x) < 0 ? 0.08 * W : 0) : y],
      sad: (x, y) => {
        const u = localU(x);
        return [x, ecy + (y - ecy) * 0.85 - Math.max(0, u) * 0.12 * W];
      },
    });
    const m0 = expr(0.04, 0.04);
    const mLash = expr(0.5, 0.5);

    fb.poly(sclera, scl, 0, m0);
    const irisR = shape.iris;
    const icx = 0.02 + g('irisX') * 0.16, icy = -0.02 * shape.top + g('irisY') * 0.14;
    const iris = (sx: number, sy: number, ox = 0, oy = 0) =>
      ccw(ellipse(icx + ox, icy + oy, irisR * sx, irisR * 1.22 * sy * Math.max(shape.top, 0.9), 22).map(([u, v]) => toF(u, v)));
    fb.poly(irisDark, clipConvex(iris(1, 1), scl), 1, m0);
    fb.poly(irisMain, clipConvex(iris(0.82, 0.8, 0, -0.06), scl), 2, m0);
    fb.poly(irisLight, clipConvex(iris(0.6, 0.34, 0, -0.52 * irisR), scl), 3, m0);
    fb.poly(pupil, clipConvex(iris(0.34 * (1 + 0.45 * g('pupilSize')), 0.42 * (1 + 0.45 * g('pupilSize')), 0, 0.02), scl), 4, m0);
    // 반짝임
    const hl = (u: number, v: number, r: number) => ccw(ellipse(u, v, r, r * 1.1, 12).map(([a, b]) => toF(a, b)));
    // 눈동자 윗부분 그늘 (속눈썹 그림자)
    fb.poly(irisDark, clipConvex(iris(1.02, 0.42, 0, irisR * 0.78), scl), 4, m0);
    const hs = 1 + 0.5 * g('highlight');
    fb.poly(hi, clipConvex(hl(icx - irisR * 0.38, irisR * 0.42, irisR * 0.28 * hs), scl), 5, expr(0.02, 0.02));
    fb.poly(hi, clipConvex(hl(icx + irisR * 0.36, -irisR * 0.48, irisR * 0.12 * hs), scl), 5, expr(0.02, 0.02));
    // 위 속눈썹: 흰자 위쪽 선을 따라, 바깥으로 갈수록 두껍고 끝은 살짝 튀어나온다
    const top: P2[] = [];
    const M = 16;
    for (let i = 0; i <= M; i++) {
      const a = Math.PI * (1 - i / M) * 0.97 + 0.015;
      top.push(toF(...lid(a, 0.04)));
    }
    const flick = 1 + 0.6 * g('lashFlick');
    top.push(toF(1 + 0.2 * flick, shape.top * 0.15 + 0.12 * flick + shape.tilt * 0.4 + cornerOut));
    const lashW = (t: number) => W * shape.lash * (0.45 + 0.9 * Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.05)) * (0.6 + 0.4 * t));
    fb.strip(lash, top, lashW, 6, mLash);
    // 아래 속눈썹 (바깥 쪽만 짧게)
    const bot: P2[] = [];
    for (let i = 0; i <= 6; i++) {
      const a = -0.15 - (i / 6) * 0.9;
      bot.push(toF(...lid(a, 0.02)));
    }
    const ll = g('lowerLash') * 2;
    if (ll > 0.05) fb.strip(lash, bot, (t) => W * 0.06 * ll * (1 - t * 0.6), 6, expr(0.3, 0.3));
    // 쌍꺼풀 선
    const crease: P2[] = [];
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * (0.85 - (i / 10) * 0.62);
      const [cu, cv] = lid(a, 0.22); crease.push(toF(cu * 0.92, cv * 1.0 + Math.sin(a) * shape.top * 0.15));
    }
    fb.strip(lash, crease, (t) => W * 0.035 * Math.sin(Math.PI * t), 1, expr(0.6, 0.6));
    // 눈썹
    const bl = clamp(f.brow === 'thick' ? 1.6 : 1, 0.5, 2);
    const by = ey + W * (shape.top + 0.75 + clamp(f.browHeight ?? 0, -1, 1) * 0.35);
    const bShape: Record<FaceSpec['brow'], { inner: number; outer: number; arch: number }> = {
      soft: { inner: 0, outer: -0.05, arch: 0.18 },
      straight: { inner: 0.02, outer: 0, arch: 0.04 },
      angry: { inner: -0.32, outer: 0.18, arch: 0.05 },
      worried: { inner: 0.3, outer: -0.12, arch: 0.08 },
      thick: { inner: 0, outer: -0.04, arch: 0.12 },
    };
    const bs = bShape[f.brow] ?? bShape.soft;
    const bpts: P2[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const bl2 = 1 + 0.22 * g('browLength');
      const u = lerp(-0.85 * bl2 + 0.3 * g('browGap'), 1.05 * bl2, t);
      const ang = g('browAngle') * 0.28;
      const v = lerp(bs.inner + ang, bs.outer - ang * 0.4, t) + (bs.arch + g('browArch') * 0.14) * Math.sin(Math.PI * t);
      bpts.push([cx + side * u * W, by + v * W]);
    }
    const bmid = cx;
    fb.strip(brow, bpts, (t) => W * 0.11 * bl * clamp(f.browThick ?? 1, 0.5, 2) * (1 - 0.6 * t), 0, {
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
    // 볼 홍조: 짧은 빗금 세 개
    const bsz = 1 + 0.4 * g('blushSize');
    if (f.blush) {
      for (let k = 0; k < 3; k++) {
        const bx = cx + side * (W * 0.1 + k * W * 0.32 * bsz);
        const yy = ey - W * (shape.bottom + 0.55);
        fb.strip(blush, [[bx - side * W * 0.08 * bsz, yy - W * 0.12 * bsz], [bx + side * W * 0.08 * bsz, yy + W * 0.12 * bsz]], () => W * 0.07 * bsz, 0);
      }
    }
  }

  // 코: 작은 그림자 점
  const ny = d.lm ? d.lm.noseY : d.headC[1] - ry * (0.42 - 0.08 * g('noseY')) * d.lowerY;
  const nt = 1 + 0.5 * g('noseTip');
  const nw = 1 + 0.4 * g('noseWidth');
  switch (f.noseStyle ?? 'shadow') {
    case 'shadow':
      fb.poly(nose, ccw(ellipse(W * 0.04, ny - W * 0.05, W * 0.09 * nt * nw, W * 0.05 * nt, 8)), 0);
      break;
    case 'dot':
      fb.poly(nose, ccw(ellipse(0, ny - W * 0.03, W * 0.04 * nt * nw, W * 0.035 * nt, 8)), 0);
      break;
    case 'line':
      fb.strip(nose, [[W * 0.05 * nw, ny + W * 0.22 * nt], [W * 0.09 * nw, ny - W * 0.02], [W * 0.02, ny - W * 0.08 * nt]], () => W * 0.035, 0);
      break;
    default:
      break;
  }

  // 입
  const my = (d.lm ? d.lm.mouthY : hc[1] - ry * lerp(0.6, 0.56, d.slim) * d.lowerY) + clamp(f.mouthHeight ?? 0, -1, 1) * W * 0.35;
  const mw = W * 0.55 * clamp(f.mouthSize ?? 1, 0.5, 1.6);
  const mouthMorph: Morphs = {
    happy: (x, y) => [x * 1.15, my - (my - y) * 1.6 - W * 0.02],
    surprised: (x, y) => [x * 0.75, my + (y - my) * 1.8],
    sad: (x, y) => [x, my + (my - y) * 0.6 - W * 0.03 + (Math.abs(x) / mw) * W * -0.06],
    angry: (x, y) => [x * 0.85, my + (y - my) * 0.3 + (Math.abs(x) / mw) * W * -0.05],
  };
  // 입꼬리·기울기·두께·벌림
  const corner = g('mouthCorner'), tiltM = g('mouthX');
  const thk = 1 + 0.6 * g('mouthThick');
  const opn = 1 + 0.5 * g('mouthOpen');
  const adj = (p: P2): P2 => [p[0], p[1] + corner * W * 0.1 * (p[0] / mw) ** 2 + tiltM * W * 0.08 * (p[0] / mw)];
  const A = (pts: P2[]) => pts.map(adj);
  const curve = (w: number, depth: number, n = 10): P2[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const x = lerp(-w, w, t);
      return [x, my - depth * Math.sin(Math.PI * t)] as P2;
    });
  switch (f.mouth) {
    case 'smile':
      fb.strip(mouthLine, A(curve(mw, W * 0.18)), (t) => W * 0.06 * thk * (0.5 + 0.5 * Math.sin(Math.PI * t)), 1, mouthMorph);
      break;
    case 'small':
      fb.poly(mouthIn, ccw(A(ellipse(0, my, mw * 0.24, W * 0.08 * opn, 12))), 1, mouthMorph);
      break;
    case 'open': {
      const pts: P2[] = [];
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI + (i / 12) * Math.PI; // 아래 반원
        pts.push([Math.cos(a) * mw * 0.65, my + 0.02 * W + Math.sin(a) * W * 0.42 * opn]);
      }
      fb.poly(mouthIn, ccw(A(pts)), 1, mouthMorph);
      fb.strip(mouthLine, A([[-mw * 0.68, my + 0.02 * W], [0, my + 0.02 * W], [mw * 0.68, my + 0.02 * W]]), () => W * 0.05 * thk, 2, mouthMorph);
      break;
    }
    case 'cat': {
      const pts: P2[] = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        const x = lerp(-mw, mw, t);
        pts.push([x, my - W * 0.13 * Math.abs(Math.sin(Math.PI * 2 * t))]);
      }
      fb.strip(mouthLine, A(pts), () => W * 0.055 * thk, 1, mouthMorph);
      break;
    }
    default:
      fb.strip(mouthLine, A(curve(mw * 0.6, 0, 6)), () => W * 0.05 * thk, 1, mouthMorph);
  }

  const meshes = [...fb.meshes.values()];
  for (const m of meshes) m.computeNormals();
  return { meshes, materials: mats };
}

/** 눈 위치: 반너비 W, 중심 x(±ex), 높이 ey. 안경 같은 소품도 이걸로 맞춘다. */
export function eyeLayout(sk: Skeleton, f: FaceSpec): { W: number; ex: number; ey: number } {
  const d = sk.d;
  const [rx, ry] = d.headR;
  const big = clamp(f.eyeSize, 0.6, 1.5) * lerp(1.18, 1, d.slim);
  if (d.lm) {
    const W = d.lm.eyeW * big;
    const ex = d.lm.eyeX * clamp(f.eyeGap, 0.8, 1.2) + (W - d.lm.eyeW) * 0.35;
    const ey = d.lm.eyeY + clamp(f.eyeHeight, -1, 1) * ry * 0.06;
    return { W, ex, ey };
  }
  const W = rx * 0.235 * big;
  const ex = rx * lerp(0.36, 0.38, d.slim) * clamp(f.eyeGap, 0.8, 1.2) + (W - rx * 0.235) * 0.45;
  const ey = d.headC[1] - ry * 0.17 + clamp(f.eyeHeight, -1, 1) * ry * 0.06;
  return { W, ex, ey };
}
