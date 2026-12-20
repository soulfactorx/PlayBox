// 무작위 캐릭터: 몸 비율(등신·키·체형)은 그대로 두고 머리·얼굴·옷·색을 섞는다.
import type { AvatarSpec } from './avatar/spec';
import * as O from './options';

const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
const val = <T extends string>(a: O.Opt<T>[]): T => pick(a)[0];

export function randomize(s: AvatarSpec): AvatarSpec {
  const look = pick(O.HAIR_LOOKS.filter((l) => l.label !== '소년 머리' || s.body.masculine > 0.5));
  const hairColor = pick(O.HAIR_COLORS);
  return {
    ...s,
    face: {
      ...s.face,
      eyeStyle: val(O.EYES),
      iris: pick(O.EYE_COLORS),
      iris2: Math.random() < 0.08 ? pick(O.EYE_COLORS) : '',
      brow: val(O.BROWS.filter(([k]) => k !== 'angry')),
      mouth: val(O.MOUTHS),
      eyeSize: 0.9 + Math.random() * 0.25,
      blush: Math.random() < 0.6,
    },
    hair: {
      ...s.hair,
      ...look.set,
      ahoge: val(O.AHOGE),
      color: hairColor,
      tieColor: pick(O.CLOTH_COLORS),
      volume: 0.3 + Math.random() * 0.5,
      bangsLength: 0.3 + Math.random() * 0.5,
    },
    outfit: {
      ...s.outfit,
      top: val(O.TOPS),
      topColor: pick(O.CLOTH_COLORS),
      accentColor: pick(O.CLOTH_COLORS),
      bottom: val(O.BOTTOMS),
      bottomColor: pick(O.CLOTH_COLORS),
      legwear: val(O.LEGWEAR),
      legwearColor: pick(['#22232a', '#f4f5f8', '#2c3e78', '#7a2338']),
      shoes: val(O.SHOES),
      shoesColor: pick(['#4a2f25', '#22232a', '#f4f5f8', '#7a2338', '#c98a4a']),
      head: Math.random() < 0.5 ? 'none' : val(O.HEAD_ACC),
      headColor: pick(O.CLOTH_COLORS),
      neck: Math.random() < 0.7 ? 'none' : val(O.NECK_ACC),
    },
  };
}
