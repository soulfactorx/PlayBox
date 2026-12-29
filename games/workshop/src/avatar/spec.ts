// 캐릭터 설정 한 벌. 공방 화면의 모든 선택과 슬라이더가 여기에 모인다.
// 이 값만 있으면 언제든 같은 캐릭터를 다시 만들 수 있어서, 폰에 저장할 때도 이것만 저장한다.

export interface BodySpec {
  /** 키 (m) */
  height: number;
  /** 등신: 키를 머리 길이로 나눈 값. 2.5(꼬마)~8(늘씬) */
  heads: number;
  /** 0 = 여성 체형, 1 = 남성 체형 */
  masculine: number;
  /** 다리 길이 배율 (0.85~1.15) */
  legs: number;
  /** 몸 굵기 배율 (0.8~1.25) */
  build: number;
  /** 가슴 (0~1) */
  bust: number;
  skin: string;
  /** 세밀 조정 값 (sculpt.ts의 BODY_SCULPT) */
  sculpt: Record<string, number>;
  /** 어느 몸으로 만드는지: 기본 모델 또는 사용자가 넣은 anime-body */
  base: 'basic' | 'anime';
  /** 직접 적은 둘레 (cm). anime-body 몸에서만 쓴다. 이름은 bust, waist, hip, thigh, calf, neck */
  tape: Record<string, number>;
}

export interface FaceSpec {
  eyeStyle: EyeStyle;
  /** 눈 크기 배율 (0.7~1.4) */
  eyeSize: number;
  /** 눈 사이 간격 배율 (0.85~1.15) */
  eyeGap: number;
  /** 눈 높이 (-1~1) */
  eyeHeight: number;
  iris: string;
  /** 오른쪽 눈 색. 비우면 왼쪽과 같음(오드아이용) */
  iris2: string;
  brow: BrowStyle;
  mouth: MouthStyle;
  /** 볼 홍조 */
  blush: boolean;
  /** 턱 너비 (0 좁게 ~ 1 넓게) */
  jaw: number;
  /** 턱 끝 (0 둥글게 ~ 1 뾰족하게) */
  chin: number;
  /** 볼살 (0~1) */
  cheek: number;
  /** 얼굴 아래쪽 길이 (0 짧게 ~ 1 길게) */
  faceLength: number;
  /** 눈꼬리 (-1 처짐 ~ 1 올라감) */
  eyeTilt: number;
  /** 눈 세로 크기 (0 가늘게 ~ 1 동그랗게) */
  eyeRound: number;
  /** 눈동자 크기 배율 (0.8~1.25) */
  irisSize: number;
  /** 속눈썹 진하기 (0.5~1.6) */
  lashes: number;
  /** 눈썹 높이 (-1~1) */
  browHeight: number;
  /** 눈썹 두께 배율 (0.6~1.8) */
  browThick: number;
  /** 입 크기 배율 (0.6~1.5) */
  mouthSize: number;
  /** 입 높이 (-1~1) */
  mouthHeight: number;
  /** 콧날 (0 없음 ~ 1.5) */
  nose: number;
  /** 코 그리는 방식 */
  noseStyle: NoseStyle;
  /** 세밀 조정 값 (sculpt.ts의 FACE_SCULPT) */
  sculpt: Record<string, number>;
}

export type NoseStyle = 'shadow' | 'dot' | 'line' | 'none';

export type EyeStyle = 'round' | 'sharp' | 'droopy' | 'cat' | 'sleepy';
export type BrowStyle = 'soft' | 'straight' | 'angry' | 'worried' | 'thick';
export type MouthStyle = 'smile' | 'small' | 'open' | 'cat' | 'flat';

export interface HairSpec {
  bangs: BangsStyle;
  back: BackStyle;
  tail: TailStyle;
  side: SideStyle;
  ahoge: AhogeStyle;
  /** 뒷머리 길이 (0~1) */
  length: number;
  /** 묶은 머리(포니테일 등) 길이 (0~1) */
  tailLength: number;
  /** 머리 숱/부피 (0~1) */
  volume: number;
  /** 앞머리 길이 (0~1) */
  bangsLength: number;
  color: string;
  /** 묶은 머리 끈/리본 색 */
  tieColor: string;
}

export type BangsStyle = 'straight' | 'parted' | 'side' | 'spiky' | 'long' | 'none';
export type BackStyle = 'short' | 'bob' | 'straight' | 'wavy' | 'hime' | 'spiky';
export type TailStyle = 'none' | 'ponytail' | 'high' | 'twin' | 'low-twin' | 'side' | 'bun' | 'double-bun' | 'braid';
export type SideStyle = 'none' | 'short' | 'long' | 'curl';
export type AhogeStyle = 'none' | 'one' | 'two';

