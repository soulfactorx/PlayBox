// anime-body(https://github.com/aigamedev916/anime-body, Apache License 2.0, Copyright 2026 The anime-body authors)의
// Rust 코드를 TypeScript로 옮기고 공방에 맞게 바꾼 것이다. 라이선스 전문은 이 폴더의 LICENSE, 표시는 NOTICE.
// anime-body 얼굴: 눈·속눈썹·눈썹·입속 메시와, 눈동자 색을 바꾼 그림, 얼굴 피부에 칠할 홍조·입술 그림.
import { MeshData } from '../geom';
import { darken, mix, type MaterialDef } from '../materials';
import { cached, encodePng, mix3, mul3, rgb, step, type RGB } from '../texture';
import { sv } from '../sculpt';
import type { FaceResult } from '../face';
import type { Shaped } from '../shape';
import type { AvatarSpec } from '../spec';
import type { AnimeBody } from './gen';
import type { Kit } from './convert';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

type Hsv = [number, number, number];
function toHsv([r, g, b]: RGB): Hsv {
  const most = Math.max(r, g, b), d = most - Math.min(r, g, b);
  let h = 0;
  if (d > 0) h = most === r ? (((g - b) / d) % 6 + 6) % 6 : most === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [60 * h, most ? d / most : 0, most];
}
function fromHsv([h, s, v]: Hsv): RGB {
  return [5, 3, 1].map((n) => {
    const k = (((n + h / 60) % 6) + 6) % 6;
    return v - v * s * clamp(Math.min(k, 4 - k), 0, 1);
  }) as RGB;
}

/** 그려진 눈동자 색 하나가, 눈동자 색이 to일 때 무엇이 되는지. 작은 색 차이는 새 색에 맞춰 줄이고, 반대색 포인트는 남긴다. */
function along(t: RGB, drawn: number[], to: Hsv): RGB {
  const [h, s, v] = toHsv(t);
  const round = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
  const off = round(h - drawn[0]), away = Math.min(1, Math.abs(round(to[0] - drawn[0])) / 40);
  const accent = clamp(Math.max((Math.abs(off) - 70) / 50, (-off - 50) / 25), 0, 1);
  const hue = to[0] + off * (1 - away * (1 - accent));
  const sat = to[1] <= drawn[1] ? (s * to[1]) / drawn[1] : s === 0 ? 0 : 1 - ((1 - s) * (1 - to[1])) / (1 - drawn[1]);
  return fromHsv([hue, sat, Math.min(1, (v * to[2]) / drawn[2])]);
}

const EYE_PARTS = ['white', 'iris', 'glint', 'lash', 'fold', 'lower', 'brow'];

/** 그림의 픽셀마다 어느 부분이 쓰는지 (부분 번호 + 1). 가장자리는 조금 넓힌다. */
const maps = new WeakMap<Kit, Uint8Array>();
function partMap(kit: Kit): Uint8Array {
  let m = maps.get(kit);
  if (m) return m;
  const { w, h } = kit.features;
  m = new Uint8Array(w * h);
  EYE_PARTS.forEach((name, id) => {
    const r = kit.parts.find((p) => p.name === name)!;
    for (let t = r.from * 3; t < r.to * 3; t += 3) {
      const q = [0, 1, 2].map((c) => [kit.uv[kit.idx[t + c] * 2] * w - 0.5, kit.uv[kit.idx[t + c] * 2 + 1] * h - 0.5]);
      const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
      const lo = (k: number, n: number) => clamp(Math.floor(Math.min(q[0][k], q[1][k], q[2][k])) - 1, 0, n - 1);
      const hi = (k: number, n: number) => clamp(Math.ceil(Math.max(q[0][k], q[1][k], q[2][k])) + 1, 0, n - 1);
      const len = (a: number, b: number) => Math.hypot(q[a][0] - q[b][0], q[a][1] - q[b][1]) || 1;
      const s = area < 0 ? -1 : 1;
      for (let y = lo(1, h); y <= hi(1, h); y++) for (let x = lo(0, w); x <= hi(0, w); x++) {
        const e = (a: number, b: number) => (s * ((q[b][0] - q[a][0]) * (y - q[a][1]) - (q[b][1] - q[a][1]) * (x - q[a][0]))) / len(a, b);
        if (e(0, 1) < -1.5 || e(1, 2) < -1.5 || e(2, 0) < -1.5) continue;
        m![y * w + x] = id + 1;
      }
    }
  });
  maps.set(kit, m);
  return m;
}

