// 평소 동작 두 가지를 키 포즈로 직접 적은 것 (keyed-motion.ts로 푼다).
// - standMove: 두 다리를 모으고 편하게 선 자세. 게임용 서기(다리를 벌린 전투 자세)를 대신한다.
// - lightRunMove / lightSprintMove: 무릎을 덜 들어 올리는 가벼운 달리기. 치마가 허벅지에 끌려 접히지 않는다.
import { qmul, type KeyRow, type MoveClip, type Q4 } from './keyed-motion';

const D = Math.PI / 180;
/** 각도(도) → 회전. roll(제 축으로 비틀기) → y → z → x 순서로 얹는다. */
function turn(x: number, y = 0, z = 0, roll = 0): Q4 {
  const h = (a: number) => [Math.sin((a * D) / 2), Math.cos((a * D) / 2)];
  const [rs, rc] = h(roll), [ys, yc] = h(y), [zs, zc] = h(z), [xs, xc] = h(x);
  return qmul([xs, 0, 0, xc], qmul([0, 0, zs, zc], qmul([0, ys, 0, yc], [rs, 0, 0, rc])));
}
const r4 = (v: number[]) => v.map((x) => Number(x.toFixed(4)));
type Pose = [number, number?, number?, number?];
const keys = (rows: [number, ...Pose][]): KeyRow[] => rows.map(([f, ...p]) => [f, ...r4(turn(...p))]);
/** 왼쪽 뼈의 각도를 오른쪽 뼈로 뒤집는다 */
const flip = ([x, y = 0, z = 0, roll = 0]: Pose): Pose => [x, -y, -z, roll];
const still = (p: Pose): KeyRow[] => keys([[0, ...p]]);

/** 힘을 뺀 손: 새끼손가락 쪽으로 갈수록 조금 더 굽는다 */
function restingHand(curl: number): Record<string, KeyRow[]> {
  const out: Record<string, KeyRow[]> = {};
  const c = { Index: 0.7, Middle: 0.95, Ring: 1.1, Little: 1.2 };
  for (const [f, k] of Object.entries(c)) {
    for (const [part, a] of [['Proximal', 1], ['Intermediate', 1.25], ['Distal', 0.7]] as const) {
      const p: Pose = [0, 0, -curl * k * a];
      out[`left${f}${part}`] = still(p);
      out[`right${f}${part}`] = still(flip(p));
    }
  }
  const t: Pose = [0, curl * 0.4, -curl * 0.35];
  out.leftThumbProximal = still(t);
  out.rightThumbProximal = still(flip(t));
  return out;
}

/** 두 다리를 모으고 편하게 서서 숨 쉬는 동작 (4초 반복) */
export function standMove(): MoveClip {
  const L = 120;
  const arm = (a: number): Pose => [-3 + a * 0.4, 0, -74 + a, 8];
  const breath = (rest: number, k: number): KeyRow[] => keys([[0, rest], [28, rest - k], [60, rest], [90, rest - k * 0.85], [L, rest]]);
  return {
    name: '서기', fps: 30, length: L, loop: true,
    hips: [[0, 0.012, -0.011, 0], [60, 0.016, -0.0125, 0.001], [L, 0.012, -0.011, 0]],
    turns: {
      hips: keys([[0, 1, -3, -1.6], [60, 1, -2, -2], [L, 1, -3, -1.6]]),
      spine: keys([[0, -1, 1, 1.2], [60, -1, 0.5, 1.5], [L, -1, 1, 1.2]]),
      chest: breath(-1, 0.8),
      upperChest: breath(1, 1.3),
      neck: keys([[0, 3, 0.5, 0], [60, 3.6, 0, 0], [L, 3, 0.5, 0]]),
      head: keys([[0, -2, 1.5, 1.2], [44, -3, 0, 0.4], [84, -2.2, 2.6, 1.6], [L, -2, 1.5, 1.2]]),
      leftShoulder: keys([[0, 0, 0, -2], [28, 0, 0, -0.8], [60, 0, 0, -2], [90, 0, 0, -1], [L, 0, 0, -2]]),
      rightShoulder: keys([[0, 0, 0, 2], [28, 0, 0, 0.8], [60, 0, 0, 2], [90, 0, 0, 1], [L, 0, 0, 2]]),
      leftUpperArm: keys([[0, ...arm(0)], [30, ...arm(1.4)], [60, ...arm(0.2)], [92, ...arm(1.2)], [L, ...arm(0)]]),
      rightUpperArm: keys([[0, ...flip(arm(0.2))], [34, ...flip(arm(1.5))], [64, ...flip(arm(0))], [94, ...flip(arm(1.2))], [L, ...flip(arm(0.2))]]),
      leftLowerArm: keys([[0, 0, -16, 0], [60, 0, -18, 0], [L, 0, -16, 0]]),
      rightLowerArm: keys([[0, 0, 18, 0], [60, 0, 16, 0], [L, 0, 18, 0]]),
      leftHand: still([0, 4, -4]),
      rightHand: still([0, -4, 4]),
      ...restingHand(14),
    },
    pins: [
      { limb: 'leftFoot', start: 0, end: null, ease: 0, at: [-0.03, 0, -0.012], turn: turn(0, 7) },
      { limb: 'rightFoot', start: 0, end: null, ease: 0, at: [0.03, 0, 0.03], turn: turn(0, -9) },
    ],
  };
}

/** 무릎을 낮게 두고 가볍게 달리는 동작 (제자리) */
export const lightRunMove = (): MoveClip => run('가벼운 달리기', 0);
/** 같은 달리기를 보폭을 넓혀 더 빠르게 */
export const lightSprintMove = (): MoveClip => run('빠른 달리기', 1);

