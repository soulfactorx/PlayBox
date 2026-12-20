import * as THREE from 'three/webgpu';
import type { VRMHumanBoneName, VRMHumanoid } from '@pixiv/three-vrm';
import type { HumanBoneMap } from './rig-maps';

export interface RetargetOptions {
  /** 몇 프레임으로 다시 찍을지 (초당). 30이면 충분히 부드럽다. */
  fps?: number;
  /** VRM 0.x 모델이면 '0'. 0.x는 뒤를 보고 있어서 회전을 뒤집어야 한다. */
  metaVersion?: string;
  /** 대상 캐릭터의 처음 자세가 T자가 아닐 때 뼈마다 곱할 회전 (Character.restCorrection) */
  restCorrection?: Map<VRMHumanBoneName, THREE.Quaternion>;
}

/** 다시 찍은 동작 클립에 붙는 정보 */
export interface RetargetInfo {
  /** 이 동작이 원래 속도로 재생될 때 몸이 나아가는 속도 (m/s, 대상 캐릭터 크기 기준). 제자리 동작은 0. */
  groundSpeed: number;
  /** 왼발이 가장 앞에 있는 순간 (0..1). 걷기·뛰기 동작의 발 박자를 맞출 때 쓴다. */
  leftFootForward: number;
}

const _q = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _v = new THREE.Vector3();

/**
 * 다른 뼈대로 만든 동작(예: Quaternius, Mixamo)을 VRM 캐릭터용 동작으로 바꾼다.
 *
 * 원리: 원본을 한 프레임씩 재생해서, 각 뼈가 "처음 자세(T자)에서 월드 기준으로 얼마나 돌았는지"를 구하고,
 * VRM의 정규화 뼈(모든 뼈가 T자에서 회전 0인 뼈대)에 같은 회전을 넣는다.
 * 원본 뼈대의 처음 자세(바인드 자세)가 T자이고 +Z를 보고 있어야 한다.
 * 대상에 없는 뼈(예: upperChest)가 있어도 그 아래 뼈들의 월드 방향은 맞게 나온다.
 */
