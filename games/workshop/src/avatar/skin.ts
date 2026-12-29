// 피부 그림: 얼굴 앞에서 비춘 그림 한 장에 홍조·입술·코 그늘과 앞머리 그림자, 턱 밑 그늘을 칠한다.
// 몸의 다른 곳은 그림 가장자리의 피부색을 쓴다.
import type { Skeleton } from './skeleton';
import { MeshData, smooth } from './geom';
import type { FaceResult } from './face';
import { hexToRgb, mix, rgbToHex, type MaterialDef } from './materials';
import { cached, mix3, mul3, paint, rgb, type RGB } from './texture';

const TW = 512;
const TH = 768;

interface Frame { x0: number; x1: number; y0: number; y1: number }

function frameOf(sk: Skeleton): Frame {
  const d = sk.d;
  const w = d.headR[0] * 1.22;
  return { x0: d.headC[0] - w, x1: d.headC[0] + w, y0: d.neckY - d.headH * 0.12, y1: d.headC[1] + d.headR[1] * 0.92 };
}

/** 머리카락이 이마와 볼에 드리우는 그림자: 다발을 빛 방향으로 살짝 내려 얼굴에 비춘다 */
function hairMask(fr: Frame, sk: Skeleton, hair: MeshData[]): Float32Array {
  const w = TW >> 1, h = TH >> 1;
  const m = new Float32Array(w * h);
  const d = sk.d;
  const dy = d.headH * 0.034;
  const dx = -d.headH * 0.012;
  const zMin = d.headC[2] + d.headR[2] * 0.35;
  const X = (x: number) => ((x + dx - fr.x0) / (fr.x1 - fr.x0)) * w;
  const Y = (y: number) => ((fr.y1 - (y - dy)) / (fr.y1 - fr.y0)) * h;
  for (const g of hair) {
    const P = g.pos;
    for (let t = 0; t < g.idx.length; t += 3) {
      const [a, b, c] = [g.idx[t] * 3, g.idx[t + 1] * 3, g.idx[t + 2] * 3];
      if (P[a + 2] < zMin || P[b + 2] < zMin || P[c + 2] < zMin || Math.min(P[a + 1], P[b + 1], P[c + 1]) < fr.y0) continue;
      const ax = X(P[a]), ay = Y(P[a + 1]), bx = X(P[b]), by = Y(P[b + 1]), cx = X(P[c]), cy = Y(P[c + 1]);
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-6) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
        const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        if (w0 >= 0 && w1 >= 0 && w0 + w1 <= 1) m[y * w + x] = 1;
      }
    }
  }
  // 가장자리를 한 번 부드럽게
  const o = new Float32Array(m.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += m[Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))];
    o[y * w + x] = s / 9;
  }
  return o;
}

/** 그늘 색: 붉은 기가 도는 따뜻한 그늘 */
export const skinShade = (skin: string): string => rgbToHex(mul3(hexToRgb(skin), [0.955, 0.8, 0.785]));

