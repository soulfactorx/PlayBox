import { describe, expect, it } from 'vitest';
import { cameraRelativeMove, stickFromDrag, turnTowards, wrapAngle } from './math';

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
