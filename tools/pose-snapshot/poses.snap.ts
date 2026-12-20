// 캐릭터에 동작을 입혀 앞·옆 모습을 그림으로 찍는다 (shots/poses.png).
// 클라우드 브라우저에는 3D 그래픽이 없어서, 동작이 제대로 입혀졌는지는 이 그림으로 먼저 확인한다.
//
//   npm run snapshot                                   ← 기본 캐릭터, 기본 동작들
//   CHAR=games/first-game/public/assets/characters/hero.vrm npm run snapshot
//   CLIPS=walk,run FRAMES=6 npm run snapshot
import { it } from 'vitest';
import * as THREE from 'three/webgpu';
import { mkdirSync, readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadCharacter, retargetMotions, RIGIFY_DEF_MAP, motionInfo } from '../../packages/core/src/index';
import { LOCOMOTION_MOTIONS } from '../../games/first-game/src/config';
import { Canvas, drawScene } from './raster';

// node에는 브라우저 기능 일부가 없어서 흉내만 낸다 (그림 텍스처는 읽지 않고 재질 색만 쓴다).
const g = globalThis as Record<string, unknown>;
g.self ??= globalThis;
g.createImageBitmap ??= async () => ({ width: 4, height: 4, close() {} });
g.ProgressEvent ??= class extends Event {
  constructor(t: string, o = {}) {
    super(t);
    Object.assign(this, o);
  }
};

const ab = (p: string) => {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

it('자세 그림 찍기', async () => {
  const ch = await loadCharacter(ab(process.env.CHAR ?? 'games/first-game/public/assets/characters/test-hero.vrm'));
  const gltf = await new GLTFLoader().parseAsync(ab(process.env.MOTIONS ?? 'games/first-game/public/assets/motions/locomotion.glb'), '');
  const clips = retargetMotions({ scene: gltf.scene, clips: gltf.animations, boneMap: RIGIFY_DEF_MAP }, ch, LOCOMOTION_MOTIONS) as Record<string, THREE.AnimationClip>;
  console.log(`캐릭터: ${ch.name} (엉덩이 ${ch.hipsHeight.toFixed(2)}m, 배율 ${ch.scale}, glb 변환 ${ch.converted}, 팔 보정 ${[...ch.restCorrection.keys()].join(',') || '없음'})`);
  for (const [k, c] of Object.entries(clips)) console.log(`  ${k}: ${c.duration.toFixed(2)}초, 원래 속도 ${motionInfo(c).groundSpeed.toFixed(2)}m/s`);

  const scene = new THREE.Scene();
  scene.add(ch.root);
  const mixer = new THREE.AnimationMixer(ch.vrm.scene);
  const rows = (process.env.CLIPS ?? 'rest,idle,walk,run,jumpStart,land').split(',');
  const frames = Number(process.env.FRAMES ?? 4);
  const cell = 300;
  const cv = new Canvas(cell * frames, cell * 2 * rows.length);
  rows.forEach((name, row) => {
    for (let f = 0; f < frames; f++) {
      mixer.stopAllAction();
      if (name === 'rest') ch.vrm.humanoid.resetNormalizedPose();
      else {
        const c = clips[name];
        if (!c) throw new Error(`동작 ${name} 없음`);
        mixer.clipAction(c).play();
        mixer.setTime((c.duration * 0.999 * f) / frames);
      }
      ch.vrm.update(0);
      const center = new THREE.Vector3(0, ch.hipsHeight, 0);
      drawScene(cv, f * cell, row * 2 * cell, cell, scene, 'front', center, 2.0);
      drawScene(cv, f * cell, (row * 2 + 1) * cell, cell, scene, 'side', center, 2.0);
    }
  });
  mkdirSync('shots', { recursive: true });
  cv.savePng(process.env.OUT ?? 'shots/poses.png');
  console.log('✓ shots/poses.png (줄마다 위: 앞모습, 아래: 옆모습. 옆모습은 왼쪽이 캐릭터 앞)');
});
