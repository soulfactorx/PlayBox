// 렌더러와 무관한 순수 계산. 테스트하기 쉽게 three를 쓰지 않는다.

export interface Vec2 {
  x: number;
  y: number;
}

export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** 각도 차이를 -PI..PI로 정리한다. */
export function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  a = ((a + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  return a;
}

/** 현재 각도에서 목표 각도로 가장 짧은 방향으로 회전한다. rate는 초당 반응 속도. */
export function turnTowards(current: number, target: number, rate: number, dt: number): number {
  const diff = wrapAngle(target - current);
  const t = 1 - Math.exp(-rate * dt);
  return wrapAngle(current + diff * t);
}

/** 프레임 수와 상관없이 같은 느낌으로 따라가게 하는 지수 감쇠 보간. */
export function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/**
 * 조이스틱 값 계산.
 * origin: 손가락을 처음 댄 곳, current: 지금 손가락 위치 (화면 픽셀, y는 아래로 증가).
 * 결과 x는 오른쪽(+), y는 앞쪽(+, 화면 위), 크기는 0..1. 데드존 안이면 0.
 */
export function stickFromDrag(origin: Vec2, current: Vec2, radius: number, deadzone = 0.12): Vec2 & { mag: number } {
  const dx = current.x - origin.x;
  const dy = current.y - origin.y;
  const len = Math.hypot(dx, dy);
  if (len === 0 || radius <= 0) return { x: 0, y: 0, mag: 0 };
  const raw = Math.min(len / radius, 1);
  if (raw < deadzone) return { x: 0, y: 0, mag: 0 };
  // 데드존 밖은 0..1로 다시 펼쳐서 살짝 밀어도 천천히 걷게 한다.
  const mag = (raw - deadzone) / (1 - deadzone);
  return { x: (dx / len) * mag, y: (-dy / len) * mag, mag };
}

/**
 * 카메라 기준 이동 방향을 월드 XZ 평면 벡터로 바꾼다.
 * yaw는 카메라가 바라보는 방향 (0이면 -Z를 바라본다, three.js 기본과 같음).
 * input.y가 +면 카메라가 보는 쪽으로 간다.
 */
export function cameraRelativeMove(input: Vec2, yaw: number): { x: number; z: number } {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  return { x: rx * input.x + fx * input.y, z: rz * input.x + fz * input.y };
}

/** 이동 벡터가 바라보는 방향을 캐릭터 회전값(y축)으로. three.js에서 모델 앞쪽이 +Z일 때. */
export function headingFromMove(x: number, z: number): number {
  return Math.atan2(x, z);
}
