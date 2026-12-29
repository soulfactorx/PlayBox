// 흔들리는 뼈(스프링 본): 머리카락·묶은 머리·치마에 사람 뼈대가 아닌 작은 뼈 사슬을 더하고,
// VRM의 VRMC_springBone 확장으로 걸을 때 흔들리게 한다. 몸에 박히지 않게 충돌 구(콜라이더)도 둔다.
import { BONE_NAMES, boneIndex, type BoneName, type Skeleton, type Vec3 } from './skeleton';
import { blend, len, smooth, sub, type Weights } from './geom';

export interface ExtraBone {
  name: string;
  /** 부모: 사람 뼈 이름 또는 다른 추가 뼈 이름 */
  parent: string;
  pos: Vec3;
}

export interface SpringChain {
  name: string;
  /** 추가 뼈 이름들 (뿌리부터 끝까지, 마지막은 끝점) */
  joints: string[];
  stiffness: number;
  gravity: number;
  drag: number;
  hitRadius: number;
  colliderGroups: ('head' | 'body' | 'legs')[];
}

export interface Collider {
  group: 'head' | 'body' | 'legs';
  bone: BoneName;
  offset: Vec3;
  radius: number;
  /** 있으면 캡슐 (뼈 기준 끝점) */
  tail?: Vec3;
}

export class Rig {
  extra: ExtraBone[] = [];
  /** 추가 뼈 가운데 손가락 (VRM 사람 뼈로도 적는다) */
  fingers: string[] = [];
  springs: SpringChain[] = [];
  colliders: Collider[] = [];

  constructor(readonly sk: Skeleton) {}

  /** 뼈 번호 (가중치용): 사람 뼈는 그대로, 추가 뼈는 그 뒤로 */
  index(name: string): number {
    const h = BONE_NAMES.indexOf(name as BoneName);
    if (h >= 0) return h;
    const k = this.extra.findIndex((b) => b.name === name);
    if (k < 0) throw new Error(`뼈 ${name} 없음`);
    return BONE_NAMES.length + k;
  }

  pos(name: string): Vec3 {
    const h = BONE_NAMES.indexOf(name as BoneName);
    if (h >= 0) return this.sk.pos[name as BoneName];
    return this.extra.find((b) => b.name === name)!.pos;
  }

  /**
   * 길(path)을 따라 뼈 사슬을 만들고, 길 위 위치 t(0..1)를 가중치로 바꿔 주는 함수를 돌려준다.
   * fracs: 관절을 둘 위치 (마지막은 끝점)
   */
  chain(name: string, parent: BoneName | string, path: Vec3[], opts: Omit<SpringChain, 'name' | 'joints'>, fracs = [0.12, 0.32, 0.52, 0.72, 0.9, 1]): (t: number) => Weights {
    const pts = fracs.map((f) => at(path, f));
    const names: string[] = [];
    let p = parent;
    pts.forEach((q, i) => {
      const n = `${name}_${i}`;
      this.extra.push({ name: n, parent: p, pos: q });
      names.push(n);
      p = n;
    });
    this.springs.push({ name, joints: names, ...opts });
    const parentIdx = this.index(parent);
    const idx = names.map((n) => this.index(n));
    return (t: number): Weights => {
      if (t < fracs[0]) return blend(parentIdx, idx[0], smooth(fracs[0] - 0.1, fracs[0], t));
      for (let k = 0; k + 1 < fracs.length; k++) {
        if (t < fracs[k + 1]) return blend(idx[k], idx[k + 1], smooth(fracs[k + 1] - 0.07, fracs[k + 1], t) * (k + 1 < fracs.length - 1 ? 1 : 0));
      }
      return [[idx[fracs.length - 2], 1]];
    };
  }

  /** 흔들리지 않는 추가 뼈 (손가락) */
  fixed(name: string, parent: string, pos: Vec3): void {
    this.extra.push({ name, parent, pos });
    this.fingers.push(name);
  }

  collider(c: Collider): void {
    this.colliders.push(c);
  }
}

/** 길 위 비율 f 위치 (길이 기준) */
export function at(path: Vec3[], f: number): Vec3 {
  const L = [0];
  for (let i = 1; i < path.length; i++) L.push(L[i - 1] + len(sub(path[i], path[i - 1])));
  const s = f * L[L.length - 1];
  for (let i = 1; i < path.length; i++) {
    if (L[i] >= s) {
      const t = (s - L[i - 1]) / (L[i] - L[i - 1] || 1);
      const a = path[i - 1], b = path[i];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
  }
  return path[path.length - 1];
}

export function pathLength(path: Vec3[]): number {
  let s = 0;
  for (let i = 1; i < path.length; i++) s += len(sub(path[i], path[i - 1]));
  return s;
}

/** 몸에 충돌 구를 놓는다 (머리, 몸통, 다리) */
export function addBodyColliders(rig: Rig, torso: { xs: [number, number][]; zs: [number, number][]; cz: [number, number][] }, prof: (pts: [number, number][], y: number) => number): void {
  const sk = rig.sk;
  const d = sk.d;
  const rel = (b: BoneName, p: Vec3): Vec3 => sub(p, sk.pos[b]);
  rig.collider({ group: 'head', bone: 'head', offset: rel('head', d.headC), radius: Math.min(d.headR[0], d.headR[1], d.headR[2]) * 1.0 });
  rig.collider({ group: 'body', bone: 'neck', offset: [0, 0.01, -0.01], radius: d.neckR * 1.3 });
  const levels: [BoneName, number][] = [['upperChest', d.shoulderY - 0.02], ['chest', d.chestY], ['spine', d.waistY], ['hips', d.hipY]];
  for (const [b, y] of levels) {
    const hx = prof(torso.xs, y);
    const hz = prof(torso.zs, y) + 0.01;
    const cz = prof(torso.cz, y);
    for (const x of [-hx + hz, 0, hx - hz]) {
      if (Math.abs(x) < 1e-3 && x !== 0) continue;
      rig.collider({ group: 'body', bone: b, offset: rel(b, [x, y, cz]), radius: hz });
    }
  }
  for (const s of ['left', 'right'] as const) {
    const up = sk.pos[`${s}UpperLeg`];
    const kn = sk.pos[`${s}LowerLeg`];
    const an = sk.pos[`${s}Foot`];
    rig.collider({ group: 'legs', bone: `${s}UpperLeg`, offset: [0, 0, 0], tail: sub(kn, up), radius: d.legR[0] * 0.95 });
    rig.collider({ group: 'legs', bone: `${s}LowerLeg`, offset: [0, 0, 0], tail: sub(an, kn), radius: d.legR[2] * 0.95 });
  }
  void boneIndex;
}
