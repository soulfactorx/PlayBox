// 간단한 캐릭터 물리 계산. three를 쓰지 않는 순수 계산이라 테스트하기 쉽다.

/** 바닥에 놓인 상자 (y축으로만 돌아감). 캐릭터가 부딪히거나 위에 올라설 수 있다. */
export interface BoxCollider {
  x: number;
  z: number;
  /** 가로(x)·세로(z) 절반 크기 */
  hx: number;
  hz: number;
  /** y축 회전 (라디안) */
  rot: number;
  /** 바닥면과 윗면 높이 */
  bottom: number;
  top: number;
}

/**
 * 원(캐릭터, 반지름 r)이 상자 옆면에 파고들었으면 밀어낼 양을 돌려준다. 안 닿았으면 null.
 * 높이는 보지 않는다 (부르는 쪽에서 발 높이로 걸러 낸다).
 */
export function pushOutCircleBox(px: number, pz: number, r: number, b: BoxCollider): { x: number; z: number } | null {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  // 상자 기준 좌표로 (three.js의 y축 회전과 같은 방향)
  const dx = px - b.x;
  const dz = pz - b.z;
  const lx = c * dx - s * dz;
  const lz = s * dx + c * dz;
  const cx = Math.max(-b.hx, Math.min(b.hx, lx));
  const cz = Math.max(-b.hz, Math.min(b.hz, lz));
  let ox = lx - cx;
  let oz = lz - cz;
  const d2 = ox * ox + oz * oz;
  let push: number;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    if (d >= r) return null;
    push = r - d;
    ox /= d;
    oz /= d;
  } else {
    // 중심이 상자 안: 가장 가까운 면 쪽으로 꺼낸다.
    const ex = b.hx - Math.abs(lx);
    const ez = b.hz - Math.abs(lz);
    if (ex < ez) {
      ox = Math.sign(lx) || 1;
      oz = 0;
      push = ex + r;
    } else {
      ox = 0;
      oz = Math.sign(lz) || 1;
      push = ez + r;
    }
  }
  // 다시 월드 좌표로
  const wx = c * ox + s * oz;
  const wz = -s * ox + c * oz;
  return { x: wx * push, z: wz * push };
}

/** 점(px,pz)이 상자 윗면 안에 있는지 (margin만큼 넓혀서 본다) */
export function insideBoxTop(px: number, pz: number, b: BoxCollider, margin = 0): boolean {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const dx = px - b.x;
  const dz = pz - b.z;
  const lx = c * dx - s * dz;
  const lz = s * dx + c * dz;
  return Math.abs(lx) <= b.hx + margin && Math.abs(lz) <= b.hz + margin;
}

/**
 * 캐릭터 발밑 땅 높이: 지형 높이와, 발이 윗면보다 (조금 아래까지 포함해) 위에 있는 상자 윗면 중 가장 높은 것.
 * stepUp: 이만큼 낮은 턱은 걸어서 올라간다.
 */
export function groundHeightAt(
  px: number,
  pz: number,
  feetY: number,
  terrain: (x: number, z: number) => number,
  boxes: readonly BoxCollider[],
  stepUp = 0.3,
  margin = 0.15,
): number {
  let h = terrain(px, pz);
  for (const b of boxes) {
    if (b.top > h && feetY >= b.top - stepUp && insideBoxTop(px, pz, b, margin)) h = b.top;
  }
  return h;
}