export function retargetClip(
  source: THREE.Object3D,
  clip: THREE.AnimationClip,
  boneMap: HumanBoneMap,
  humanoid: VRMHumanoid,
  opts: RetargetOptions = {},
): THREE.AnimationClip {
  const fps = opts.fps ?? 30;
  const vrm0 = opts.metaVersion === '0';

  // 원본 뼈 찾기 (GLTFLoader는 이름의 점(.)을 지우므로 두 가지로 찾는다)
  const find = (name: string) =>
    source.getObjectByName(name) ?? source.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name));

  type Entry = { bone: VRMHumanBoneName; src: THREE.Object3D; dst: THREE.Object3D; parent: VRMHumanBoneName | null };
  const entries: Entry[] = [];
  const dstToBone = new Map<THREE.Object3D, VRMHumanBoneName>();
  for (const [bone, srcName] of Object.entries(boneMap) as [VRMHumanBoneName, string][]) {
    const src = find(srcName);
    const dst = humanoid.getNormalizedBoneNode(bone);
    if (src && dst) {
      entries.push({ bone, src, dst, parent: null });
      dstToBone.set(dst, bone);
    }
  }
  // 대상 뼈대에서 가장 가까운 (동작이 있는) 부모 사람 뼈
  for (const e of entries) {
    let p = e.dst.parent;
    while (p && !dstToBone.has(p)) p = p.parent;
    e.parent = p ? dstToBone.get(p)! : null;
  }
  const hips = entries.find((e) => e.bone === 'hips');
  if (!hips) throw new Error('동작 파일에서 엉덩이(hips) 뼈를 찾지 못했어요.');

  // 원본의 처음 자세를 저장해 두고, 끝나면 되돌린다.
  const saved: { o: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }[] = [];
  source.traverse((o) => saved.push({ o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }));
  const restore = () => {
    for (const s of saved) {
      s.o.position.copy(s.p);
      s.o.quaternion.copy(s.q);
      s.o.scale.copy(s.s);
    }
    source.updateMatrixWorld(true);
  };
  restore();

  const toRoot = new THREE.Matrix4().copy(source.matrixWorld).invert();
  const restInv = new Map<VRMHumanBoneName, THREE.Quaternion>();
  for (const e of entries) restInv.set(e.bone, e.src.getWorldQuaternion(new THREE.Quaternion()).invert());
  const srcHipsRest = hips.src.getWorldPosition(new THREE.Vector3()).applyMatrix4(toRoot);
  const dstHipsRest = new THREE.Vector3().fromArray(humanoid.normalizedRestPose.hips?.position ?? [0, srcHipsRest.y, 0]);
  const scale = srcHipsRest.y > 1e-4 ? dstHipsRest.y / srcHipsRest.y : 1;

  const feet = (['leftFoot', 'rightFoot'] as const).map((b) => entries.find((e) => e.bone === b)?.src ?? null);

  const mixer = new THREE.AnimationMixer(source);
  const action = mixer.clipAction(clip);
  action.play();

  const n = Math.max(2, Math.ceil(clip.duration * fps) + 1);
  const times = new Float32Array(n);
  const quats = new Map<VRMHumanBoneName, Float32Array>();
  for (const e of entries) quats.set(e.bone, new Float32Array(n * 4));
  const hipsPos = new Float32Array(n * 3);
  const footSamples: { l: THREE.Vector3; r: THREE.Vector3; hips: THREE.Vector3 }[] = [];
  const delta = new Map<VRMHumanBoneName, THREE.Quaternion>();
  for (const e of entries) delta.set(e.bone, new THREE.Quaternion());

  for (let i = 0; i < n; i++) {
    const t = Math.min((i / (n - 1)) * clip.duration, clip.duration);
    times[i] = t;
    mixer.setTime(t);
    source.updateMatrixWorld(true);

    for (const e of entries) {
      const d = e.src.getWorldQuaternion(delta.get(e.bone)!).multiply(restInv.get(e.bone)!);
      // 대상이 A자 등으로 서 있으면, 먼저 T자로 돌린 다음 동작의 회전을 얹는다.
      const fix = opts.restCorrection?.get(e.bone);
      if (fix) d.multiply(fix);
    }
    for (const e of entries) {
      // 정규화 뼈의 회전 = (부모의 월드 회전 변화)⁻¹ × (이 뼈의 월드 회전 변화)
      _q.copy(delta.get(e.bone)!);
      if (e.parent) _q.premultiply(_qa.copy(delta.get(e.parent)!).invert());
      if (vrm0) {
        _q.x = -_q.x;
        _q.z = -_q.z;
      }
      const arr = quats.get(e.bone)!;
      // 이웃 프레임과 같은 쪽 부호를 써야 보간할 때 한 바퀴 휙 돌지 않는다.
      if (i > 0 && arr[(i - 1) * 4] * _q.x + arr[(i - 1) * 4 + 1] * _q.y + arr[(i - 1) * 4 + 2] * _q.z + arr[(i - 1) * 4 + 3] * _q.w < 0) {
        _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
      }
      _q.toArray(arr, i * 4);
    }

    const hp = hips.src.getWorldPosition(_v).applyMatrix4(toRoot).sub(srcHipsRest).multiplyScalar(scale);
    if (vrm0) {
      hp.x = -hp.x;
      hp.z = -hp.z;
    }
    hp.add(dstHipsRest).toArray(hipsPos, i * 3);

    if (feet[0] && feet[1]) {
      footSamples.push({
        l: feet[0].getWorldPosition(new THREE.Vector3()).applyMatrix4(toRoot),
        r: feet[1].getWorldPosition(new THREE.Vector3()).applyMatrix4(toRoot),
        hips: hips.src.getWorldPosition(new THREE.Vector3()).applyMatrix4(toRoot),
      });
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(source);
  restore();

  const tracks: THREE.KeyframeTrack[] = [];
  for (const e of entries) {
    // uuid로 가리키면 뼈 이름에 어떤 글자가 있어도 안전하다.
    tracks.push(new THREE.QuaternionKeyframeTrack(`${e.dst.uuid}.quaternion`, times, quats.get(e.bone)!));
  }
  tracks.push(new THREE.VectorKeyframeTrack(`${hips.dst.uuid}.position`, times, hipsPos));

  const out = new THREE.AnimationClip(clip.name, clip.duration, tracks);
  const measured = measureFootMotion(footSamples, clip.duration);
  const info: RetargetInfo = { ...measured, groundSpeed: measured.groundSpeed * scale };
  out.userData = { ...(out.userData ?? {}), retarget: info };
  return out;
}

/**
 * 제자리에서 걷는 동작의 실제 이동 속도와 발 박자를 잰다.
 * 땅에 닿아 있는 발은 몸이 나아가는 속도로 뒤로 미끄러지므로, 그 속도의 중간값을 쓴다.
 */
export function measureFootMotion(
  samples: { l: { y: number; z: number }; r: { y: number; z: number }; hips: { z: number } }[],
  duration: number,
): RetargetInfo {
  if (samples.length < 3 || duration <= 0) return { groundSpeed: 0, leftFootForward: 0 };
  const dt = duration / (samples.length - 1);
  const speeds: number[] = [];
  for (const side of ['l', 'r'] as const) {
    const ys = samples.map((s) => s[side].y);
    const minY = Math.min(...ys);
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1][side];
      const b = samples[i][side];
      if (a.y < minY + 0.03 && b.y < minY + 0.03) {
        const relA = a.z - samples[i - 1].hips.z;
        const relB = b.z - samples[i].hips.z;
        // 디딘 발은 몸 기준으로 뒤(-Z)로 간다. 앞으로 가는 순간은 발을 내딛는 중이라 뺀다.
        if (relB < relA) speeds.push((relA - relB) / dt);
      }
    }
  }
  speeds.sort((a, b) => a - b);
  const median = speeds.length ? speeds[Math.floor(speeds.length / 2)] : 0;
  let best = 0;
  let bestZ = -Infinity;
  samples.forEach((s, i) => {
    const rel = s.l.z - s.r.z;
    if (rel > bestZ) {
      bestZ = rel;
      best = i;
    }
  });
  return { groundSpeed: median < 0.15 ? 0 : median, leftFootForward: best / (samples.length - 1) };
}
