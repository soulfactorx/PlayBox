// 공방 캐릭터 몇 가지를 .vrm으로 써서 게임과 같은 방법(loadCharacter)으로 다시 읽고 그림으로 찍는다.
//   npm run snapshot:workshop                → shots/workshop.png (앞·옆·뒤·얼굴 확대·눈 감음·걷기)
//   VARIANTS=default,chibi npm run snapshot:workshop
import { it } from 'vitest';
import * as THREE from 'three/webgpu';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadCharacter, retargetMotions, RIGIFY_DEF_MAP } from '../../packages/core/src/index';
import { LOCOMOTION_MOTIONS } from '../../games/first-game/src/config';
import { buildAvatar, triangleCount } from '../../games/workshop/src/avatar/model';
import { parseBase, setBase } from '../../games/workshop/src/avatar/base';
import { writeVrm } from '../../games/workshop/src/avatar/vrm-writer';
import { VARIANTS } from './variants';
import { Canvas, drawScene } from '../pose-snapshot/raster';

const g = globalThis as Record<string, unknown>;
g.self ??= globalThis;
g.createImageBitmap ??= async () => ({ width: 4, height: 4, close() {} });

/** 칸 하나에만 그리기 (칸 밖으로 넘치지 않게) */
function drawCell(cv: Canvas, ox: number, oy: number, size: number, scene: THREE.Object3D, view: 'front' | 'side' | 'back', center: THREE.Vector3, span: number) {
  const c = new Canvas(size, size);
  drawScene(c, 0, 0, size, scene, view, center, span);
  for (let y = 0; y < size; y++) cv.rgb.set(c.rgb.subarray(y * size * 3, (y + 1) * size * 3), ((oy + y) * cv.w + ox) * 3);
}

const ab = (p: string) => {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

it('공방 캐릭터 그림 찍기', async () => {
  if (process.env.BASE !== 'off') setBase(parseBase(JSON.parse(readFileSync('games/workshop/public/assets/base/female.json', 'utf8')), ab('games/workshop/public/assets/base/female.bin')));
  const names = (process.env.VARIANTS ?? Object.keys(VARIANTS).join(',')).split(',');
  const motions = await new GLTFLoader().parseAsync(ab('games/first-game/public/assets/motions/locomotion.glb'), '');
  const cell = 280;
  const cols = 8;
  const cv = new Canvas(cell * cols, cell * names.length);
  mkdirSync('shots', { recursive: true });
  for (const [row, name] of names.entries()) {
    const spec = VARIANTS[name]();
    const t0 = performance.now();
    const model = buildAvatar(spec);
    const t1 = performance.now();
    const vrm = writeVrm(model);
    const t2 = performance.now();
    if (process.env.SAVE) writeFileSync(`shots/${name}.vrm`, new Uint8Array(vrm));
    const ch = await loadCharacter(vrm);
    const exprs = ch.vrm.expressionManager?.expressions.map((e) => e.expressionName).join(',');
    console.log(`${name}: 삼각형 ${triangleCount(model)}, 재질 ${Object.keys(model.materials).length}, 메시 ${model.meshes.length}, 파일 ${(vrm.byteLength / 1024).toFixed(0)}KB, 만들기 ${(t1 - t0).toFixed(0)}ms, 쓰기 ${(t2 - t1).toFixed(0)}ms, 엉덩이 ${ch.hipsHeight.toFixed(2)}m, 표정 ${exprs}, 팔보정 ${[...ch.restCorrection.keys()].join(',') || '없음'}, 흔들림 뼈 ${(ch.vrm.springBoneManager?.joints.size ?? 0)}개`);
    const scene = new THREE.Scene();
    scene.add(ch.root);
    const H = spec.body.height;
    const center = new THREE.Vector3(0, H / 2, 0);
    const span = H * 1.08;
    ch.vrm.update(0);
    drawCell(cv, 0, row * cell, cell, scene, 'front', center, span);
    drawCell(cv, cell, row * cell, cell, scene, 'side', center, span);
    drawCell(cv, cell * 2, row * cell, cell, scene, 'back', center, span);
    const hc = new THREE.Vector3(0, H - (H / spec.body.heads) * 0.5, 0.2);
    drawCell(cv, cell * 3, row * cell, cell, scene, 'front', hc, (H / spec.body.heads) * 1.25);
    ch.vrm.expressionManager?.setValue('blink', 1);
    ch.vrm.update(0);
    drawCell(cv, cell * 4, row * cell, cell, scene, 'front', hc, (H / spec.body.heads) * 1.25);
    ch.vrm.expressionManager?.setValue('blink', 0);
    for (const [k, e] of (['happy', 'angry'] as const).entries()) {
      ch.vrm.expressionManager?.setValue(e, 1);
      ch.vrm.update(0);
      drawCell(cv, cell * (5 + k), row * cell, cell, scene, 'front', hc, (H / spec.body.heads) * 1.25);
      ch.vrm.expressionManager?.setValue(e, 0);
    }
    // 걷기 동작 한 장면
    const clips = retargetMotions({ scene: motions.scene, clips: motions.animations, boneMap: RIGIFY_DEF_MAP }, ch, LOCOMOTION_MOTIONS) as Record<string, THREE.AnimationClip>;
    const mixer = new THREE.AnimationMixer(ch.vrm.scene);
    mixer.clipAction(clips.run).play();
    for (let k = 0; k < 90; k++) {
      mixer.update(1 / 60);
      ch.root.position.z += 4.5 / 60;
      ch.vrm.update(1 / 60);
    }
    center.z = ch.root.position.z;
    drawCell(cv, cell * 7, row * cell, cell, scene, 'side', center, span);
    ch.dispose();
  }
  cv.savePng(process.env.OUT ?? 'shots/workshop.png');
  console.log('✓ shots/workshop.png (칸: 앞, 옆, 뒤, 얼굴, 눈 감음, 웃음, 화남, 달리기 옆)');
});