function eyePicture(kit: Kit, spec: AvatarSpec) {
  const f = spec.face;
  const pupil = 1 + 0.35 * sv(f.sculpt, 'pupilSize');
  const lashK = clamp(f.lashes ?? 1, 0.5, 1.6);
  const low = sv(f.sculpt, 'lowerLash');
  const { skin } = spec.body;
  const hair = spec.hair.color;
  const key = `ab-eye:${[f.iris, f.iris2, skin, hair, pupil.toFixed(2), lashK.toFixed(2), low.toFixed(2)].join()}`;
  return cached(key, () => {
    const { w, h, px } = kit.features;
    const map = partMap(kit);
    const out = new Uint8Array(w * h * 3);
    const skinC = rgb(skin);
    const browC = rgb(mix(darken(hair, 0.22), '#2a1a20', 0.25));
    const lashC = rgb(mix(darken(hair, 0.62), '#1a1118', 0.62));
    const lashOut = rgb(mix(mix(darken(hair, 0.35), '#7a3230', 0.55), '#1a1118', 0.15));
    const lineC = rgb(mix(darken(mix(skin, '#c0605a', 0.4), 0.3), '#1a1118', 0.18));
    // 눈동자가 화면에서 너무 어둡게 칠해지지 않게, 고른 색을 그림의 아래쪽 밝은 색으로 본다
    const target = (hex: string): Hsv => {
      const [a, b, c] = toHsv(rgb(hex));
      return [a, clamp(b * 0.92, 0, 0.9), clamp(c * 1.08, 0.34, 1)];
    };
    const irisC = [target(f.iris), target(f.iris2 || f.iris)];
    const boxes = kit.iris.map((b) => [b[0] * w, b[1] * h, b[2] * w, b[3] * h]);
    let last = -1, lastTo = -1;
    let lastC: RGB = [0, 0, 0];
    for (let i = 0; i < w * h; i++) {
      const p = map[i];
      if (!p) {
        out.set([255, 255, 255], i * 3);
        continue;
      }
      let o = i * 3;
      const name = EYE_PARTS[p - 1];
      let c: RGB;
      if (name === 'iris') {
        const x = i % w, y = (i / w) | 0;
        const side = x >= boxes[0][0] ? 0 : 1;
        const bx = boxes[side];
        // 동공: 가운데를 넓히거나 좁힌다
        const cx = (bx[0] + bx[2]) / 2, cy = bx[1] + (bx[3] - bx[1]) * 0.49;
        const R = (bx[2] - bx[0]) * 0.34;
        if (pupil !== 1) {
          const dx = x - cx, dy = (y - cy) / 1.3;
          const r = Math.hypot(dx, dy) / R;
          if (r < 1) {
            // 바깥(r=1)은 그대로, 안쪽은 r^e로 당긴다
            const k = r > 1e-3 ? Math.pow(r, Math.log(0.42 * 1) / Math.log(clamp(0.42 * pupil, 0.1, 0.9))) / r : 1;
            const sx = clamp(Math.round(cx + dx * k), 0, w - 1), sy = clamp(Math.round(cy + dy * 1.3 * k), 0, h - 1);
            o = (sy * w + sx) * 3;
          }
        }
        const code = (px[o] << 16) | (px[o + 1] << 8) | px[o + 2];
        if (code !== last || side !== lastTo) {
          last = code;
          lastTo = side;
          lastC = along([px[o] / 255, px[o + 1] / 255, px[o + 2] / 255], kit.irisColour, irisC[side]);
        }
        c = lastC;
      } else {
        const t: RGB = [px[o] / 255, px[o + 1] / 255, px[o + 2] / 255];
        const lum = 0.3 * t[0] + 0.59 * t[1] + 0.11 * t[2];
        if (name === 'brow') c = mix3(browC, mix3(browC, skinC, 0.55), step(0.4, 0.75, lum));
        else if (name === 'lash') {
          // 검은 곳은 머리색에 맞춘 짙은 색, 붉은 갈색 끝은 옅은 색
          const red = step(0.02, 0.3, t[0] - t[2]);
          c = mix3(lashC, lashOut, red);
          c = mix3(c, mix3(c, [1, 1, 1], 0.25), step(0.35, 0.8, lum) * (1 - red));
          if (lashK < 1) c = mix3(c, skinC, (1 - lashK) * 0.7);
          else c = mul3(c, [1, 1, 1].map(() => 1 - (lashK - 1) * 0.5) as RGB);
        } else if (name === 'fold') c = mix3(lineC, skinC, 0.25);
        else if (name === 'lower') c = mix3(skinC, mix3(lineC, lashC, 0.5), clamp(low * 1.5, 0, 1));
        else c = t;
      }
      const q = i * 3;
      out[q] = clamp(Math.round(c[0] * 255), 0, 255);
      out[q + 1] = clamp(Math.round(c[1] * 255), 0, 255);
      out[q + 2] = clamp(Math.round(c[2] * 255), 0, 255);
    }
    return encodePng(out, w, h);
  }, true);
}

