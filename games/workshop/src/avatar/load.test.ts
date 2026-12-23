// 공방이 쓴 .vrm을 게임과 같은 방법(loadCharacter)으로 읽을 수 있는지 확인한다.
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadCharacter } from '@playbox/core';
import { parseBase, setBase } from './base';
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
