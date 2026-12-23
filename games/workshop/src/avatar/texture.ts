// 그림(질감)을 코드로 그리는 도구: 픽셀 색을 직접 계산해서 칠하고 PNG로 묶는다.
// 브라우저의 캔버스를 쓰지 않아서 테스트와 서버 그림 찍기에서도 똑같이 나온다.
import { hexToRgb } from './materials';

export interface TexImage {
  /** 같은 그림은 한 번만 파일에 넣기 위한 이름 */
  key: string;
  bytes: Uint8Array;
  /** 가장자리 처리: 반복하지 않고 끝 색을 이어 쓴다 */
  clamp?: boolean;
}

export type RGB = [number, number, number];

export const rgb = (hex: string): RGB => hexToRgb(hex);
export const mix3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mul3 = (a: RGB, b: RGB): RGB => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
/** e0에서 0, e1에서 1인 부드러운 계단 (e0 > e1이면 거꾸로) */
export const step = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** 0..1 사이 값이 나오는 간단한 1차원 잡음 (늘 같은 모양) */
export function noise1(x: number, seed = 0): number {
  const h = (n: number) => {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x);
  const f = x - i;
  return h(i) + (h(i + 1) - h(i)) * f * f * (3 - 2 * f);
}
/** 폭 n마다 이어지는 잡음 (머리카락 결처럼 옆으로 반복되는 그림용) */
export function noiseWrap(x: number, n: number, seed = 0): number {
  const h = (k: number) => {
    const s = Math.sin((((k % n) + n) % n) * 127.1 + seed * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x);
  const f = x - i;
  return h(i) + (h(i + 1) - h(i)) * f * f * (3 - 2 * f);
}

/** 픽셀마다 색을 정해 PNG를 만든다. f(u, v): u 왼→오, v 위→아래 (0..1) */
export function paint(w: number, h: number, f: (u: number, v: number) => RGB): Uint8Array {
  const px = new Uint8Array(w * h * 3);
  let o = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = f((x + 0.5) / w, (y + 0.5) / h);
    for (let k = 0; k < 3; k++) px[o++] = Math.max(0, Math.min(255, Math.round(c[k] * 255)));
  }
  return encodePng(px, w, h);
}

// ---------- PNG ----------

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function encodePng(rgbPx: Uint8Array, w: number, h: number): Uint8Array {
  // 줄마다 위 줄과의 차이(필터 2)로 적으면 부드러운 그림이 아주 작아진다
  const row = w * 3;
  const raw = new Uint8Array((row + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (row + 1);
    raw[o] = y ? 2 : 0;
    for (let x = 0; x < row; x++) raw[o + 1 + x] = (rgbPx[y * row + x] - (y ? rgbPx[(y - 1) * row + x] : 0)) & 255;
  }
  const z = deflate(raw);
  const out = new Uint8Array(8 + 25 + 12 + z.length + 12);
  const dv = new DataView(out.buffer);
  out.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let o = 8;
  const chunk = (type: string, body: Uint8Array) => {
    dv.setUint32(o, body.length);
    for (let k = 0; k < 4; k++) out[o + 4 + k] = type.charCodeAt(k);
    out.set(body, o + 8);
    let c = 0xffffffff;
    for (let k = o + 4; k < o + 8 + body.length; k++) c = CRC[(c ^ out[k]) & 255] ^ (c >>> 8);
    dv.setUint32(o + 8 + body.length, (c ^ 0xffffffff) >>> 0);
    o += 12 + body.length;
  };
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, w);
  iv.setUint32(4, h);
  ihdr[8] = 8;
  ihdr[9] = 2;
  chunk('IHDR', ihdr);
  chunk('IDAT', z);
  chunk('IEND', new Uint8Array(0));
  return out;
}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

/** 고정 허프만 + 가장 최근 짝 하나만 보는 빠른 압축 (zlib 형식) */
export function deflate(src: Uint8Array): Uint8Array {
  let out = new Uint8Array(Math.max(1024, src.length >> 2));
  let n = 0;
  let bit = 0;
  let nb = 0;
  const byte = (b: number) => {
    if (n === out.length) {
      const g = new Uint8Array(out.length * 2);
      g.set(out);
      out = g;
    }
    out[n++] = b;
  };
  const bits = (v: number, k: number) => {
    bit |= v << nb;
    nb += k;
    while (nb >= 8) {
      byte(bit & 255);
      bit >>>= 8;
      nb -= 8;
    }
  };
  const rev = (v: number, k: number) => {
    let r = 0;
    for (let i = 0; i < k; i++) r |= ((v >> i) & 1) << (k - 1 - i);
    return r;
  };
  // 고정 허프만 부호표
  const code = new Uint16Array(288);
  const clen = new Uint8Array(288);
  for (let s = 0; s < 288; s++) {
    const [c, l] = s < 144 ? [0x30 + s, 8] : s < 256 ? [0x190 + s - 144, 9] : s < 280 ? [s - 256, 7] : [0xc0 + s - 280, 8];
    code[s] = rev(c, l);
    clen[s] = l;
  }
  const dcode = Array.from({ length: 30 }, (_, s) => rev(s, 5));
  byte(0x78);
  byte(0x01);
  bits(1, 1);
  bits(1, 2);
  const head = new Int32Array(1 << 15).fill(-1);
  const N = src.length;
  let i = 0;
  while (i < N) {
    let len = 0;
    let dist = 0;
    if (i + 4 <= N) {
      const h = (Math.imul(src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24), 0x9e3779b1) >>> 17) & 0x7fff;
      const p = head[h];
      head[h] = i;
      if (p >= 0 && i - p <= 32768) {
        const max = Math.min(258, N - i);
        while (len < max && src[p + len] === src[i + len]) len++;
        dist = i - p;
      }
    }
    if (len >= 4) {
      let l = 28;
      while (LEN_BASE[l] > len) l--;
      bits(code[257 + l], clen[257 + l]);
      if (LEN_EXTRA[l]) bits(len - LEN_BASE[l], LEN_EXTRA[l]);
      let d = 29;
      while (DIST_BASE[d] > dist) d--;
      bits(dcode[d], 5);
      if (DIST_EXTRA[d]) bits(dist - DIST_BASE[d], DIST_EXTRA[d]);
      i += len;
    } else {
      bits(code[src[i]], clen[src[i]]);
      i++;
    }
  }
  bits(code[256], clen[256]);
  if (nb) byte(bit & 255);
  let a = 1;
  let b = 0;
  for (let k = 0; k < N; ) {
    const e = Math.min(N, k + 3800);
    for (; k < e; k++) {
      a += src[k];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  byte(b >> 8);
  byte(b & 255);
  byte(a >> 8);
  byte(a & 255);
  return out.slice(0, n);
}

/** 최근에 그린 그림을 기억해 둔다 (슬라이더를 끄는 동안 같은 그림을 다시 그리지 않게) */
const cache = new Map<string, Uint8Array>();
export function cached(key: string, make: () => Uint8Array, clamp = false): TexImage {
  let b = cache.get(key);
  if (b) cache.delete(key);
  else b = make();
  cache.set(key, b);
  while (cache.size > 24) cache.delete(cache.keys().next().value!);
  return { key, bytes: b, clamp };
}
