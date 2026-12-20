import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const sample = (() => {
  const b = readFileSync('games/first-game/public/assets/characters/test-hero.vrm');
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
})();

vi.mock('@playbox/core', () => ({
  storeGet: async (k: string) => (k === 'vrm:sample' ? sample : undefined),
  storeSet: async () => undefined,
  storeDel: async () => undefined,
}));

import { buildExternal, inspectVrm } from './external';
import { readGlb } from './avatar/glb';
import { defaultSpec, normalizeSpec } from './avatar/spec';
import { buildAvatar } from './avatar/model';
import { writeVrm } from './avatar/vrm-writer';

describe('.vrm 열기', () => {
  it('공방 파일에는 설정이 들어 있어 그대로 되살린다', () => {
    const s = defaultSpec();
    s.hair.tail = 'twin';
    s.body.heads = 5.5;
    const json = readGlb(writeVrm(buildAvatar(s))).json;
    expect(normalizeSpec(json.asset.extras.playboxWorkshop)).toEqual(normalizeSpec(s));
  });

  it('다른 곳에서 만든 VRM 정보와 재질을 읽는다', () => {
    const info = inspectVrm(sample);
    expect(info.version).toBe('1');
    expect(info.materials.length).toBeGreaterThan(3);
  });

  it('재질 색을 덧입히면 그 재질 색만 바뀌고 나머지는 그대로다', async () => {
    const s = defaultSpec();
    s.base = { vrmId: 'sample', tints: { 0: '#ff0000' } };
    const r = await buildExternal(s);
    const before = readGlb(sample).json;
    const after = readGlb(r.bytes).json;
    if (!r.info.canModify) return expect(r.bytes).toBe(sample);
    const c0 = before.materials[0].pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
    const c1 = after.materials[0].pbrMetallicRoughness.baseColorFactor;
    expect(c1[0]).toBeCloseTo(c0[0]);
    expect(c1[1]).toBeCloseTo(0);
    expect(after.materials[1]).toEqual(before.materials[1]);
    expect(after.nodes.length).toBe(before.nodes.length);
  });
});
