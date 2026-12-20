import { describe, expect, it } from 'vitest';
import { FLAT_RADIUS, terrainHeight } from './terrain';

describe('terrainHeight', () => {
  it('처음 서 있는 곳은 평평하다', () => {
    for (const [x, z] of [[0, 0], [3, -4], [-FLAT_RADIUS + 0.5, 0]]) expect(terrainHeight(x, z)).toBe(0);
  });
  it('언덕은 걸어 올라갈 만큼 완만하다 (경사 35도 미만)', () => {
    let maxSlope = 0;
    const d = 0.25;
    for (let x = -120; x <= 120; x += 1.7) {
      for (let z = -120; z <= 120; z += 1.9) {
        const gx = (terrainHeight(x + d, z) - terrainHeight(x - d, z)) / (2 * d);
        const gz = (terrainHeight(x, z + d) - terrainHeight(x, z - d)) / (2 * d);
        maxSlope = Math.max(maxSlope, Math.hypot(gx, gz));
      }
    }
    expect(Math.atan(maxSlope) * (180 / Math.PI)).toBeLessThan(35);
  });
});
