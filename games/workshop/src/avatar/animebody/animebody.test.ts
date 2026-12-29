import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseBase, setAnimeBase, setBase, type BaseData } from '../base';
import { buildAvatar } from '../model';
import { BONE_NAMES } from '../skeleton';
import { defaultSpec, normalizeSpec } from '../spec';
import { writeVrm } from '../vrm-writer';
import { convertAnimeBody } from './convert';
import { fakeFile, fakePicture } from './fake-file';
import { fitRatios, linear, tight } from './solve';
import { crc32, Table } from './table';
import { animeBase } from './use';

const asset = (f: string) => fileURLToPath(new URL(`../../../public/assets/base/${f}`, import.meta.url));
let base: BaseData;
let file: ArrayBuffer;

const anime = () => {
  const s = defaultSpec();
  s.body.base = 'anime';
  return s;
};
const readJson = (buf: ArrayBuffer) => JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, new DataView(buf).getUint32(12, true))));

describe('anime-body 계산', () => {
  it('파일 검사값이 표준 CRC32와 같다', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new TextEncoder().encode('xx123456789'), 2)).toBe(0xcbf43926);
  });

  it('줄자는 움푹한 곳을 가로질러 팽팽하게 감긴다', () => {
    expect(tight(Float64Array.from([0, 0, 2, 0, 2, 1, 1, 0.5, 0, 1, 1, 0, 2, 0]))).toBeCloseTo(6);
  });

  it('여섯 개짜리 연립방정식을 푼다', () => {
    const m = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (__, j) => ((i * 7 + j * j * 3) % 11) + (i + j === 5 ? 9 : 0)));
    const x = [1, -2, 0.5, 3, 0, 4];
    linear(m, m.map((r) => r.reduce((s, v, k) => s + v * x[k], 0))).forEach((v, k) => expect(v).toBeCloseTo(x[k], 8));
  });

  it('어울리지 않는 치수는 만들 수 있는 끝까지만 간다', () => {
    const r = fitRatios([0.5, 2, 1, 1, 1, 1]);
    expect(r[1]).toBeLessThan(1.21);
    expect(r[0]).toBeGreaterThan(1);
    expect(fitRatios([1, 1, 1, 1, 1, 1])).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe('anime-body 몸으로 만들기 (가짜 파일)', () => {
  beforeAll(async () => {
    const b = readFileSync(asset('female.bin'));
    base = parseBase(JSON.parse(readFileSync(asset('female.json'), 'utf8')), b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
    setBase(base);
    file = fakeFile(base);
    setAnimeBase(animeBase(await convertAnimeBody(file, fakePicture)));
  }, 60_000);
  afterAll(() => setAnimeBase(null));

  it('엉뚱하거나 깨진 파일은 알아듣게 거절한다', () => {
    expect(() => new Table(new ArrayBuffer(10))).toThrow('body_gen.bin');
    const bad = file.slice(0);
    new Uint8Array(bad)[bad.byteLength - 1] ^= 1;
    expect(() => new Table(bad)).toThrow('온전하지');
  });

  it('표정 열 가지와 손가락 뼈, 출처와 이용 조건을 VRM에 넣는다', () => {
    const model = buildAvatar(anime());
    const json = readJson(writeVrm(model));
    const vrm = json.extensions.VRMC_vrm;
    for (const e of ['blink', 'blinkLeft', 'blinkRight', 'happy', 'angry', 'sad', 'surprised', 'aa', 'ih', 'ou', 'ee', 'oh']) expect(vrm.expressions.preset[e]?.morphTargetBinds.length, e).toBeGreaterThan(0);
    expect(vrm.humanoid.humanBones.leftMiddleProximal).toBeDefined();
    expect(Object.keys(vrm.humanoid.humanBones)).toEqual(expect.arrayContaining([...BONE_NAMES]));
    expect(vrm.meta.copyrightInformation).toContain('anime-body');
    expect(vrm.meta.copyrightInformation).toContain('https://github.com/aigamedev916/anime-body');
    expect(vrm.meta.otherLicenseUrl).toContain('LICENSE-MODEL.ja.md');
    expect(vrm.meta.creditNotation).toBe('required');
    expect(vrm.meta.allowRedistribution).toBe(false);
  }, 30_000);

  it('적은 치수(cm)대로 만들어진다', () => {
    const s = anime();
    s.body.tape = { waist: buildAvatar(anime()).tape!.waist + 3 };
    expect(buildAvatar(s).tape!.waist).toBeCloseTo(s.body.tape.waist, 0);
  }, 30_000);

  it('값이 깨지지 않고 가중치 합이 1이다', () => {
    for (const change of [() => {}, (s: ReturnType<typeof anime>) => Object.assign(s.body, { heads: 3, height: 1, masculine: 1, build: 1.25 }), (s: ReturnType<typeof anime>) => (s.face.mouth = 'open')]) {
      const s = anime();
      change(s);
      const m = buildAvatar(s);
      let bad = 0;
      for (const x of m.meshes) {
        for (const v of x.pos) if (!Number.isFinite(v)) bad++;
        for (let i = 0; i < x.weights.length; i += 4) if (Math.abs(x.weights[i] + x.weights[i + 1] + x.weights[i + 2] + x.weights[i + 3] - 1) > 1e-3) bad++;
        for (const j of x.joints) if (j >= BONE_NAMES.length + m.rig.extra.length) bad++;
      }
      expect(bad).toBe(0);
    }
  }, 60_000);

  it('예전 저장은 기본 몸 그대로 열리고, 파일이 없으면 기본 몸으로 보여 준다', () => {
    const old = JSON.parse(JSON.stringify(defaultSpec()));
    delete old.body.base;
    delete old.body.tape;
    const spec = normalizeSpec(old);
    expect(spec.body.base).toBe('basic');
    expect(buildAvatar(spec).credit).toContain('ALexz.art');
    expect(buildAvatar(anime()).credit).toContain('anime-body');
    setAnimeBase(null);
    expect(buildAvatar(anime()).credit).toContain('ALexz.art');
  }, 30_000);
});
