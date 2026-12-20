import { describe, expect, it } from 'vitest';
import { cameraRelativeMove, gaitPlaybackRate, gaitWeights, jumpVelocity, stickFromDrag, turnTowards, wrapAngle } from './math';

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 5);

describe('stickFromDrag', () => {
  it('데드존 안은 0', () => {
    const s = stickFromDrag({ x: 100, y: 100 }, { x: 103, y: 100 }, 60);
    expect(s.mag).toBe(0);
  });
  it('화면 위로 끝까지 밀면 앞으로 1', () => {
    const s = stickFromDrag({ x: 100, y: 100 }, { x: 100, y: 10 }, 60);
    close(s.y, 1);
    close(s.x, 0);
    close(s.mag, 1);
  });
  it('반경을 넘어도 크기는 1까지', () => {
    const s = stickFromDrag({ x: 0, y: 0 }, { x: 500, y: 0 }, 60);
    close(s.x, 1);
  });
});

describe('cameraRelativeMove', () => {
  it('yaw 0에서 앞은 -Z, 오른쪽은 +X', () => {
    const f = cameraRelativeMove({ x: 0, y: 1 }, 0);
    close(f.x, 0);
    close(f.z, -1);
    const r = cameraRelativeMove({ x: 1, y: 0 }, 0);
    close(r.x, 1);
    close(r.z, 0);
  });
  it('카메라가 오른쪽(+X)을 보면 앞으로 밀 때 +X로 간다', () => {
    const f = cameraRelativeMove({ x: 0, y: 1 }, -Math.PI / 2);
    close(f.x, 1);
    close(f.z, 0);
  });
});

describe('angles', () => {
  it('wrapAngle은 -PI..PI로 정리한다', () => {
    close(wrapAngle(0.5 + Math.PI * 2), 0.5);
    close(wrapAngle(-0.5 - Math.PI * 4), -0.5);
  });
  it('turnTowards는 경계를 넘는 짧은 쪽으로 돈다', () => {
    // 179도에서 -179도로: 2도만 돌면 된다. 아주 빠른 속도면 바로 도착.
    const a = turnTowards(Math.PI - 0.0175, -Math.PI + 0.0175, 1000, 1);
    expect(Math.abs(wrapAngle(a - (-Math.PI + 0.0175)))).toBeLessThan(1e-6);
    // 반쯤 갔을 때 0 근처를 지나가지 않는다.
    const half = turnTowards(Math.PI - 0.0175, -Math.PI + 0.0175, Math.LN2, 1);
    expect(Math.abs(half)).toBeGreaterThan(3);
  });
});

describe('gaitWeights', () => {
  const g = { walk: 1.4, run: 3.6, sprint: 5 };
  it('서 있으면 서기만', () => {
    expect(gaitWeights(0, g)).toEqual({ idle: 1, walk: 0, run: 0, sprint: 0 });
  });
  it('걷기 속도면 걷기만, 그 사이는 섞는다', () => {
    expect(gaitWeights(1.4, g).walk).toBeCloseTo(1);
    const mid = gaitWeights(2.5, g);
    expect(mid.walk).toBeCloseTo(0.5);
    expect(mid.run).toBeCloseTo(0.5);
  });
  it('합은 항상 1', () => {
    for (const s of [0.1, 0.7, 1.4, 2, 3.6, 4.2, 5, 9]) {
      const w = gaitWeights(s, g);
      expect(w.idle + w.walk + w.run + w.sprint).toBeCloseTo(1);
    }
  });
  it('전력질주 동작이 없으면 뛰기에서 멈춘다', () => {
    expect(gaitWeights(9, { walk: 1, run: 3, sprint: 0 }).run).toBe(1);
  });
});

describe('gaitPlaybackRate', () => {
  const g = { walk: 1.4, run: 3.6, sprint: 0 };
  it('동작 원래 속도와 같으면 1배', () => {
    expect(gaitPlaybackRate(3.6, gaitWeights(3.6, g), g)).toBeCloseTo(1);
  });
  it('범위를 넘지 않는다', () => {
    expect(gaitPlaybackRate(20, gaitWeights(20, g), g)).toBe(1.4);
  });
});

describe('jumpVelocity', () => {
  it('v² = 2gh', () => {
    expect(jumpVelocity(1.25, 20)).toBeCloseTo(Math.sqrt(50));
  });
});
