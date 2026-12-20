// 화면에 보이는 선택지 이름과 색 견본
import type { AvatarSpec } from './avatar/spec';

export type Opt<T extends string> = [T, string];

export const BANGS: Opt<AvatarSpec['hair']['bangs']>[] = [
  ['straight', '일자'], ['parted', '가르마'], ['side', '옆으로'], ['spiky', '삐죽'], ['long', '긴 앞머리'], ['none', '없음'],
];
export const BACK: Opt<AvatarSpec['hair']['back']>[] = [
  ['straight', '생머리'], ['wavy', '웨이브'], ['hime', '히메컷'], ['bob', '단발'], ['short', '숏컷'], ['spiky', '삐죽 숏'],
];
export const TAIL: Opt<AvatarSpec['hair']['tail']>[] = [
  ['none', '안 묶음'], ['ponytail', '포니테일'], ['high', '높은 포니'], ['twin', '트윈테일'], ['low-twin', '낮은 트윈'],
  ['side', '사이드테일'], ['bun', '똥머리'], ['double-bun', '양쪽 똥머리'], ['braid', '땋은 머리'],
];
export const SIDE: Opt<AvatarSpec['hair']['side']>[] = [['long', '길게'], ['short', '짧게'], ['curl', '컬'], ['none', '없음']];
export const AHOGE: Opt<AvatarSpec['hair']['ahoge']>[] = [['none', '없음'], ['one', '하나'], ['two', '둘']];

export const EYES: Opt<AvatarSpec['face']['eyeStyle']>[] = [
  ['round', '동글'], ['sharp', '또렷'], ['droopy', '처진 눈'], ['cat', '고양이 눈'], ['sleepy', '나른'],
];
export const BROWS: Opt<AvatarSpec['face']['brow']>[] = [
  ['soft', '부드럽게'], ['straight', '일자'], ['angry', '화난'], ['worried', '걱정'], ['thick', '진하게'],
];
export const MOUTHS: Opt<AvatarSpec['face']['mouth']>[] = [
  ['smile', '미소'], ['small', '작게'], ['open', '활짝'], ['cat', '고양이 입'], ['flat', '무표정'],
];

export const NOSES: Opt<AvatarSpec['face']['noseStyle']>[] = [['shadow', '그림자'], ['dot', '점'], ['line', '선'], ['none', '없음']];

export const TOPS: Opt<AvatarSpec['outfit']['top']>[] = [
  ['sailor', '세일러'], ['tee', '반팔'], ['long', '긴팔'], ['tank', '민소매'], ['hoodie', '후드'], ['dress', '원피스'],
];
export const BOTTOMS: Opt<AvatarSpec['outfit']['bottom']>[] = [
  ['pleated', '주름 치마'], ['mini', '미니스커트'], ['long-skirt', '롱스커트'], ['shorts', '반바지'], ['pants', '긴바지'],
];
export const LEGWEAR: Opt<AvatarSpec['outfit']['legwear']>[] = [
  ['none', '없음'], ['socks', '양말'], ['knee', '무릎 양말'], ['thigh', '니하이'], ['tights', '스타킹'],
];
export const SHOES: Opt<AvatarSpec['outfit']['shoes']>[] = [
  ['loafers', '로퍼'], ['sneakers', '운동화'], ['boots', '부츠'], ['long-boots', '롱부츠'], ['sandals', '샌들'],
];
export const HEAD_ACC: Opt<AvatarSpec['outfit']['head']>[] = [
  ['none', '없음'], ['ribbon', '리본'], ['headband', '머리띠'], ['cat-ears', '고양이 귀'], ['hairpin', '실핀'], ['glasses', '안경'], ['beret', '베레모'],
];
export const NECK_ACC: Opt<AvatarSpec['outfit']['neck']>[] = [['none', '없음'], ['choker', '초커'], ['scarf', '목도리']];

export const HAIR_COLORS = ['#15121c', '#3b3046', '#2a2f45', '#5a3a2a', '#8a5a3c', '#c98a4a', '#e8b04a', '#f2e2a8', '#f4f1ec', '#b9b9c8', '#e8708a', '#f08bb8', '#b06ad8', '#5a7ad8', '#58b8e0', '#4ab08a', '#c83a3a'];
export const EYE_COLORS = ['#3f7fd6', '#2e9e6a', '#7a3fb8', '#d6457e', '#c83a3a', '#d89a2a', '#8a5a3c', '#3a3a48', '#58c8e0', '#e8c84a'];
export const SKIN_COLORS = ['#fff0e6', '#fde3d3', '#f6d0b5', '#e8b996', '#d29a72', '#a8704c', '#7a4f36'];
export const CLOTH_COLORS = ['#f4f5f8', '#22232a', '#2c3e78', '#3a5fa0', '#7a2338', '#d94a6a', '#f08bb8', '#f3c34a', '#6c8a5a', '#4ab08a', '#8a5ad8', '#c98a4a', '#4a2f25', '#9aa0ad'];

/** 머리 모양 한 번에 고르기 */
export const HAIR_LOOKS: { label: string; set: Partial<AvatarSpec['hair']> }[] = [
  { label: '긴 생머리', set: { bangs: 'straight', back: 'straight', tail: 'none', side: 'long', length: 0.65 } },
  { label: '포니테일', set: { bangs: 'parted', back: 'short', tail: 'ponytail', side: 'short', tailLength: 0.6 } },
  { label: '트윈테일', set: { bangs: 'straight', back: 'bob', tail: 'twin', side: 'none', tailLength: 0.75, length: 0.2 } },
  { label: '단발', set: { bangs: 'straight', back: 'bob', tail: 'none', side: 'short', length: 0.3 } },
  { label: '숏컷', set: { bangs: 'side', back: 'short', tail: 'none', side: 'short', length: 0.4 } },
  { label: '히메컷', set: { bangs: 'straight', back: 'hime', tail: 'none', side: 'none', length: 0.9 } },
  { label: '웨이브', set: { bangs: 'parted', back: 'wavy', tail: 'none', side: 'curl', length: 0.75 } },
  { label: '똥머리', set: { bangs: 'straight', back: 'short', tail: 'bun', side: 'short' } },
  { label: '양쪽 똥머리', set: { bangs: 'straight', back: 'bob', tail: 'double-bun', side: 'long', length: 0.25 } },
  { label: '땋은 머리', set: { bangs: 'side', back: 'short', tail: 'braid', side: 'short', tailLength: 0.6 } },
  { label: '사이드테일', set: { bangs: 'side', back: 'short', tail: 'side', side: 'short', tailLength: 0.55 } },
  { label: '소년 머리', set: { bangs: 'spiky', back: 'spiky', tail: 'none', side: 'none', ahoge: 'none', length: 0.3 } },
];