export interface OutfitSpec {
  top: TopStyle;
  topColor: string;
  /** 칼라·리본·포인트 색 */
  accentColor: string;
  bottom: BottomStyle;
  bottomColor: string;
  legwear: LegwearStyle;
  legwearColor: string;
  shoes: ShoeStyle;
  shoesColor: string;
  head: HeadAccStyle;
  headColor: string;
  neck: NeckAccStyle;
}

export type TopStyle = 'tank' | 'tee' | 'long' | 'sailor' | 'hoodie' | 'dress';
export type BottomStyle = 'mini' | 'pleated' | 'long-skirt' | 'shorts' | 'pants';
export type LegwearStyle = 'none' | 'socks' | 'knee' | 'thigh' | 'tights';
export type ShoeStyle = 'sneakers' | 'loafers' | 'boots' | 'long-boots' | 'sandals';
export type HeadAccStyle = 'none' | 'ribbon' | 'headband' | 'cat-ears' | 'hairpin' | 'glasses' | 'beret';
export type NeckAccStyle = 'none' | 'choker' | 'scarf';

/** 폰에서 사용자가 직접 넣은 .glb 소품 */
export interface CustomPartSpec {
  id: string;
  name: string;
  /** 붙일 뼈 */
  bone: 'head' | 'upperChest' | 'hips' | 'leftHand' | 'rightHand';
  /** 뼈에서 떨어진 위치 (m) */
  offset: [number, number, number];
  /** 돌리기 (도) */
  rotation: [number, number, number];
  scale: number;
}

export interface AvatarSpec {
  version: 1;
  name: string;
  body: BodySpec;
  face: FaceSpec;
  hair: HairSpec;
  outfit: OutfitSpec;
  custom: CustomPartSpec[];
}

export function defaultSpec(): AvatarSpec {
  return {
    version: 1,
    name: '나의 주인공',
    body: { height: 1.6, heads: 7, masculine: 0, legs: 1, build: 1, bust: 0.35, skin: '#fde3d3', sculpt: {}, base: 'basic', tape: {} },
    face: {
      eyeStyle: 'round',
      eyeSize: 1,
      eyeGap: 1,
      eyeHeight: 0,
      iris: '#3f7fd6',
      iris2: '',
      brow: 'soft',
      mouth: 'smile',
      blush: true,
      jaw: 0.45,
      chin: 0.6,
      cheek: 0.35,
      faceLength: 0.45,
      eyeTilt: 0,
      eyeRound: 0.5,
      irisSize: 1,
      lashes: 1,
      browHeight: 0,
      browThick: 1,
      mouthSize: 1,
      mouthHeight: 0,
      nose: 1,
      noseStyle: 'shadow',
      sculpt: {},
    },
    hair: {
      bangs: 'straight',
      back: 'straight',
      tail: 'none',
      side: 'long',
      ahoge: 'one',
      length: 0.6,
      tailLength: 0.6,
      volume: 0.5,
      bangsLength: 0.5,
      color: '#3b3046',
      tieColor: '#d94a6a',
    },
    outfit: {
      top: 'sailor',
      topColor: '#f4f5f8',
      accentColor: '#2c3e78',
      bottom: 'pleated',
      bottomColor: '#2c3e78',
      legwear: 'knee',
      legwearColor: '#22232a',
      shoes: 'loafers',
      shoesColor: '#4a2f25',
      head: 'none',
      headColor: '#d94a6a',
      neck: 'none',
    },
    custom: [],
  };
}

/** 저장된 설정을 읽을 때 빠진 값은 기본값으로 채운다 (나중에 항목이 늘어나도 옛 저장이 깨지지 않게). */
export function normalizeSpec(raw: unknown): AvatarSpec {
  const d = defaultSpec();
  const r = (raw ?? {}) as Partial<AvatarSpec>;
  return {
    version: 1,
    name: typeof r.name === 'string' && r.name.trim() ? r.name : d.name,
    body: { ...d.body, ...(r.body ?? {}), sculpt: { ...(r.body?.sculpt ?? {}) }, tape: { ...(r.body?.tape ?? {}) } },
    face: { ...d.face, ...(r.face ?? {}), sculpt: { ...(r.face?.sculpt ?? {}) } },
    hair: { ...d.hair, ...(r.hair ?? {}) },
    outfit: { ...d.outfit, ...(r.outfit ?? {}) },
    custom: Array.isArray(r.custom) ? r.custom : [],
  };
}

export function cloneSpec(s: AvatarSpec): AvatarSpec {
  return JSON.parse(JSON.stringify(s)) as AvatarSpec;
}
