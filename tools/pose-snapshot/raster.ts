// 아주 단순한 CPU 그림 그리기: 삼각형을 z버퍼로 칠하고 PNG로 저장한다. (pose-snapshot 도구용)
import * as THREE from 'three/webgpu';
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

export class Canvas {
  rgb: Uint8Array; z: Float32Array;
  constructor(public w: number, public h: number, bg = [235, 240, 245]) {
    this.rgb = new Uint8Array(w * h * 3); this.z = new Float32Array(w * h).fill(Infinity);
    for (let i = 0; i < w * h; i++) this.rgb.set(bg, i * 3);
  }
  tri(a: number[], b: number[], c: number[], col: number[]) {
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), maxX = Math.min(this.w - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), maxY = Math.min(this.h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) return;
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
      const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const z = w0 * a[2] + w1 * b[2] + w2 * c[2];
      const i = y * this.w + x;
      if (z < this.z[i]) { this.z[i] = z; this.rgb[i * 3] = col[0]; this.rgb[i * 3 + 1] = col[1]; this.rgb[i * 3 + 2] = col[2]; }
    }
  }
  line(a: number[], b: number[], col: number[]) {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])) + 1;
    for (let k = 0; k <= n; k++) { const x = Math.round(a[0] + (b[0] - a[0]) * k / n), y = Math.round(a[1] + (b[1] - a[1]) * k / n); if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.rgb.set(col, (y * this.w + x) * 3); }
  }
  savePng(path: string) {
    const raw = Buffer.alloc((this.w * 3 + 1) * this.h);
    for (let y = 0; y < this.h; y++) { raw[y * (this.w * 3 + 1)] = 0; Buffer.from(this.rgb.buffer, y * this.w * 3, this.w * 3).copy(raw, y * (this.w * 3 + 1) + 1); }
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (buf: Buffer) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(this.w, 0); ihdr.writeUInt32BE(this.h, 4); ihdr[8] = 8; ihdr[9] = 2;
    writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
  }
}

const _v = new THREE.Vector3();
/** 장면 안 모든 메시(뼈 움직임 포함)를 정사영으로 그린다. view: 'front'(+Z에서 봄) | 'side'(+X에서 봄) */
export function drawScene(cv: Canvas, ox: number, oy: number, size: number, root: THREE.Object3D, view: 'front' | 'side' | 'back', center: THREE.Vector3, span = 2.0) {
  root.updateMatrixWorld(true);
  const light = new THREE.Vector3(0.4, 0.8, 0.6).normalize();
  const proj = (p: THREE.Vector3) => {
    const d = p.clone().sub(center);
    let x = d.x, z = d.z;
    if (view === 'side') { x = -d.z; z = d.x; } else if (view === 'back') { x = -d.x; z = -d.z; }
    return [ox + (x / span + 0.5) * size, oy + (0.5 - d.y / span) * size, -z];
  };
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh || !m.visible) return;
    const g = m.geometry; const pos = g.attributes.position; const idx = g.index;
    const groups = g.groups.length ? g.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const cache = new Map<number, THREE.Vector3>();
    const get = (i: number) => { let v = cache.get(i); if (!v) { v = new THREE.Vector3(); m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); cache.set(i, v); } return v; };
    for (const gr of groups) {
      const mat = mats[gr.materialIndex ?? 0] as any;
      if (!mat || mat.isOutline || mat.visible === false) continue;
      const col = (mat.color as THREE.Color | undefined)?.clone() ?? new THREE.Color(0.8, 0.8, 0.8);
      if (mat.map) col.multiplyScalar(0.85);
      for (let t = gr.start; t < gr.start + gr.count; t += 3) {
        const ia = idx ? idx.getX(t) : t, ib = idx ? idx.getX(t + 1) : t + 1, ic = idx ? idx.getX(t + 2) : t + 2;
        const a = get(ia), b = get(ib), c = get(ic);
        const n = _v.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
        const lit = 0.45 + 0.55 * Math.abs(n.dot(light));
        cv.tri(proj(a), proj(b), proj(c), [col.r, col.g, col.b].map((x) => Math.min(255, Math.round(Math.pow(x, 1 / 2.2) * 255 * lit))));
      }
    }
  });
}
