// anime-body를 공방의 기본 몸으로 쓰기: 폰에 저장한 꾸러미(Kit)를 기본 모델(BaseData) 모양으로 감싼다.
import type { BaseData } from '../base';
import { BONE_NAMES, type BoneName, type Vec3 } from '../skeleton';
import type { Kit } from './convert';
import { AnimeBody } from './gen';

/** 이용 조건이 정한 표시 문구 (작품과 도구 양쪽에 넣는다) */
export const AB_CREDIT = '3D model: anime-body (Model Data Terms 1.1)';
export const AB_URL = 'https://github.com/aigamedev916/anime-body';
export const AB_TERMS = 'https://github.com/aigamedev916/anime-body/blob/v0.2.0/LICENSE-MODEL.ja.md';
export const AB_FILE = 'https://github.com/aigamedev916/anime-body/releases/download/v0.2.0/body_gen.bin';

export function animeBase(kit: Kit): BaseData {
  const gen = new AnimeBody(kit);
  const n = kit.skin;
  // 손가락 뼈는 모양을 바꿀 때 손과 한 덩어리로 다룬다
  const nameOf = kit.bones.map((b) => b.name);
  const toHuman = nameOf.map((_, k) => {
    let i = k;
    while (i >= 0 && !(BONE_NAMES as readonly string[]).includes(nameOf[i])) i = kit.bones[i].parent;
    return Math.max(0, BONE_NAMES.indexOf(nameOf[i] as BoneName));
  });
  const joints = new Uint8Array(kit.count * 4);
  const weights = new Float32Array(kit.count * 4);
  for (let i = 0; i < kit.count; i++) {
    // 같은 뼈가 된 가중치는 합친다
    const sum = new Map<number, number>();
    for (let k = 0; k < 4; k++) {
      const w = kit.weights[i * 4 + k];
      if (w > 0) sum.set(toHuman[kit.joints[i * 4 + k]], (sum.get(toHuman[kit.joints[i * 4 + k]]) ?? 0) + w);
    }
    [...sum].forEach(([j, w], k) => {
      joints[i * 4 + k] = j;
      weights[i * 4 + k] = w;
    });
  }
  const at = (name: string): Vec3 => {
    const k = nameOf.indexOf(name);
    return [kit.place[k * 3], kit.place[k * 3 + 1], kit.place[k * 3 + 2]];
  };
  const rest = {} as BaseData['rest'];
  for (const b of BONE_NAMES) rest[b] = { head: at(b), tail: tailOf(b, at, kit) };
  const skin = kit.parts[0];
  const L = kit.land;
  return {
    count: n,
    pos: kit.pos.slice(0, n * 3),
    nrm: new Float32Array(n * 3),
    idx: kit.idx.slice(skin.from * 3, skin.to * 3),
    joints,
    weights,
    bones: [...BONE_NAMES],
    rest,
    morphs: new Map(),
    landmarks: { top: L.top, chin: L.chin, eye: L.eye, noseTip: L.noseTip, mouth: L.mouth, earRoot: L.ear, bust: [0, 1.1, 0.1], crotch: kit.marks[1][1] },
    credit: { title: 'anime-body', author: 'anime-body authors', license: 'Model Data Terms 1.1', licenseUrl: AB_TERMS, source: AB_URL, changes: 'PlayBox: reshaped and dressed in PlayBox workshop' },
    gen,
  };
}

/** 뼈 끝: 길이를 늘일 방향 */
export function tailOf(b: BoneName, at: (n: string) => Vec3, kit: Kit): Vec3 {
  const next: Partial<Record<BoneName, string>> = { hips: 'spine', spine: 'chest', chest: 'upperChest', upperChest: 'neck', neck: 'head' };
  for (const s of ['left', 'right'] as const) {
    next[`${s}Shoulder`] = `${s}UpperArm`;
    next[`${s}UpperArm`] = `${s}LowerArm`;
    next[`${s}LowerArm`] = `${s}Hand`;
    next[`${s}Hand`] = `${s}MiddleProximal`;
    next[`${s}UpperLeg`] = `${s}LowerLeg`;
    next[`${s}LowerLeg`] = `${s}Foot`;
    next[`${s}Foot`] = `${s}Toes`;
  }
  const n = next[b];
  if (n) return at(n);
  const p = at(b);
  return b === 'head' ? [p[0], kit.land.top, p[2]] : [p[0], p[1], p[2] + 0.04];
}
