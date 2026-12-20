// .glb/.vrm 파일 안을 열고 다시 묶는 도구 (JSON + 바이너리)
export interface Glb {
  json: Record<string, any>;
  bin: Uint8Array;
}

export function readGlb(buffer: ArrayBuffer): Glb {
  const dv = new DataView(buffer);
  if (buffer.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('.vrm(.glb) 파일이 아니에요.');
  let off = 12;
  let json: Record<string, any> | null = null;
  let bin = new Uint8Array(0);
  while (off + 8 <= buffer.byteLength) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    const data = new Uint8Array(buffer, off + 8, len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data));
    else if (type === 0x004e4942) bin = data.slice();
    off += 8 + len;
  }
  if (!json) throw new Error('파일 안의 정보(JSON)를 찾지 못했어요.');
  return { json, bin };
}

export function writeGlb({ json, bin }: Glb): ArrayBuffer {
  const binLen = Math.ceil(bin.byteLength / 4) * 4;
  if (json.buffers?.[0]) json.buffers[0].byteLength = binLen;
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = Math.ceil(enc.length / 4) * 4;
  const total = 12 + 8 + jsonLen + (binLen ? 8 + binLen : 0);
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  u8.set(enc, 20);
  u8.fill(0x20, 20 + enc.length, 20 + jsonLen);
  if (binLen) {
    const o = 20 + jsonLen;
    dv.setUint32(o, binLen, true);
    dv.setUint32(o + 4, 0x004e4942, true);
    u8.set(bin, o + 8);
  }
  return out;
}

/** 바이너리 끝에 데이터를 붙이고 bufferView 번호를 돌려준다 */
export class BinAppender {
  private parts: Uint8Array[] = [];
  private len: number;
  constructor(private glb: Glb) {
    this.len = glb.bin.byteLength;
    glb.json.bufferViews ??= [];
    glb.json.accessors ??= [];
    glb.json.buffers ??= [{ byteLength: 0 }];
  }
  view(data: ArrayBufferView, target?: number): number {
    const pad = (4 - (this.len % 4)) % 4;
    if (pad) {
      this.parts.push(new Uint8Array(pad));
      this.len += pad;
    }
    const u8 = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
    this.glb.json.bufferViews.push({ buffer: 0, byteOffset: this.len, byteLength: u8.byteLength, ...(target ? { target } : {}) });
    this.parts.push(u8);
    this.len += u8.byteLength;
    return this.glb.json.bufferViews.length - 1;
  }
  accessor(data: Float32Array | Uint16Array | Uint32Array, type: 'SCALAR' | 'VEC2' | 'VEC3', target?: number, minmax = false): number {
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
    const acc: Record<string, unknown> = {
      bufferView: this.view(data, target),
      componentType: data instanceof Float32Array ? 5126 : data instanceof Uint16Array ? 5123 : 5125,
      count: data.length / comps,
      type,
    };
    if (minmax) {
      const min = new Array(comps).fill(Infinity), max = new Array(comps).fill(-Infinity);
      for (let i = 0; i < data.length; i++) {
        const k = i % comps;
        min[k] = Math.min(min[k], data[i]);
        max[k] = Math.max(max[k], data[i]);
      }
      Object.assign(acc, { min, max });
    }
    this.glb.json.accessors.push(acc);
    return this.glb.json.accessors.length - 1;
  }
  finish(): void {
    const out = new Uint8Array(this.len);
    out.set(this.glb.bin, 0);
    let o = this.glb.bin.byteLength;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.byteLength;
    }
    this.glb.bin = out;
    this.parts = [];
  }
}
