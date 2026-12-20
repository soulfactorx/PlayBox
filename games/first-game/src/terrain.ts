// 지형 높이. 렌더러와 무관한 순수 계산이라 테스트할 수 있다.

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 처음 서 있는 곳 둘레는 평평하고, 멀어질수록 완만한 언덕이 생긴다. */
export const FLAT_RADIUS = 9;

/** (x, z) 지점의 땅 높이 (m) */
export function terrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const hills =
    2.4 * Math.sin(x * 0.07 + 0.6) * Math.cos(z * 0.06 - 0.3) +
    1.1 * Math.sin(x * 0.13 + 1.3) * Math.sin(z * 0.11 + 0.4) +
    0.35 * Math.sin((x + z) * 0.23);
  return smoothstep(FLAT_RADIUS, FLAT_RADIUS + 18, r) * (hills + 0.4);
}
