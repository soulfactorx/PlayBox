// 재질(색) 정의와 색 계산 도구. 색은 '#rrggbb' (sRGB) 문자열로 다룬다.

import type { TexImage } from './texture';

export interface MaterialDef {
  /** 밝은 쪽 색 */
  color: string;
  /** 그늘 색 (없으면 color에서 자동으로) */
  shade?: string;
  /** 그늘 없이 평평하게 (얼굴 장식) */
  flat?: boolean;
  /** 외곽선 두께 (m). 0이면 없음. 없으면 기본값 */
  outline?: number;
  /** 외곽선 색 (없으면 color를 어둡게) */
  outlineColor?: string;
  /** 색에 곱할 그림 (밝은 쪽과 그늘 쪽 모두) */
  tex?: TexImage;
  /** 테두리 빛 세기 (기본 1, 0이면 없음) */
  rim?: number;
  /** 그늘 경계: -1(거의 다 밝음) ~ 1(거의 다 그늘) 쪽으로 옮기기, 기본 0 */
  shadeShift?: number;
  /** 얇은 판처럼 양쪽 면을 다 보이게 */
  doubleSided?: boolean;
}

export const DEFAULT_OUTLINE = 0.0022;

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const v = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

export function rgbToHex([r, g, b]: [number, number, number]): string {
  const c = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export const mix = (a: string, b: string, t: number): string => {
  const x = hexToRgb(a), y = hexToRgb(b);
  return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
};
export const darken = (c: string, t: number): string => mix(c, '#000000', t);
export const lighten = (c: string, t: number): string => mix(c, '#ffffff', t);

/** 애니풍 그늘색: 조금 어둡고 붉은/보라 쪽으로 */
export function autoShade(c: string): string {
  const [r, g, b] = hexToRgb(c);
  const l = 0.3 * r + 0.59 * g + 0.11 * b;
  const k = l > 0.75 ? 0.82 : 0.68;
  return rgbToHex([r * k * 1.02 + 0.01, g * k * 0.95, b * k * 1.0 + 0.02]);
}

/** sRGB(0..1) → 선형 (glTF 색 값은 선형) */
export function toLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
