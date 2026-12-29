// 공방이 쓴 .vrm을 게임과 같은 방법(loadCharacter)으로 읽을 수 있는지 확인한다.
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadCharacter, motionInfo, moveClip, wearsSkirt, withEverydayMoves, type MoveFile } from '@playbox/core';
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

it('새 동작이 붙는다: 다리 모은 서기, 치마용 달리기, 인사 같은 동작', async () => {
  const s = defaultSpec();
  const ch = await loadCharacter(writeVrm(buildAvatar(s)));
  expect(wearsSkirt(ch)).toBe(true);
  const none = moveClip(ch, { name: '빈 동작', fps: 30, length: 30, loop: true, hips: [], turns: {}, pins: [] });
  const c = withEverydayMoves(ch, { idle: none, walk: none, run: none, sprint: none });
  expect(c.idle).not.toBe(none);
  expect(c.walk).toBe(none);
  const slow = motionInfo(c.run).groundSpeed, fast = motionInfo(c.sprint).groundSpeed;
  console.log('달리기 속도', slow.toFixed(2), fast.toFixed(2));
  expect(slow).toBeGreaterThan(2.4);
  expect(fast).toBeGreaterThan(slow * 1.15);
  const moves = JSON.parse(readFileSync(fileURLToPath(new URL('../../public/assets/motions/neko-moves.json', import.meta.url)), 'utf8')) as MoveFile;
  expect(moves.credit).toContain('neko-animator');
  for (const m of moves.clips) {
    const clip = moveClip(ch, m, { inPlace: true });
    expect(clip.tracks.length, m.name).toBeGreaterThan(20);
    expect(clip.tracks.every((t) => t.values.every((v) => Number.isFinite(v))), m.name).toBe(true);
  }
  s.outfit.bottom = 'pants';
  s.outfit.top = 'hoodie';
  expect(wearsSkirt(await loadCharacter(writeVrm(buildAvatar(s))))).toBe(false);
}, 60_000);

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
