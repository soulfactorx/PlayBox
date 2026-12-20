// 설정(키, 등신, 체형)에서 뼈 위치와 몸 치수를 계산한다.
// 좌표: 위 +Y, 캐릭터는 +Z를 보고, 캐릭터의 왼쪽이 +X (VRM 1.0 기준). 단위 m. 처음 자세는 T자.
import type { BodySpec, FaceSpec } from './spec';

export type Vec3 = [number, number, number];

export const BONE_NAMES = [
  'hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
  'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
  'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];

export const BONE_PARENT: Record<BoneName, BoneName | null> = {
  hips: null, spine: 'hips', chest: 'spine', upperChest: 'chest', neck: 'upperChest', head: 'neck',
  leftShoulder: 'upperChest', leftUpperArm: 'leftShoulder', leftLowerArm: 'leftUpperArm', leftHand: 'leftLowerArm',
  rightShoulder: 'upperChest', rightUpperArm: 'rightShoulder', rightLowerArm: 'rightUpperArm', rightHand: 'rightLowerArm',
  leftUpperLeg: 'hips', leftLowerLeg: 'leftUpperLeg', leftFoot: 'leftLowerLeg', leftToes: 'leftFoot',
  rightUpperLeg: 'hips', rightLowerLeg: 'rightUpperLeg', rightFoot: 'rightLowerLeg', rightToes: 'rightFoot',
};

export const boneIndex = (n: BoneName): number => BONE_NAMES.indexOf(n);

export interface Skeleton {
  /** 뼈마다 월드 위치 (처음 자세) */
  pos: Record<BoneName, Vec3>;
  /** 몸 치수 */
  d: BodyDims;
}

export interface BodyDims {
  height: number;
  headH: number;
  /** 머리 중심 (머리 모양 타원의 중심) */
  headC: Vec3;
  /** 머리 반지름: 가로, 세로, 앞뒤 */
  headR: Vec3;
  chinY: number;
  neckY: number;
  neckR: number;
  /** 어깨 끝 (팔 관절) 높이 */
  shoulderY: number;
  shoulderHalf: number;
  chestY: number;
  chestHalf: number;
  waistY: number;
  waistHalf: number;
  hipY: number;
  hipHalf: number;
  /** 엉덩이 아래 가랑이 높이 */
  crotchY: number;
  /** 몸통 앞뒤 반두께 배율 기준 */
  depth: number;
  legX: number;
  kneeY: number;
  ankleY: number;
  footLen: number;
  armR: [number, number, number, number];
  legR: [number, number, number, number];
  /** 손끝 x */
  fingerX: number;
  /** 몸 치수 배율 (기본 체형 = 1) */
  ws: number;
  masc: number;
  bust: number;
  /** 0 = 꼬마, 1 = 늘씬 */
  slim: number;
  /** 얼굴 모양 (0..1) */
  jaw: number;
  chin: number;
  cheek: number;
  /** 얼굴 아래쪽 세로 배율 */
  lowerY: number;
  nose: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function buildSkeleton(body: BodySpec, face?: Partial<FaceSpec>): Skeleton {
  const H = clamp(body.height, 0.8, 2.1);
  const N = clamp(body.heads, 2.5, 8.5);
  const m = clamp(body.masculine, 0, 1);
  const slim = clamp((N - 2.5) / 5.5, 0, 1);
  const headH = H / N;
  const chinY = H - headH;
  const B = chinY; // 턱 아래 몸 길이
  const ws = (B / 1.371) * (1 + 0.3 * (1 - slim)) * clamp(body.build, 0.7, 1.4);
  const wsH = B / 1.371; // 길이용 배율

  // 머리: 애니풍은 가로가 넓고, 꼬마일수록 더 동그랗다.
  const headR: Vec3 = [headH * lerp(0.47, 0.41, slim) * (1 + 0.04 * m), headH * 0.5, headH * lerp(0.47, 0.44, slim)];
  const headC: Vec3 = [0, chinY + headH * 0.5, -headH * 0.02];

  const neckLen = B * lerp(0.03, 0.058, slim) * (1 + 0.1 * m);
  const neckY = chinY - neckLen;
  const neckR = ws * lerp(0.03, 0.04, m) * lerp(1.15, 1, slim);

  const legScale = clamp(body.legs, 0.8, 1.2);
  const legLen = B * lerp(0.4, 0.555, slim) * legScale;
  const hipJointY = legLen;
  const hipY = hipJointY + B * 0.035;
  const ankleY = 0.07 * wsH;
  const kneeY = ankleY + (hipJointY - ankleY) * 0.49;

  const shoulderHalf = ws * lerp(0.16, 0.205, m);
  const chestHalf = ws * lerp(0.13, 0.158, m);
  const waistHalf = ws * lerp(0.108, 0.135, m);
  const hipHalf = ws * lerp(0.162, 0.14, m);
  const legX = hipHalf * 0.54;

  const armR: [number, number, number, number] = [
    ws * lerp(0.033, 0.043, m),
    ws * lerp(0.025, 0.032, m),
    ws * lerp(0.029, 0.036, m),
    ws * lerp(0.02, 0.025, m),
  ];
  const legR: [number, number, number, number] = [
    ws * lerp(0.074, 0.07, m),
    ws * lerp(0.043, 0.046, m),
    ws * lerp(0.05, 0.052, m),
    ws * lerp(0.027, 0.03, m),
  ];

  const shoulderY = neckY - armR[0] * 1.15 - 0.006;
  const torsoLen = neckY - hipY;
  const chestY = hipY + torsoLen * 0.62;
  const waistY = hipY + torsoLen * 0.3;
  const crotchY = hipJointY - legR[0] * 0.7;

  const armTotal = lerp(B * 0.37, H / 2 - shoulderHalf, slim);
  const upperLen = armTotal * 0.42;
  const lowerLen = armTotal * 0.37;
  const handLen = armTotal * 0.21;
  const footLen = 0.22 * ws * lerp(1.05, 1, slim);

  const ax = (side: number, x: number): number => side * x;
  const pos = {} as Record<BoneName, Vec3>;
  pos.hips = [0, hipY, 0];
  pos.spine = [0, hipY + torsoLen * 0.15, 0];
  pos.chest = [0, hipY + torsoLen * 0.42, 0];
  pos.upperChest = [0, hipY + torsoLen * 0.7, 0];
  pos.neck = [0, neckY, -0.005];
  pos.head = [0, chinY + headH * 0.08, -headH * 0.03];
  for (const [name, side] of [['left', 1], ['right', -1]] as const) {
    pos[`${name}Shoulder`] = [ax(side, shoulderHalf * 0.15), shoulderY + 0.01, -0.01];
    pos[`${name}UpperArm`] = [ax(side, shoulderHalf - armR[0] * 0.6), shoulderY, -0.01];
    const ux = shoulderHalf - armR[0] * 0.6;
    pos[`${name}LowerArm`] = [ax(side, ux + upperLen), shoulderY, -0.01];
    pos[`${name}Hand`] = [ax(side, ux + upperLen + lowerLen), shoulderY, -0.01];
    pos[`${name}UpperLeg`] = [ax(side, legX), hipJointY, 0];
    pos[`${name}LowerLeg`] = [ax(side, legX * 0.92), kneeY, 0.005];
    pos[`${name}Foot`] = [ax(side, legX * 0.88), ankleY, -0.01];
    pos[`${name}Toes`] = [ax(side, legX * 0.88), 0.022 * wsH, footLen * 0.62];
  }
  const fingerX = shoulderHalf - armR[0] * 0.6 + upperLen + lowerLen + handLen;

  return {
    pos,
    d: {
      height: H, headH, headC, headR, chinY, neckY, neckR, shoulderY, shoulderHalf, chestY, chestHalf,
      waistY, waistHalf, hipY, hipHalf, crotchY, depth: ws, legX, kneeY, ankleY, footLen, armR, legR, fingerX,
      ws, masc: m, bust: clamp(body.bust, 0, 1) * (1 - m), slim,
      jaw: clamp(face?.jaw ?? 0.45, 0, 1),
      chin: clamp(face?.chin ?? 0.6, 0, 1),
      cheek: clamp(face?.cheek ?? 0.35, 0, 1),
      lowerY: lerp(0.9, 1.1, clamp(face?.faceLength ?? 0.45, 0, 1)),
      nose: clamp(face?.nose ?? 1, 0, 1.6),
    },
  };
}