/** big: 0 = 가볍게, 1 = 빠르게 */
function run(name: string, big: number): MoveClip {
  const L = 18, half = L / 2;
  /** 디딘 시간의 비율, 디디는 곳과 떼는 곳 (다리 길이 = 1) */
  const STANCE = 0.27 - 0.03 * big, Z0 = 0.31 + 0.05 * big, Z1 = -0.45 - 0.11 * big;
  // [한 걸음 안에서의 때, 높이, 앞뒤, 발끝 숙임]. 디딘 동안은 일정한 빠르기로 뒤로 간다.
  const swing: [number, number, number, number][] = [
    [STANCE + 0.09, 0.13, -0.6 - 0.1 * big, 78], [STANCE + 0.2, 0.31 + 0.03 * big, -0.6 - 0.1 * big, 90], [STANCE + 0.33, 0.27 + 0.03 * big, -0.27, 66],
    [STANCE + 0.47, 0.135 + 0.03 * big, 0.13 + 0.05 * big, 24], [STANCE + 0.6, 0.06, 0.36 + 0.06 * big, -6],
  ];
  const side = (shift: number, x: number): KeyRow[] => {
    const at = (u: number): number[] => {
      if (u <= STANCE) {
        const k = u / STANCE;
        return [0, Z0 + (Z1 - Z0) * k, k < 0.18 ? -6 + (6 * k) / 0.18 : k < 0.5 ? 0 : 52 * ((k - 0.5) / 0.5) ** 1.5];
      }
      const p = [[STANCE, 0, Z1, 52], ...swing, [1, 0, Z0, -6]];
      let i = 0;
      while (i < p.length - 2 && u > p[i + 1][0]) i++;
      // 이웃 점까지 보아 부드럽게 잇는다 (Catmull-Rom)
      const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], e = p[Math.min(p.length - 1, i + 2)];
      const dt = c[0] - b[0], t = (u - b[0]) / dt, t2 = t * t, t3 = t2 * t;
      return [1, 2, 3].map((k) => {
        const ma = i ? ((c[k] - a[k]) / (c[0] - a[0])) * dt : k === 2 ? ((Z1 - Z0) / STANCE) * dt * 0.8 : (c[k] - b[k]) * 0.6;
        const mb = i < p.length - 2 ? ((e[k] - b[k]) / (e[0] - b[0])) * dt : k === 2 ? ((Z1 - Z0) / STANCE) * dt * 0.8 : (c[k] - b[k]) * 0.6;
        return (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * ma + (-2 * t3 + 3 * t2) * c[k] + (t3 - t2) * mb;
      });
    };
    return Array.from({ length: L * 2 + 1 }, (_, i) => {
      const u = (((i / 2 + shift) / L) % 1 + 1) % 1;
      const [y, z, deg] = at(u);
      return [i / 2, x, ...r4([Math.max(0, y), z, deg]), 'linear'] as KeyRow;
    });
  };
  /** 왼발이 디딜 때의 값과 오른발이 디딜 때의 값을 번갈아 놓는다. at은 디딘 순간부터 센 프레임. */
  const both = (rows: [number, ...Pose][]): KeyRow[] => {
    const all = rows.flatMap(([f, ...p]): [number, ...Pose][] => [[f, ...p], [f + half, ...flip(p)]]).sort((a, b) => a[0] - b[0]);
    const first = all[0];
    if (first[0] === 0) all.push([L, first[1], first[2], first[3], first[4]]);
    return keys(all);
  };
  const swingArm = (rows: [number, ...Pose][]): { left: KeyRow[]; right: KeyRow[] } => ({
    left: keys(rows),
    right: keys([...rows.slice(0, -1).map(([f, ...p]): [number, ...Pose] => [(f + half) % L, ...flip(p)])].sort((a, b) => a[0] - b[0]).flatMap((r, i, a) => (i === a.length - 1 ? [r, [L, a[0][1], a[0][2], a[0][3], a[0][4]] as [number, ...Pose]] : [r]))),
  });
  // 왼발이 디디는 순간(0) 왼팔은 뒤, 오른팔은 앞
  const upper = swingArm([[0, 38, 0, -62, 0], [half, -32, 0, -66, 0], [L, 38, 0, -62, 0]]);
  const lower = swingArm([[0, 0, -72, 0], [half, 0, -92, 0], [L, 0, -72, 0]]);
  return {
    name, fps: 30, length: L, loop: true,
    // 디디면 내려앉고(2) 발을 떼며 떠오른다(6.5)
    hips: [[0, 0, -0.028, 0], [2.2, 0, -0.062, 0], [6.4, 0, 0.022, 0], [half, 0, -0.028, 0], [half + 2.2, 0, -0.062, 0], [half + 6.4, 0, 0.022, 0], [L, 0, -0.028, 0]],
    turns: {
      hips: both([[0, 8 + 4 * big, -7, 1.5], [3, 8 + 4 * big, -1, 3]]),
      spine: both([[0, 3 + 2 * big, 6, -1], [3, 3 + 2 * big, 1, -2]]),
      chest: both([[0, 2, 5, 0], [3, 2, 1, -1]]),
      upperChest: still([1]),
      neck: still([-5 - 4 * big]),
      head: both([[0, -6, -3, 0], [3, -5, -1, 0]]),
      leftUpperArm: upper.left,
      rightUpperArm: upper.right,
      leftLowerArm: lower.left,
      rightLowerArm: lower.right,
      leftHand: still([0, 0, -6]),
      rightHand: still([0, 0, 6]),
      ...restingHand(34),
    },
    pins: [],
    // 두 발을 가운데로 조금 모아 한 줄에 가깝게 딛는다
    paths: { leftFoot: side(0, -0.045), rightFoot: side(half, 0.045) },
  };
}
