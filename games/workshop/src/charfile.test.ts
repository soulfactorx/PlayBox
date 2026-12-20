import { describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
vi.mock('@playbox/core', () => ({
  storeGet: async (k: string) => store.get(k),
  storeSet: async (k: string, v: unknown) => void store.set(k, v),
}));

import { makeCharFile, readCharFile } from './charfile';
import { defaultSpec } from './avatar/spec';

describe('캐릭터 파일 (.pbchar)', () => {
  it('설정과 소품을 담았다가 그대로 되살린다', async () => {
    const s = defaultSpec();
    s.name = '테스트';
    s.face.sculpt.jawAngle = 0.7;
    s.body.sculpt.waist = -0.4;
    s.hair.tail = 'twin';
    s.custom.push({ id: 'p1', name: '모자', bone: 'head', offset: [0, 0.1, 0], rotation: [0, 0, 0], scale: 1 });
    s.custom.push({ id: 'gone', name: '없는 소품', bone: 'head', offset: [0, 0, 0], rotation: [0, 0, 0], scale: 1 });
    store.set('part:p1', new Uint8Array([1, 2, 3, 250]).buffer);
    const { blob, missing } = await makeCharFile(s);
    expect(missing).toEqual(['없는 소품']);
    store.clear();
    const opened = await readCharFile(new File([await blob.text()], '테스트.pbchar'));
    expect(opened.face.sculpt.jawAngle).toBe(0.7);
    expect(opened.body.sculpt.waist).toBe(-0.4);
    expect(opened.hair.tail).toBe('twin');
    expect(opened.custom.map((p) => p.name)).toEqual(['모자']);
    expect([...new Uint8Array(store.get('part:p1') as ArrayBuffer)]).toEqual([1, 2, 3, 250]);
  });

  it('다른 파일은 거절한다', async () => {
    await expect(readCharFile(new File(['{"a":1}'], 'x.pbchar'))).rejects.toThrow();
  });
});
