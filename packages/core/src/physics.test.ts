import { describe, expect, it } from 'vitest';
import { groundHeightAt, insideBoxTop, pushOutCircleBox, type BoxCollider } from './physics';

const box: BoxCollider = { x: 0, z: 0, hx: 1, hz: 1, rot: 0, bottom: 0, top: 1 };

describe('pushOutCircleBox', () => {
  it('멀리 있으면 밀지 않는다', () => {
    expect(pushOutCircleBox(3, 0, 0.4, box)).toBeNull();
  });
  it('옆면에 파고들면 바깥으로 민다', () => {
    const p = pushOutCircleBox(1.2, 0, 0.4, box)!;
    expect(p.x).toBeCloseTo(0.2);
    expect(p.z).toBeCloseTo(0);
  });
  it('중심이 안에 들어가도 가까운 면으로 꺼낸다', () => {
    const p = pushOutCircleBox(0, 0.9, 0.4, box)!;
    expect(p.z).toBeCloseTo(0.5);
  });
  it('돌아간 상자도 맞게 민다', () => {
    const rot = { ...box, rot: Math.PI / 4 };
    // 45도 돌린 상자의 모서리는 x축 위 √2 지점에 있다
    expect(pushOutCircleBox(1.5, 0, 0.2, rot)).not.toBeNull();
    expect(pushOutCircleBox(1.7, 0, 0.2, rot)).toBeNull();
  });
});

describe('groundHeightAt', () => {
  const flat = () => 0;
  it('상자 위에 있으면 윗면 높이', () => {
    expect(groundHeightAt(0.5, 0.5, 1.05, flat, [box])).toBe(1);
  });
  it('발이 윗면보다 많이 아래면 지형 높이 (벽으로 막힘)', () => {
    expect(groundHeightAt(0.5, 0.5, 0.2, flat, [box])).toBe(0);
  });
  it('밖이면 지형 높이', () => {
    expect(insideBoxTop(2, 0, box)).toBe(false);
    expect(groundHeightAt(2, 0, 2, flat, [box])).toBe(0);
  });
});
