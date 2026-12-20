import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Character } from './load-character';
import { retargetClip, type RetargetInfo } from './retarget';
import type { HumanBoneMap } from './rig-maps';

/** 동작 모음 파일 하나 (뼈대 + 여러 동작) */
export interface MotionLibrary {
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
  boneMap: HumanBoneMap;
}

/** 동작만 들어 있는 .glb를 불러온다. boneMap은 그 파일의 뼈 이름표 (예: RIGIFY_DEF_MAP). */
export async function loadMotionLibrary(url: string, boneMap: HumanBoneMap): Promise<MotionLibrary> {
  const gltf = await new GLTFLoader().loadAsync(url);
  return { scene: gltf.scene, clips: gltf.animations, boneMap };
}

/**
 * 모음에서 이름으로 동작을 골라 캐릭터용으로 바꾼다.
 * names: { 내가 부를 이름: 파일 안의 동작 이름 }
 */
export function retargetMotions<K extends string>(
  lib: MotionLibrary,
  character: Character,
  names: Record<K, string>,
): Record<K, THREE.AnimationClip> {
  const out = {} as Record<K, THREE.AnimationClip>;
  for (const [key, clipName] of Object.entries(names) as [K, string][]) {
    const clip = lib.clips.find((c) => c.name === clipName);
    if (!clip) throw new Error(`동작 '${clipName}'을(를) 찾지 못했어요.`);
    out[key] = retargetClip(lib.scene, clip, lib.boneMap, character.vrm.humanoid, {
      metaVersion: character.vrm.meta?.metaVersion,
      restCorrection: character.restCorrection,
    });
  }
  return out;
}

/** retargetClip이 재어 둔 정보 (이동 속도, 발 박자) */
export function motionInfo(clip: THREE.AnimationClip | undefined): RetargetInfo {
  return (clip?.userData?.retarget as RetargetInfo | undefined) ?? { groundSpeed: 0, leftFootForward: 0 };
}
