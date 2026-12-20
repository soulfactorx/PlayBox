import type { VRMHumanBoneName } from '@pixiv/three-vrm';

/** VRM 사람 뼈 이름 → 다른 도구가 붙인 뼈 이름 */
export type HumanBoneMap = Partial<Record<VRMHumanBoneName, string>>;

/**
 * Blender Rigify 변형 뼈(DEF-) 이름. Quaternius Universal Animation Library가 이 이름을 쓴다.
 * 손가락: 엄지는 01=손바닥뼈, 02=첫 마디, 03=끝 마디.
 */
export const RIGIFY_DEF_MAP: HumanBoneMap = {
  hips: 'DEF-hips',
  spine: 'DEF-spine.001',
  chest: 'DEF-spine.002',
  upperChest: 'DEF-spine.003',
  neck: 'DEF-neck',
  head: 'DEF-head',
  ...sideMap('left', 'L'),
  ...sideMap('right', 'R'),
};

function sideMap(side: 'left' | 'right', s: 'L' | 'R'): HumanBoneMap {
  const m: Record<string, string> = {
    Shoulder: `DEF-shoulder.${s}`,
    UpperArm: `DEF-upper_arm.${s}`,
    LowerArm: `DEF-forearm.${s}`,
    Hand: `DEF-hand.${s}`,
    UpperLeg: `DEF-thigh.${s}`,
    LowerLeg: `DEF-shin.${s}`,
    Foot: `DEF-foot.${s}`,
    Toes: `DEF-toe.${s}`,
    ThumbMetacarpal: `DEF-thumb.01.${s}`,
    ThumbProximal: `DEF-thumb.02.${s}`,
    ThumbDistal: `DEF-thumb.03.${s}`,
  };
  for (const [finger, name] of [['Index', 'index'], ['Middle', 'middle'], ['Ring', 'ring'], ['Little', 'pinky']] as const) {
    m[`${finger}Proximal`] = `DEF-f_${name}.01.${s}`;
    m[`${finger}Intermediate`] = `DEF-f_${name}.02.${s}`;
    m[`${finger}Distal`] = `DEF-f_${name}.03.${s}`;
  }
  const out: HumanBoneMap = {};
  for (const [k, v] of Object.entries(m)) out[`${side}${k}` as VRMHumanBoneName] = v;
  return out;
}

/**
 * 이름만 보고 사람 뼈를 찾을 때 쓰는 후보 목록 (소문자, 기호 뺀 형태).
 * Mixamo(`mixamorig:LeftArm`), Meshy·Tripo 자동 리깅(대부분 Mixamo식 이름), Rigify, VRoid(`J_Bip_L_UpperArm`) 순으로 적었다.
 */
const CANDIDATES: Partial<Record<VRMHumanBoneName, string[]>> = {
  hips: ['hips', 'pelvis', 'defhips', 'jbipchips', 'hip'],
  spine: ['spine', 'defspine001', 'jbipcspine'],
  chest: ['spine1', 'spine01', 'chest', 'defspine002', 'jbipcchest'],
  upperChest: ['spine2', 'spine02', 'upperchest', 'defspine003', 'jbipcupperchest'],
  neck: ['neck', 'defneck', 'jbipcneck'],
  head: ['head', 'defhead', 'jbipchead'],
};
const SIDE_CANDIDATES: Record<string, (l: string, side: string) => string[]> = {
  Shoulder: (l, s) => [`${s}shoulder`, `shoulder${l}`, `defshoulder${l}`, `jbip${l}shoulder`, `${s}clavicle`, `clavicle${l}`],
  UpperArm: (l, s) => [`${s}arm`, `${s}upperarm`, `upperarm${l}`, `defupperarm${l}`, `jbip${l}upperarm`],
  LowerArm: (l, s) => [`${s}forearm`, `${s}lowerarm`, `forearm${l}`, `lowerarm${l}`, `defforearm${l}`, `jbip${l}lowerarm`],
  Hand: (l, s) => [`${s}hand`, `hand${l}`, `defhand${l}`, `jbip${l}hand`],
  UpperLeg: (l, s) => [`${s}upleg`, `${s}upperleg`, `${s}thigh`, `thigh${l}`, `upperleg${l}`, `defthigh${l}`, `jbip${l}upperleg`],
  LowerLeg: (l, s) => [`${s}leg`, `${s}lowerleg`, `${s}shin`, `${s}calf`, `shin${l}`, `calf${l}`, `lowerleg${l}`, `defshin${l}`, `jbip${l}lowerleg`],
  Foot: (l, s) => [`${s}foot`, `foot${l}`, `deffoot${l}`, `jbip${l}foot`],
  Toes: (l, s) => [`${s}toebase`, `${s}toes`, `${s}toe`, `toe${l}`, `toes${l}`, `deftoe${l}`, `jbip${l}toebase`],
};

/** 뼈 이름을 비교하기 쉽게: 소문자, mixamorig 같은 앞말과 기호 제거 */
export function simplifyBoneName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^mixamorig\d*[:_]?/, '')
    .replace(/^(armature|rig|root)[|:_]/, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * 모델 안의 뼈 이름 목록을 보고 VRM 사람 뼈 이름에 짝을 지어 준다.
 * 손가락은 이름이 제각각이라 찾지 않는다 (없어도 걷고 뛰는 데는 문제없다).
 */
export function guessHumanBoneMap(boneNames: string[]): HumanBoneMap {
  const bySimple = new Map<string, string>();
  for (const n of boneNames) {
    const s = simplifyBoneName(n);
    if (!bySimple.has(s)) bySimple.set(s, n);
  }
  const out: HumanBoneMap = {};
  const used = new Set<string>();
  const pick = (bone: VRMHumanBoneName, cands: string[]) => {
    for (const c of cands) {
      const hit = bySimple.get(c);
      if (hit && !used.has(hit)) {
        out[bone] = hit;
        used.add(hit);
        return;
      }
    }
  };
  // 왼쪽·오른쪽 팔다리를 먼저 찾아야 'leftleg' 같은 이름이 몸통 후보와 헷갈리지 않는다.
  for (const [side, l] of [['left', 'l'], ['right', 'r']] as const) {
    for (const [part, fn] of Object.entries(SIDE_CANDIDATES)) {
      pick(`${side}${part}` as VRMHumanBoneName, fn(l, side));
    }
  }
  for (const [bone, cands] of Object.entries(CANDIDATES)) pick(bone as VRMHumanBoneName, cands!);
  return out;
}

/** 걷고 뛰려면 꼭 있어야 하는 뼈. 하나라도 없으면 그 모델로는 움직일 수 없다. */
export const REQUIRED_HUMAN_BONES: VRMHumanBoneName[] = [
  'hips', 'spine', 'head',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot',
  'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand',
];
