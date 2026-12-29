// anime-body(https://github.com/aigamedev916/anime-body, Apache License 2.0, Copyright 2026 The anime-body authors)의
// Rust 코드를 TypeScript로 옮기고 공방에 맞게 바꾼 것이다. 라이선스 전문은 이 폴더의 LICENSE, 표시는 NOTICE.
// 공간 전체를 부드럽게 움직이는 격자. 고르게 놓은 점들의 값을 3차 B-스플라인으로 잇고, 오른쪽 절반은 왼쪽의 거울상이다.
// 피부, 눈·속눈썹, 뼈, 줄자 자리까지 모두 같은 움직임을 지나므로 서로 어긋나지 않는다.
import type { Vec3 } from '../skeleton';

export interface GridData {
  step: number;
  origin: Vec3;
  size: Vec3;
  nodes: Uint32Array;
  /** 점마다 [움직임 종류 × 3(x, y, z)] */
  moves: Float32Array;
  kinds: number;
}

/** 움직임 여러 가지를 양만큼 섞은 격자 하나 */
export class Field {
  private readonly value: Float64Array;
  private readonly w = new Float64Array(12);

  constructor(private readonly g: GridData, amounts: ArrayLike<number>) {
    const [nx, ny, nz] = g.size;
    const v = (this.value = new Float64Array((nx + 1) * ny * nz * 3));
    const used: number[] = [];
    for (let m = 0; m < g.kinds; m++) if (amounts[m]) used.push(m);
    const col = g.kinds * 3;
    for (let k = 0; k < g.nodes.length; k++) {
      const i = g.nodes[k];
      const o = (i + ny * nz) * 3;
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (const m of used) s += amounts[m] * g.moves[k * col + c * g.kinds + m];
        v[o + c] = s;
      }
      // x가 두 번째인 층을 거울에 비춘 층
      if (((i / (ny * nz)) | 0) === 1) {
        const q = (i - ny * nz) * 3;
        v[q] = -v[o];
        v[q + 1] = v[o + 1];
        v[q + 2] = v[o + 2];
      }
    }
  }

  /** 점 (x,y,z)가 움직이는 양을 out에 더한다. 격자 밖이면 그대로 둔다. */
  add(x: number, y: number, z: number, out: Float64Array | number[]): void {
    const { step, origin, size } = this.g;
    const [, ny, nz] = size;
    const w = this.w;
    let f0 = 0, f1 = 0, f2 = 0;
    for (let a = 0; a < 3; a++) {
      const u = ((a === 0 ? Math.abs(x) : a === 1 ? y : z) - origin[a]) / step;
      const fl = Math.floor(u);
      if (fl < (a === 0 ? 0 : 1) || fl + 2 >= size[a]) return;
      const t = u - fl, r = 1 - t;
      const first = fl - (a === 0 ? 0 : 1);
      if (a === 0) f0 = first; else if (a === 1) f1 = first; else f2 = first;
      w[a * 4] = (r * r * r) / 6;
      w[a * 4 + 1] = (3 * t * t * t - 6 * t * t + 4) / 6;
      w[a * 4 + 2] = (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6;
      w[a * 4 + 3] = (t * t * t) / 6;
    }
    const v = this.value;
    let sx = 0, sy = 0, sz = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const row = (((f0 + i) * ny + f1 + j) * nz + f2) * 3;
      const wij = w[i] * w[4 + j];
      for (let k = 0; k < 4; k++) {
        const q = wij * w[8 + k];
        const o = row + k * 3;
        sx += q * v[o];
        sy += q * v[o + 1];
        sz += q * v[o + 2];
      }
    }
    out[0] += x < 0 ? -sx : sx;
    out[1] += sy;
    out[2] += sz;
  }
}