export function buildAnimeFace(gen: AnimeBody, sh: Shaped, spec: AvatarSpec): FaceResult {
  const { kit } = gen;
  const G = sh.gen!;
  const skin = spec.body.skin;
  const materials: Record<string, MaterialDef> = {
    eyes: { color: '#ffffff', flat: true, outline: 0, tex: eyePicture(kit, spec), doubleSided: true },
    mouthIn: { color: '#8a3a40', flat: true, outline: 0 },
    teeth: { color: '#fdf8f6', flat: true, outline: 0 },
    tongue: { color: '#e2878a', flat: true, outline: 0 },
  };
  const matOf: Record<string, string> = { mouth: 'mouthIn', teeth: 'teeth', tongue: 'tongue' };
  const meshes: MeshData[] = [];
  for (const p of kit.parts) {
    if (p.name === 'skin') continue;
    if (p.name === 'lower' && sv(spec.face.sculpt, 'lowerLash') < 0.03) continue;
    const mesh = new MeshData(`face_${p.name}`, matOf[p.name] ?? 'eyes');
    const to = new Map<number, number>();
    for (let k = p.from * 3; k < p.to * 3; k++) {
      const v = kit.idx[k];
      let i = to.get(v);
      if (i === undefined) {
        i = mesh.vertRaw(G.pos[v * 3], G.pos[v * 3 + 1], G.pos[v * 3 + 2], G.joints, G.weights, v * 4, [kit.uv[v * 2], kit.uv[v * 2 + 1]]);
        to.set(v, i);
      }
      mesh.idx.push(i);
    }
    mesh.computeNormals();
    addMorphs(mesh, sh, (v) => to.get(v) ?? -1);
    meshes.push(mesh);
  }

  const overlay = (fr: { x0: number; x1: number; y0: number; y1: number }, w: number, h: number) => tintOverlay(kit, sh, spec, fr, w, h);
  let hash = 0;
  const n = kit.headUv.length / 2;
  for (let i = 0; i < n; i += 7) hash = (Math.imul(hash, 31) + ((sh.pos[kit.idx[i] * 3] * 1e5) | 0) * 7 + ((sh.pos[kit.idx[i] * 3 + 1] * 1e5) | 0)) | 0;
  const f = spec.face;
  const paintKey = ['ab', skin, hash, f.blush, sv(f.sculpt, 'blushSize').toFixed(2), sv(f.sculpt, 'mouthThick').toFixed(2), f.noseStyle].join();
  return { meshes, materials, skinPaint: (_x, _y, c) => c, paintKey, overlay };
}

/** 이 메시에 들어온 점만 골라 표정을 붙인다 */
export function addMorphs(mesh: MeshData, sh: Shaped, where: (v: number) => number): void {
  const G = sh.gen!;
  for (const m of G.morphs) {
    let arr: Float32Array | null = null;
    let left: Float32Array | null = null, right: Float32Array | null = null;
    for (let i = 0; i < m.idx.length; i++) {
      const v = m.idx[i];
      const q = where(v);
      if (q < 0) continue;
      arr ??= new Float32Array(mesh.count * 3);
      for (let c = 0; c < 3; c++) arr[q * 3 + c] = m.to[i * 3 + c] - G.pos[v * 3 + c];
      if (m.name === 'blink') {
        const side = G.pos[v * 3] > 0 ? (left ??= new Float32Array(mesh.count * 3)) : (right ??= new Float32Array(mesh.count * 3));
        for (let c = 0; c < 3; c++) side[q * 3 + c] = arr[q * 3 + c];
      }
    }
    if (arr) mesh.morph.set(m.name, arr as unknown as number[]);
    if (left) mesh.morph.set('blinkLeft', left as unknown as number[]);
    if (right) mesh.morph.set('blinkRight', right as unknown as number[]);
  }
}