export function skinMaterial(sk: Skeleton, skin: string, face: FaceResult, hair: MeshData[]): MaterialDef {
  const fr = frameOf(sk);
  const d = sk.d;
  const mask = hairMask(fr, sk, hair);
  let hash = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) hash = (hash * 31 + i + ((mask[i] * 9) | 0)) | 0;
  const base = rgb(skin);
  // 그늘진 피부도 주변광은 받으므로, 칠하는 그림자는 재질 그늘보다 조금 밝게
  const shade = mix3(rgb(skinShade(skin)), base, 0.24);
  const key = `skin:${face.paintKey}:${hash}:${fr.x0.toFixed(4)},${fr.y0.toFixed(4)},${fr.y1.toFixed(4)},${d.chinY.toFixed(4)}`;
  const mw = TW >> 1, mh = TH >> 1;
  const W = face.overlay ? 768 : TW, H = face.overlay ? 1152 : TH;
  const tex = cached(key, () => {
    const over = face.overlay?.(fr, W, H);
    return paint(W, H, (u, v) => {
      // 가장자리는 늘 맨 피부색 (몸 전체가 이 색을 쓴다)
      const edge = Math.min(1, Math.min(u, 1 - u) * 24, Math.min(v, 1 - v) * 24);
      if (edge < 0.06) return base;
      const x = fr.x0 + (fr.x1 - fr.x0) * u;
      const y = fr.y1 - (fr.y1 - fr.y0) * v;
      let c: RGB = face.skinPaint(x, y, base);
      if (over) {
        const o = (Math.min(H - 1, (v * H) | 0) * W + Math.min(W - 1, (u * W) | 0)) * 3;
        if (over[o + 1] < 1) c = [c[0] * over[o], c[1] * over[o + 1], c[2] * over[o + 2]];
      }
      // 앞머리 그림자
      const mx = u * mw - 0.5, my = v * mh - 0.5;
      const ix = Math.max(0, Math.min(mw - 2, Math.floor(mx))), iy = Math.max(0, Math.min(mh - 2, Math.floor(my)));
      const ax = mx - ix, ay = my - iy;
      const s = (mask[iy * mw + ix] * (1 - ax) + mask[iy * mw + ix + 1] * ax) * (1 - ay) + (mask[(iy + 1) * mw + ix] * (1 - ax) + mask[(iy + 1) * mw + ix + 1] * ax) * ay;
      if (s > 0) c = mix3(c, shade, s * (1 - smooth(d.headR[0] * 0.56, d.headR[0] * 0.78, Math.abs(x - d.headC[0]))));
      // 턱이 목에 드리우는 그림자 (아래 끝은 둥글게)
      if (Math.abs(x) < d.neckR * 2.2 && y < d.chinY + d.headH * 0.4) {
        const lo = d.chinY - d.headH * 0.2 + (x * x) / d.headH * 1.1;
        const k = smooth(-d.headH * 0.0, -d.headH * 0.03, y - d.chinY - ((x * x) / d.headH) * 2.6) * smooth(lo - d.headH * 0.008, lo + d.headH * 0.008, y) * smooth(d.neckR * 2.1, d.neckR * 1.6, Math.abs(x));
        c = mix3(c, shade, k);
      }
      return mix3(base, c, edge);
    });
  }, true);
  // 색은 그림에 다 들어 있으므로 밝은 쪽은 흰색을 곱하고, 그늘 쪽은 비율만 곱한다
  return { color: '#ffffff', shade: '#f4ccc8', tex, outline: 0.0011, outlineColor: mix(skin, '#5a2323', 0.72), rim: 0.6, shadeShift: 0.02 };
}

/** 피부에 그림 좌표를 넣고, 얼굴은 법선을 둥글게 펴서 그늘 경계가 매끈하게 지게 한다 */
export function finishSkin(m: MeshData, sk: Skeleton): void {
  const fr = frameOf(sk);
  const d = sk.d;
  const c = [d.headC[0], d.headC[1] - d.headR[1] * 0.12, d.headC[2] - d.headR[2] * 0.1];
  for (let i = 0; i < m.count; i++) {
    const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2];
    m.uv[i * 2] = Math.min(0.999, Math.max(0.001, (x - fr.x0) / (fr.x1 - fr.x0)));
    m.uv[i * 2 + 1] = Math.min(0.999, Math.max(0.001, (fr.y1 - y) / (fr.y1 - fr.y0)));
    if (d.smoothFace) continue;
    const inFace = smooth(d.chinY + d.headH * 0.015, d.chinY + d.headH * 0.09, y) * smooth(c[2] - d.headR[2] * 0.2, c[2] + d.headR[2] * 0.45, z) * (1 - smooth(d.headR[0] * 0.93, d.headR[0] * 1.0, Math.abs(x)));
    if (inFace <= 0) continue;
    const s = [(x - c[0]) / d.headR[0], (y - c[1]) / (d.headR[1] * 1.15), (z - c[2]) / d.headR[2]];
    const l = Math.hypot(s[0], s[1], s[2]) || 1;
    const k = inFace * 0.72;
    const n = [0, 1, 2].map((a) => m.nrm[i * 3 + a] * (1 - k) + (s[a] / l) * k);
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    for (let a = 0; a < 3; a++) m.nrm[i * 3 + a] = n[a] / nl;
  }
}
