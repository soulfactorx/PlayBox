// anime-body(https://github.com/aigamedev916/anime-body, Apache License 2.0, Copyright 2026 The anime-body authors)의
// Rust 코드를 TypeScript로 옮기고 공방에 맞게 바꾼 것이다. 라이선스 전문은 이 폴더의 LICENSE, 표시는 NOTICE.
// 데이터 파일(body_gen.bin) 읽기: 표 목록이 앞에 있고, 표마다 이름·종류·줄 수·칸 수가 적혀 있다.

const MAGIC = 'BODYGEN1';

export interface Column {
  data: Uint8Array | Uint32Array | Float32Array | Float64Array;
  columns: number;
  rows: number;
}

const CRC = (() => {
  // 네 바이트씩 읽는 표 (64MB를 폰에서도 빨리 검사하려고)
  const t = Array.from({ length: 4 }, () => new Uint32Array(256));
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[0][n] = c >>> 0;
  }
  for (let n = 0; n < 256; n++) for (let k = 1; k < 4; k++) t[k][n] = (t[k - 1][n] >>> 8) ^ t[0][t[k - 1][n] & 255];
  return t;
})();

export function crc32(b: Uint8Array, from = 0): number {
  const [t0, t1, t2, t3] = CRC;
  let c = 0xffffffff;
  let i = from;
  for (; i + 4 <= b.length; i += 4) {
    c ^= b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);
    c = t3[c & 255] ^ t2[(c >>> 8) & 255] ^ t1[(c >>> 16) & 255] ^ t0[c >>> 24];
  }
  for (; i < b.length; i++) c = t0[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const WRONG = 'anime-body의 body_gen.bin 파일이 아니에요';

export class Table {
  private readonly at = new Map<string, Column>();

  constructor(buf: ArrayBuffer) {
    const u8 = new Uint8Array(buf);
    const dv = new DataView(buf);
    if (buf.byteLength < 16 || String.fromCharCode(...u8.subarray(0, 8)) !== MAGIC) throw new Error(WRONG);
    if (dv.getUint32(8, true) !== crc32(u8, 12)) throw new Error('파일이 온전하지 않아요. 다시 내려받아 주세요');
    const count = dv.getUint32(12, true);
    if (16 + count * 64 > buf.byteLength) throw new Error(WRONG);
    for (let i = 0; i < count; i++) {
      const h = 16 + i * 64;
      let name = '';
      for (let k = 0; k < 32 && u8[h + k]; k++) name += String.fromCharCode(u8[h + k]);
      const kind = dv.getUint32(h + 32, true);
      const columns = dv.getUint32(h + 36, true);
      const rows = Number(dv.getBigUint64(h + 40, true));
      const offset = Number(dv.getBigUint64(h + 48, true));
      const size = [1, 4, 4, 8][kind];
      const n = columns * rows;
      if (!size || offset + n * size > buf.byteLength) throw new Error(WRONG);
      // 모델 데이터는 필요한 만큼만 복사해 쓴다
      const bytes = () => buf.slice(offset, offset + n * size);
      const make = [() => new Uint8Array(buf, offset, n), () => new Uint32Array(bytes()), () => new Float32Array(bytes()), () => new Float64Array(bytes())][kind];
      const col = { columns, rows } as Column;
      let data: Column['data'] | null = null;
      Object.defineProperty(col, 'data', { get: () => (data ??= make()) });
      this.at.set(name, col);
    }
  }

  get(name: string): Column {
    const c = this.at.get(name);
    if (!c) throw new Error(`이 body_gen.bin에는 필요한 표(${name})가 없어요. v0.2.0 파일을 골라 주세요`);
    return c;
  }
  f(name: string): Float32Array | Float64Array {
    return this.get(name).data as Float32Array;
  }
  u(name: string): Uint32Array | Uint8Array {
    return this.get(name).data as Uint32Array;
  }
  names(name: string): string[] {
    return new TextDecoder().decode(this.get(name).data as Uint8Array).split('\n');
  }
}