/** 얼굴을 앞에서 본 그림에, 원래 얼굴 그림(홍조·입술·코)을 지금 얼굴 모양에 맞춰 옮긴다. 피부색에 곱할 값. */
function tintOverlay(kit: Kit, sh: Shaped, spec: AvatarSpec, fr: { x0: number; x1: number; y0: number; y1: number }, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h * 3).fill(1);
  const depth = new Float32Array(w * h).fill(-1e9);
  const T = kit.tint;
  const P = sh.pos;
  const f = spec.face;
  const d = sh.sk.d;
  const lm = d.lm!;
  const S = d.headH / 0.22;
  const blushK = f.blush ? 1 + 0.5 * sv(f.sculpt, 'blushSize') : 0;
  const lipK = 1 + 0.7 * sv(f.sculpt, 'mouthThick');
  const noseK = (f.noseStyle ?? 'shadow') === 'shadow' ? 1.6 : 0;
  const sx = w / (fr.x1 - fr.x0), sy = h / (fr.y1 - fr.y0);
  const uvs = kit.headUv;
  const sample = (u: number, v: number, c: number): number => {
    const x = clamp(((u - T.u0) / (T.u1 - T.u0)) * T.w - 0.5, 0, T.w - 1.001), y = clamp(((v - T.v0) / (T.v1 - T.v0)) * T.h - 0.5, 0, T.h - 1.001);
    const i = x | 0, j = y | 0;
    const a = x - i, b = y - j;
    const at = (p: number, q: number) => T.px[(q * T.w + p) * 3 + c];
    return ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b) / 255;
  };
  for (let t = 0; t * 6 < uvs.length; t++) {
    const [a, b, c] = [kit.idx[t * 3] * 3, kit.idx[t * 3 + 1] * 3, kit.idx[t * 3 + 2] * 3];
    const U = uvs.subarray(t * 6, t * 6 + 6);
    if (Math.max(U[1], U[3], U[5]) > T.v1 || Math.min(U[1], U[3], U[5]) < T.v0 || Math.min(U[0], U[2], U[4]) < T.u0 || Math.max(U[0], U[2], U[4]) > T.u1) continue;
    const ax = (P[a] - fr.x0) * sx - 0.5, ay = (fr.y1 - P[a + 1]) * sy - 0.5, bx = (P[b] - fr.x0) * sx - 0.5, by = (fr.y1 - P[b + 1]) * sy - 0.5, cx = (P[c] - fr.x0) * sx - 0.5, cy = (fr.y1 - P[c + 1]) * sy - 0.5;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area > -1e-6) continue; // 뒤를 보는 면
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const w0 = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area;
      const w1 = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
      const z = w0 * P[a + 2] + w1 * P[b + 2] + w2 * P[c + 2];
      const o = y * w + x;
      if (z <= depth[o]) continue;
      depth[o] = z;
      const u = w0 * U[0] + w1 * U[2] + w2 * U[4], v = w0 * U[1] + w1 * U[3] + w2 * U[5];
      const X = Math.abs(fr.x0 + (x + 0.5) / sx), Y = fr.y1 - (y + 0.5) / sy;
      // 어디를 칠하는지에 따라 세기를 바꾼다: 코, 입술, 볼
      const nose = 1 - step(0.45, 1, Math.hypot(X / (0.014 * S), (Y - lm.noseY) / (0.02 * S)));
      const lips = (1 - step(0.7, 1, Math.hypot(X / (0.036 * S), (Y - lm.mouthY) / (0.02 * S)))) * (1 - nose);
      const cheek = step(-0.006 * S, -0.014 * S, Y - lm.eyeY) * (1 - nose) * (1 - lips);
      const k = 1 + nose * (noseK - 1) + lips * (lipK - 1) + cheek * (blushK - 1);
      for (let q = 0; q < 3; q++) out[o * 3 + q] = clamp(1 - (1 - sample(u, v, q)) * k, 0, 1);
    }
  }
  return out;
}
