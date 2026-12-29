// 키 포즈 동작(keyed-motion.ts)을 이 캐릭터의 three 동작 클립으로 바꾼다.
import * as THREE from 'three/webgpu';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { lightRunMove, lightSprintMove, standMove } from './everyday-moves';
import { bakeMove, type MoveClip, type MoveFile, type RestSkeleton, type V3 } from './keyed-motion';
import type { Character } from './load-character';
import { measureFootMotion } from './retarget';

/** 캐릭터의 T자 뼈대 (+Z를 보게). 발 고정과 다리 풀기에 쓴다. */
function restOf(ch: Character): RestSkeleton {
  const h = ch.vrm.humanoid;
  const vrm0 = ch.vrm.meta?.metaVersion === '0';
  const pose = h.normalizedRestPose;
  const byNode = new Map<THREE.Object3D, string>();
  for (const b of Object.keys(pose)) {
    const n = h.getNormalizedBoneNode(b as VRMHumanBoneName);
    if (n) byNode.set(n, b);
  }
  const rest: RestSkeleton = {};
  const visit = (node: THREE.Object3D, b: string): void => {
    if (rest[b]) return;
    let p = node.parent;
    while (p && !byNode.has(p)) p = p.parent;
    const parent = p ? byNode.get(p)! : null;
    if (parent) visit(p!, parent);
    const own = pose[b as VRMHumanBoneName]?.position ?? [0, 0, 0];
    const at: V3 = vrm0 ? [-own[0], own[1], -own[2]] : [own[0], own[1], own[2]];
    rest[b] = { parent, pos: parent ? (rest[parent].pos.map((x, k) => x + at[k]) as V3) : at };
  };
  for (const [n, b] of byNode) visit(n, b);
  return rest;
}

export interface MoveClipOptions {
  /** 앞뒤로 나아가는 동작(뒤로 돌기 등)을 제자리에서 끝나게 한다 */
  inPlace?: boolean;
}

export function moveClip(ch: Character, move: MoveClip, opts: MoveClipOptions = {}): THREE.AnimationClip {
  const h = ch.vrm.humanoid;
  const vrm0 = ch.vrm.meta?.metaVersion === '0';
  const rest = restOf(ch);
  for (const b of ['hips', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot']) {
    if (!rest[b]) throw new Error(`이 캐릭터에는 동작에 필요한 뼈(${b})가 없어요.`);
  }
  const m = bakeMove(move, rest);
  const n = m.times.length;
  if (opts.inPlace) {
    const dx = m.hips[n * 3 - 3] - m.hips[0], dz = m.hips[n * 3 - 1] - m.hips[2];
    for (let i = 0; i < n; i++) {
      // 발이 떠 있는 가운데 동안에 몰아서 되돌린다
      const k = THREE.MathUtils.smoothstep(i / (n - 1), 0.25, 0.7);
      m.hips[i * 3] -= dx * k;
      m.hips[i * 3 + 2] -= dz * k;
    }
  }
  const tracks: THREE.KeyframeTrack[] = [];
  const q = new THREE.Quaternion();
  const fixInv = new THREE.Quaternion();
  for (const [b, values] of m.turns) {
    const bone = b as VRMHumanBoneName;
    const node = h.getNormalizedBoneNode(bone);
    if (!node) continue;
    // 처음 자세가 T자가 아닌 캐릭터는 그만큼 고쳐 돌린다 (retargetClip과 같은 규칙)
    const fix = ch.restCorrection.get(bone);
    const up = rest[b].parent && ch.restCorrection.get(rest[b].parent as VRMHumanBoneName);
    for (let i = 0; i < n; i++) {
      q.fromArray(values, i * 4);
      if (fix) q.multiply(fix);
      if (up) q.premultiply(fixInv.copy(up).invert());
      if (vrm0) q.set(-q.x, q.y, -q.z, q.w);
      q.toArray(values, i * 4);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${node.uuid}.quaternion`, m.times, values));
  }
  if (vrm0) for (let i = 0; i < n; i++) {
    m.hips[i * 3] *= -1;
    m.hips[i * 3 + 2] *= -1;
  }
  tracks.push(new THREE.VectorKeyframeTrack(`${h.getNormalizedBoneNode('hips')!.uuid}.position`, m.times, m.hips));
  const em = ch.vrm.expressionManager;
  for (const [e, values] of m.faces) {
    const name = em?.getExpressionTrackName(e);
    if (name) tracks.push(new THREE.NumberKeyframeTrack(name, m.times, values));
  }
  const clip = new THREE.AnimationClip(move.name, m.duration, tracks);
  const at = (p: V3) => ({ y: p[1], z: p[2] });
  clip.userData = { retarget: measureFootMotion(m.feet.map((f) => ({ l: at(f.l), r: at(f.r), hips: at(f.hips) })), m.duration) };
  return clip;
}

/** 키 포즈 동작 모음 파일(.json)을 불러온다. */
export async function loadMoves(url: string): Promise<MoveClip[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`동작 파일을 받지 못했어요 (${res.status}).`);
  const f = (await res.json()) as MoveFile;
  if (f.format !== 'playbox-moves') throw new Error('동작 파일 형식이 아니에요.');
  return f.clips;
}

/** 치마가 흔들리는 뼈로 붙어 있는 캐릭터인지 (캐릭터 공방이 붙이는 이름으로 안다) */
export function wearsSkirt(ch: Character): boolean {
  let found = false;
  ch.vrm.scene.traverse((o) => {
    if (/^skirt\d/.test(o.name)) found = true;
  });
  return found;
}

/**
 * 게임용 동작 묶음을 평소 모습에 맞게 손본다: 다리를 모은 서기로 바꾸고,
 * 치마를 입었으면 무릎을 덜 드는 달리기로 바꾼다. 바꾸지 못하면 원래 동작을 그대로 쓴다.
 */
export function withEverydayMoves<T extends { idle: THREE.AnimationClip; run: THREE.AnimationClip; sprint?: THREE.AnimationClip }>(ch: Character, clips: T): T {
  try {
    const out: T = { ...clips, idle: moveClip(ch, standMove()) };
    if (wearsSkirt(ch)) {
      out.run = moveClip(ch, lightRunMove());
      if (clips.sprint) out.sprint = moveClip(ch, lightSprintMove());
    }
    return out;
  } catch (e) {
    console.warn('평소 동작을 맞추지 못해 원래 동작을 써요', e);
    return clips;
  }
}
