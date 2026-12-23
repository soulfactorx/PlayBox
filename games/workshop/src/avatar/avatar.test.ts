import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { getBase, parseBase, setBase } from './base';
import { defaultSpec, normalizeSpec } from './spec';
import { buildAvatar } from './model';
import { writeVrm } from './vrm-writer';
import { BONE_NAMES } from './skeleton';
import * as O from '../options';
import { BODY_SCULPT, FACE_SCULPT } from './sculpt';

function readJson(buf: ArrayBuffer): any {
  const dv = new DataView(buf);
  expect(dv.getUint32(0, true)).toBe(0x46546c67);
  const len = dv.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len)));
}

const asset = (f: string) => fileURLToPath(new URL(`../../public/assets/base/${f}`, import.meta.url));

describe('캐릭터 공방', () => {
  beforeAll(() => {
    const b = readFileSync(asset('female.bin'));
    setBase(parseBase(JSON.parse(readFileSync(asset('female.json'), 'utf8')), b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer));
  });

  it('기본 모델로 만들고, 만든 사람 표시를 VRM에 넣는다', () => {
    expect(getBase()?.bones).toEqual([...BONE_NAMES]);
    const model = buildAvatar(defaultSpec());
    const json = readJson(writeVrm(model));
    expect(json.extensions.VRMC_vrm.meta.copyrightInformation).toContain('ALexz.art');
    expect(json.extensions.VRMC_vrm.meta.creditNotation).toBe('required');
    // 키를 맞춘다
    let top = 0;
    for (const m of model.meshes) if (m.material === 'skin') for (let i = 1; i < m.pos.length; i += 3) top = Math.max(top, m.pos[i]);
    expect(Math.abs(top - 1.6)).toBeLessThan(0.02);
  });

  it('기본 모델이 없어도 예전 몸으로 만들어진다', () => {
    const b = getBase();
    setBase(null);
    try {
      expect(buildAvatar(defaultSpec()).meshes.length).toBeGreaterThan(3);
    } finally {
      setBase(b);
    }
  });

  it('기본 캐릭터를 VRM 1.0으로 쓴다', () => {
    const model = buildAvatar(defaultSpec());
    const json = readJson(writeVrm(model));
    const vrm = json.extensions.VRMC_vrm;
    expect(vrm.specVersion).toBe('1.0');
    expect(Object.keys(vrm.humanoid.humanBones).sort()).toEqual([...BONE_NAMES].sort());
    expect(vrm.expressions.preset.blink.morphTargetBinds.length).toBeGreaterThan(0);
    expect(json.materials.every((m: any) => m.extensions.VRMC_materials_mtoon)).toBe(true);
  });

  it('뼈 가중치는 합이 1이고 뼈 번호가 범위 안이다', () => {
    const model = buildAvatar(defaultSpec());
    for (const m of model.meshes) {
      for (let i = 0; i < m.count; i++) {
        const w = m.weights.slice(i * 4, i * 4 + 4);
        expect(Math.abs(w.reduce((a, b) => a + b, 0) - 1)).toBeLessThan(1e-4);
        for (const j of m.joints.slice(i * 4, i * 4 + 4)) expect(j).toBeLessThan(BONE_NAMES.length + model.rig.extra.length);
      }
      for (const v of m.pos) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('모든 선택지와 극단 슬라이더 값에서 만들어진다', () => {
    const base = defaultSpec();
    const cases: ((s: ReturnType<typeof defaultSpec>) => void)[] = [];
    for (const [v] of O.BANGS) cases.push((s) => (s.hair.bangs = v));
    for (const [v] of O.BACK) cases.push((s) => (s.hair.back = v));
    for (const [v] of O.TAIL) cases.push((s) => (s.hair.tail = v));
    for (const [v] of O.SIDE) cases.push((s) => (s.hair.side = v));
    for (const [v] of O.EYES) cases.push((s) => (s.face.eyeStyle = v));
    for (const [v] of O.MOUTHS) cases.push((s) => (s.face.mouth = v));
    for (const [v] of O.TOPS) cases.push((s) => (s.outfit.top = v));
    for (const [v] of O.BOTTOMS) cases.push((s) => (s.outfit.bottom = v));
    for (const [v] of O.LEGWEAR) cases.push((s) => (s.outfit.legwear = v));
    for (const [v] of O.SHOES) cases.push((s) => (s.outfit.shoes = v));
    for (const [v] of O.HEAD_ACC) cases.push((s) => (s.outfit.head = v));
    for (const [v] of O.NECK_ACC) cases.push((s) => (s.outfit.neck = v));
    cases.push((s) => Object.assign(s.body, { heads: 2.5, height: 1.0, masculine: 1, legs: 0.85, build: 1.25 }));
    cases.push((s) => Object.assign(s.body, { heads: 8, height: 1.95, masculine: 0, legs: 1.15, build: 0.8, bust: 1 }));
    cases.push((s) => Object.assign(s.hair, { length: 1, tailLength: 1, volume: 1, bangsLength: 1 }));
    for (const [v] of O.NOSES) cases.push((s) => (s.face.noseStyle = v));
    for (const end of ['min', 'max'] as const) {
      cases.push((s) => FACE_SCULPT.forEach((d) => (s.face.sculpt[d.key] = d[end])));
      cases.push((s) => BODY_SCULPT.forEach((d) => (s.body.sculpt[d.key] = d[end])));
    }
    for (const c of cases) {
      const s = normalizeSpec(JSON.parse(JSON.stringify(base)));
      c(s);
      const m = buildAvatar(s);
      expect(m.meshes.length).toBeGreaterThan(3);
      for (const mesh of m.meshes) for (const v of mesh.pos) expect(Number.isFinite(v)).toBe(true);
      expect(writeVrm(m).byteLength).toBeLessThan(6 * 1024 * 1024);
    }
  }, 120_000);

  it('색만 바꾸면 기억해 둔 옷 모양에 새 색이 들어가고, 원본은 그대로다', () => {
    const count = (m: ReturnType<typeof buildAvatar>) => m.meshes.map((x) => `${x.material}:${x.count}:${x.triCount}`).sort().join();
    const a = buildAvatar(defaultSpec());
    const n = count(a);
    const s = defaultSpec();
    s.outfit.topColor = '#123456';
    const b = buildAvatar(s);
    expect(b.materials.top.color).toBe('#123456');
    expect(count(b)).toBe(n);
    expect(b.rig.extra.length).toBe(a.rig.extra.length);
    expect(b.rig.springs.length).toBe(a.rig.springs.length);
    expect(count(buildAvatar(defaultSpec()))).toBe(n);
  });

  it('머리가 아주 큰 꼬마 체형에서도 얼굴이 지워지지 않는다', () => {
    const s = defaultSpec();
    Object.assign(s.body, { heads: 2.5, height: 1.0, masculine: 1, legs: 0.85, build: 1.25 });
    const m = buildAvatar(s);
    const d = m.skeleton.d;
    const head = (x: { pos: number[] }) => {
      let n = 0;
      for (let i = 1; i < x.pos.length; i += 3) if (x.pos[i] > d.chinY && x.pos[i + 1] > 0) n++;
      return n;
    };
    const ref = buildAvatar(defaultSpec());
    const rd = ref.skeleton.d;
    let r = 0;
    for (const x of ref.meshes) if (x.material === 'skin') for (let i = 1; i < x.pos.length; i += 3) if (x.pos[i] > rd.chinY && x.pos[i + 1] > 0) r++;
    expect(head(m.meshes.find((x) => x.material === 'skin')!)).toBeGreaterThan(r * 0.9);
  });

  it('그림(질감)이 들어간 VRM을 쓰고, 그림마다 PNG가 온전하다', () => {
    const buf = writeVrm(buildAvatar(defaultSpec()));
    const json = readJson(buf);
    expect(json.images.length).toBeGreaterThanOrEqual(3);
    const bin = 20 + new DataView(buf).getUint32(12, true) + 8;
    for (const im of json.images) {
      expect(im.mimeType).toBe('image/png');
      const v = json.bufferViews[im.bufferView];
      const png = new Uint8Array(buf, bin + (v.byteOffset ?? 0), v.byteLength);
      expect([...png.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
      const idat: number[] = [];
      const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
      let w = 0, h = 0;
      for (let o = 8; o < png.length; ) {
        const n = dv.getUint32(o);
        const type = String.fromCharCode(...png.slice(o + 4, o + 8));
        if (type === 'IHDR') { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); }
        if (type === 'IDAT') for (const b of png.subarray(o + 8, o + 8 + n)) idat.push(b);
        o += 12 + n;
      }
      expect(inflateSync(new Uint8Array(idat)).length).toBe((w * 3 + 1) * h);
    }
  });

  it('옛 저장 값에 빠진 항목은 기본값으로 채운다', () => {
    const s = normalizeSpec({ name: '옛날', hair: { color: '#ff0000' } });
    expect(s.hair.color).toBe('#ff0000');
    expect(s.hair.bangs).toBe(defaultSpec().hair.bangs);
    expect(s.custom).toEqual([]);
  });
});
