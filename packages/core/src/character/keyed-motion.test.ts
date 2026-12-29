import { describe, expect, it } from 'vitest';
import { lightRunMove, lightSprintMove, standMove } from './everyday-moves';
import { bakeMove, qrot, sampleKeys, solveTwoBone, type MoveClip, type RestSkeleton, type V3 } from './keyed-motion';
import { measureFootMotion } from './retarget';

/** 키 1m대 사람 뼈대. k로 다리 길이를 바꾼다. */
function body(k = 1): RestSkeleton {
  const r: RestSkeleton = {
    hips: { parent: null, pos: [0, 0.86 * k, 0] },
    spine: { parent: 'hips', pos: [0, 0.94 * k, 0] },
    head: { parent: 'spine', pos: [0, 1.4 * k, 0] },
  };
  for (const [s, x] of [['left', 1], ['right', -1]] as const) {
    r[`${s}UpperLeg`] = { parent: 'hips', pos: [0.075 * x, 0.8 * k, 0] };
    r[`${s}LowerLeg`] = { parent: `${s}UpperLeg`, pos: [0.075 * x, 0.44 * k, 0.004] };
    r[`${s}Foot`] = { parent: `${s}LowerLeg`, pos: [0.075 * x, 0.075, -0.012] };
    r[`${s}Toes`] = { parent: `${s}Foot`, pos: [0.075 * x, 0.02, 0.09] };
  }
  return r;
}
const gap = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** i번째 프레임에서 뼈의 월드 자리 */
function placeOf(m: ReturnType<typeof bakeMove>, rest: RestSkeleton, bone: string, i: number): V3 {
  const chain: string[] = [];
  for (let b: string | null = bone; b; b = rest[b].parent) chain.unshift(b);
  let p = [...m.hips.slice(i * 3, i * 3 + 3)] as V3;
  let q: [number, number, number, number] = [0, 0, 0, 1];
  chain.forEach((b, k) => {
    if (k) {
      const v = qrot(q, rest[b].pos.map((x, a) => x - rest[chain[k - 1]].pos[a]) as V3);
      p = p.map((x, a) => x + v[a]) as V3;
    }
    const [x, y, z, w] = m.turns.get(b)!.slice(i * 4, i * 4 + 4);
    q = [q[3] * x + q[0] * w + q[1] * z - q[2] * y, q[3] * y - q[0] * z + q[1] * w + q[2] * x, q[3] * z + q[0] * y - q[1] * x + q[2] * w, q[3] * w - q[0] * x - q[1] * y - q[2] * z];
  });
  return p;
}

describe('키 포즈 동작', () => {
  it('곡선은 키를 지나고, 꼭대기에서 넘치지 않는다', () => {
    const t = [[0, 0], [10, 1], [20, 1], [30, 0]].map(([f, v]) => ({ f, v: [v], e: 'auto' as const }));
    expect(sampleKeys(t, 10, false)[0]).toBeCloseTo(1);
    for (let f = 0; f <= 30; f++) expect(sampleKeys(t, f, false)[0]).toBeLessThanOrEqual(1 + 1e-9);
    expect(sampleKeys(t, 15, false)[0]).toBeCloseTo(1);
  });

  it('두 뼈 IK가 목표에 닿고 굽는 쪽을 지킨다', () => {
    const a: V3 = [0, 1, 0], b: V3 = [0, 0.5, 0.01], c: V3 = [0, 0, 0], goal: V3 = [0.1, 0.25, 0.2];
    const s = solveTwoBone(a, b, c, goal, [0, 0, 1]);
    const knee = qrot(s.upper, [0, -0.5, 0.01]).map((x, k) => x + a[k]) as V3;
    const shin = qrot(s.middle, qrot(s.upper, [0, -0.5, -0.01]));
    expect(gap(knee.map((x, k) => x + shin[k]) as V3, goal)).toBeLessThan(1e-3);
    expect(knee[2]).toBeGreaterThan(0.1);
    expect(s.reached).toBe(true);
  });

  it.each([0.7, 1, 1.25])('서기: 다리 길이가 %s배여도 발이 제자리에 붙어 있고 두 발이 가깝다', (k) => {
    const rest = body(k), m = bakeMove(standMove(), rest);
    for (const s of ['l', 'r'] as const) for (const f of m.feet) expect(gap(f[s], m.feet[0][s])).toBeLessThan(2e-3);
    expect(m.feet[0].l[0] - m.feet[0].r[0]).toBeLessThan(0.15);
    // 끝과 처음이 이어진다
    const n = m.times.length;
    for (const v of m.turns.values()) expect(Math.abs(v[0] * v[n * 4 - 4] + v[1] * v[n * 4 - 3] + v[2] * v[n * 4 - 2] + v[3] * v[n * 4 - 1])).toBeGreaterThan(0.99999);
  });

  it.each([[lightRunMove, 0.7], [lightRunMove, 1], [lightSprintMove, 1], [lightSprintMove, 1.25]] as [() => MoveClip, number][])('달리기: 앞꿈치가 바닥을 뚫지 않고 고르게 뒤로 가며, 허벅지를 높이 들지 않는다', (make, k) => {
    const rest = body(k), m = bakeMove(make(), rest);
    const n = m.times.length;
    const z: number[] = [];
    let high = 0;
    for (let i = 0; i < n; i++) {
      const p = placeOf(m, rest, 'leftToes', i);
      expect(p[1]).toBeGreaterThan(0.02 - 0.012);
      if (i > 0 && i < 4) z.push(p[2]);
      const up = placeOf(m, rest, 'leftUpperLeg', i), kn = placeOf(m, rest, 'leftLowerLeg', i);
      high = Math.max(high, (Math.atan2(kn[2] - up[2], up[1] - kn[1]) * 180) / Math.PI);
    }
    expect(Math.abs(z[0] - z[1] - (z[1] - z[2]))).toBeLessThan(0.02 * k);
    expect(high).toBeLessThan(62);
    const g = measureFootMotion(m.feet.map((f) => ({ l: { y: f.l[1], z: f.l[2] }, r: { y: f.r[1], z: f.r[2] }, hips: { z: f.hips[2] } })), m.duration);
    expect(g.groundSpeed).toBeGreaterThan(2.2 * k);
    expect([0, 1].some((e) => Math.abs(g.leftFootForward - e) < 0.12)).toBe(true);
  });
});
