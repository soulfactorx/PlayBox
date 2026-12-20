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

/** 걷기·뛰기 동작이 원래 속도로 재생될 때 나아가는 속도 (m/s) */
export interface GaitSpeeds {
  walk: number;
  run: number;
  /** 없으면 0 */
  sprint: number;
}

export interface GaitWeights {
  idle: number;
  walk: number;
  run: number;
  sprint: number;
}

/**
 * 이동 속도에 따라 서기·걷기·뛰기·전력질주 동작을 얼마씩 섞을지 정한다.
 * 0 → 서기, walk 속도 → 걷기, run 속도 → 뛰기, sprint 속도 이상 → 전력질주. 그 사이는 직선으로 섞는다.
 * 네 값의 합은 항상 1이다.
 */
export function gaitWeights(speed: number, g: GaitSpeeds): GaitWeights {
  const w: GaitWeights = { idle: 0, walk: 0, run: 0, sprint: 0 };
  const points: [keyof GaitWeights, number][] = [['idle', 0], ['walk', g.walk], ['run', g.run]];
  if (g.sprint > g.run) points.push(['sprint', g.sprint]);
  const s = Math.max(0, speed);
  if (s <= 0) {
    w.idle = 1;
    return w;
  }
  for (let i = 1; i < points.length; i++) {
    const [aName, a] = points[i - 1];
    const [bName, b] = points[i];
    if (s <= b) {
      const t = b > a ? (s - a) / (b - a) : 1;
      w[aName] = 1 - t;
      w[bName] = t;
      return w;
    }
  }
  w[points[points.length - 1][0]] = 1;
  return w;
}

/**
 * 섞인 걷기·뛰기 동작을 얼마나 빠르게 재생할지. 실제 이동 속도 ÷ 섞인 동작의 원래 속도.
 * 너무 느리거나 빠르면 어색하므로 min..max로 묶는다. 움직이는 동작이 없으면 1.
 */
export function gaitPlaybackRate(speed: number, w: GaitWeights, g: GaitSpeeds, min = 0.6, max = 1.4): number {
  const moving = w.walk + w.run + w.sprint;
  if (moving <= 1e-4) return 1;
  const natural = (w.walk * g.walk + w.run * g.run + w.sprint * g.sprint) / moving;
  if (natural <= 1e-4) return 1;
  return clamp(speed / natural, min, max);
}

/** 원하는 점프 높이(m)에 필요한 처음 위 속도 (m/s). g는 중력 가속도. */
export function jumpVelocity(height: number, gravity: number): number {
  return Math.sqrt(2 * Math.max(0, height) * Math.max(0, gravity));
}
