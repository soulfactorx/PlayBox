// 그림 확인용 캐릭터 설정 몇 가지
import { defaultSpec, type AvatarSpec } from '../../games/workshop/src/avatar/spec';

const v = (f: (s: AvatarSpec) => void) => () => {
  const s = defaultSpec();
  f(s);
  return s;
};

export const VARIANTS: Record<string, () => AvatarSpec> = {
  default: v(() => {}),
  ponytail: v((s) => {
    s.hair = { ...s.hair, bangs: 'parted', back: 'short', tail: 'ponytail', side: 'short', color: '#e8b04a', ahoge: 'none' };
    s.face.eyeStyle = 'sharp';
    s.face.iris = '#2e9e6a';
    s.outfit = { ...s.outfit, top: 'tee', topColor: '#ffffff', bottom: 'shorts', bottomColor: '#3a5fa0', legwear: 'none', shoes: 'sneakers', shoesColor: '#e04848', head: 'none' };
  }),
  twin: v((s) => {
    s.hair = { ...s.hair, bangs: 'straight', back: 'bob', tail: 'twin', side: 'none', color: '#f08bb8', tailLength: 0.8 };
    s.face.eyeStyle = 'cat';
    s.face.iris = '#d6457e';
    s.outfit = { ...s.outfit, top: 'dress', topColor: '#2b2b38', bottom: 'pleated', legwear: 'thigh', legwearColor: '#ffffff', shoes: 'boots', shoesColor: '#2b2b38', head: 'cat-ears', headColor: '#2b2b38', neck: 'choker' };
  }),
  chibi: v((s) => {
    s.body.heads = 3;
    s.body.height = 1.1;
    s.hair = { ...s.hair, back: 'wavy', bangs: 'side', tail: 'none', color: '#8a5a3c', length: 0.4 };
    s.outfit = { ...s.outfit, top: 'hoodie', topColor: '#f3c34a', bottom: 'long-skirt', bottomColor: '#6c8a5a', head: 'ribbon' };
  }),
  boy: v((s) => {
    s.body.masculine = 1;
    s.body.height = 1.74;
    s.body.heads = 7.3;
    s.face.eyeStyle = 'sharp';
    s.face.brow = 'straight';
    s.face.mouth = 'flat';
    s.face.blush = false;
    s.hair = { ...s.hair, bangs: 'spiky', back: 'spiky', tail: 'none', side: 'none', ahoge: 'none', color: '#2a2f45', length: 0.3 };
    s.outfit = { ...s.outfit, top: 'long', topColor: '#30364a', accentColor: '#c9a24a', bottom: 'pants', bottomColor: '#22242c', legwear: 'none', shoes: 'boots', shoesColor: '#3b2a22', head: 'glasses', headColor: '#333333' };
  }),
  hime: v((s) => {
    s.hair = { ...s.hair, bangs: 'straight', back: 'hime', tail: 'none', side: 'none', color: '#15121c', length: 1 };
    s.face.eyeStyle = 'droopy';
    s.face.iris = '#7a3fb8';
    s.outfit = { ...s.outfit, top: 'long', topColor: '#7a2338', accentColor: '#e8d9b0', bottom: 'long-skirt', bottomColor: '#3a1420', head: 'headband', headColor: '#e8d9b0' };
  }),
};
