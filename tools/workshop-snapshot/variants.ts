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
  sculptA: v((s) => {
    s.hair = { ...s.hair, bangs: 'side', back: 'short', tail: 'none', side: 'short', bangsLength: 0.2 };
    s.face.sculpt = { jawAngle: 1, chinWidth: 0.8, cheekboneWidth: 1, foreheadHeight: 1, eyeWidth: 1, upperArch: -1, innerCorner: -0.6, outerCorner: 0.8, irisY: 0.5, browAngle: -1, browArch: 1, noseTip: 1, mouthCorner: 1, mouthThick: 1, earPointy: 1, earSize: 0.6 };
    s.face.noseStyle = 'line';
    s.face.chin = 0.2;
  }),
  sculptB: v((s) => {
    s.hair = { ...s.hair, bangs: 'none', back: 'bob', tail: 'none', side: 'none' };
    s.face.sculpt = { headWidth: -1, templeWidth: -1, jawHeight: 1, chinForward: 1, eyeWidth: -1, upperArch: 1, lowerArch: 1, pupilSize: 1, highlight: 1, lashFlick: 1, lowerLash: 1, browLength: -1, browGap: 1, mouthCorner: -1, mouthX: 0.6, earAngle: 1 };
    s.face.noseStyle = 'dot';
    s.face.mouth = 'open';
    s.body.sculpt = { shoulderWidth: 1, waist: -1, hips: 1, neckLength: 1, thigh: 1, calf: -1, armLength: 1, handSize: 1, footSize: -1 };
  }),
  hime: v((s) => {
    s.hair = { ...s.hair, bangs: 'straight', back: 'hime', tail: 'none', side: 'none', color: '#15121c', length: 1 };
    s.face.eyeStyle = 'droopy';
    s.face.iris = '#7a3fb8';
    s.outfit = { ...s.outfit, top: 'long', topColor: '#7a2338', accentColor: '#e8d9b0', bottom: 'long-skirt', bottomColor: '#3a1420', head: 'headband', headColor: '#e8d9b0' };
  }),
};
