// 공방이 쓴 .vrm을 게임과 같은 방법(loadCharacter)으로 읽을 수 있는지 확인한다.
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadCharacter } from '@playbox/core';
import { getBase, parseBase, setAnimeBase, setBase } from './base';
import { convertAnimeBody } from './animebody/convert';
import { fakeFile, fakePicture } from './animebody/fake-file';
import { animeBase } from './animebody/use';
import { buildAvatar } from './model';
import { defaultSpec } from './spec';
import { writeVrm } from './vrm-writer';

const g = globalThis as Record<string, unknown>;
g.self ??= globalThis;
g.createImageBitmap ??= async () => ({ width: 4, height: 4, close() {} });

const asset = (f: string) => fileURLToPath(new URL(`../../public/assets/base/${f}`, import.meta.url));

it('게임에서 읽힌다: 뼈, 표정, 흔들리는 뼈, 그림이 다 있다', async () => {
  const b = readFileSync(asset('female.bin'));
  setBase(parseBase(JSON.parse(readFileSync(asset('female.json'), 'utf8')), b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer));
  const ch = await loadCharacter(writeVrm(buildAvatar(defaultSpec())));
  expect(ch.hipsHeight).toBeGreaterThan(0.6);
  for (const e of ['blink', 'happy', 'angry', 'sad', 'surprised']) expect(ch.vrm.expressionManager?.getExpression(e)).toBeTruthy();
  expect(ch.vrm.springBoneManager?.joints.size ?? 0).toBeGreaterThan(20);
  let maps = 0;
  ch.root.traverse((o) => {
    const m = (o as unknown as { material?: unknown }).material;
    for (const x of Array.isArray(m) ? m : m ? [m] : []) if ((x as { map?: unknown }).map) maps++;
  });
  expect(maps).toBeGreaterThanOrEqual(3);
}, 30_000);

it('anime-body 몸으로 만든 것도 읽힌다: 말하는 입 모양과 손가락까지', async () => {
  setAnimeBase(animeBase(await convertAnimeBody(fakeFile(getBase()!), fakePicture)));
  try {
    const s = defaultSpec();
    s.body.base = 'anime';
    const ch = await loadCharacter(writeVrm(buildAvatar(s)));
    for (const e of ['blink', 'blinkLeft', 'happy', 'aa', 'ih', 'ou', 'ee', 'oh']) expect(ch.vrm.expressionManager?.getExpression(e), e).toBeTruthy();
    expect(ch.vrm.humanoid.getRawBoneNode('leftMiddleProximal')).toBeTruthy();
    let moved = 0;
    ch.root.traverse((o) => {
      const p = (o as unknown as { geometry?: { morphAttributes: Record<string, { array: ArrayLike<number> }[]> } }).geometry?.morphAttributes.position;
      for (const a of p ?? []) for (let i = 0; i < a.array.length; i++) if (a.array[i]) moved++;
    });
    expect(moved).toBeGreaterThan(100);
  } finally {
    setAnimeBase(null);
  }
}, 60_000);
