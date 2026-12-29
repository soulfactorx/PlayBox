// 설정 한 벌 → 뼈대 + 메시 + 재질. 화면 미리보기와 .vrm 저장이 모두 이 결과를 쓴다.
import { buildSkeleton, type Skeleton } from './skeleton';
import { buildBody } from './body';
import { buildFace } from './face';
import { buildAnimeFace } from './animebody/face';
import { AB_CREDIT, AB_TERMS, AB_URL } from './animebody/use';
import { buildHair } from './hair';
import { buildOutfit } from './outfit';
import { buildClothes } from './clothes';
import { baseFor, type BaseData } from './base';
import { baseBodyMesh, MeshFaceSurface, shapeBase, type Shaped } from './shape';
import { MeshData } from './geom';
import type { MaterialDef } from './materials';
import type { TapeName } from './animebody/solve';
import { finishSkin, skinMaterial } from './skin';
import { addBodyColliders, Rig } from './rig';
import { profile, torsoDims } from './body';
import type { AvatarSpec } from './spec';

export interface AvatarModel {
  spec: AvatarSpec;
  skeleton: Skeleton;
  /** 재질마다 하나로 합친 메시 */
  meshes: MeshData[];
  materials: Record<string, MaterialDef>;
  /** 흔들리는 뼈와 충돌 구 */
  rig: Rig;
  /** 기본 모델을 만든 사람 표시 (CC BY) */
  credit?: string;
  /** 기본 모델의 이용 조건 주소 (anime-body) */
  terms?: string;
  /** 다 만든 몸의 둘레와 만들 수 있는 범위 (cm, anime-body) */
  tape?: Record<TapeName, number>;
  tapeRange?: Record<TapeName, [number, number]>;
}

/** 바로 앞에서 만든 몸: 머리카락이나 옷, 색만 바꿀 때는 몸과 얼굴을 다시 계산하지 않는다 */
let last: { key: string; base: BaseData; shaped: Shaped } | null = null;
function shapeOnce(spec: AvatarSpec, base: BaseData): Shaped {
  const { skin: _s, ...body } = spec.body;
  const { iris: _i, iris2: _j, blush: _b, noseStyle: _n, lashes: _l, ...face } = spec.face;
  const key = JSON.stringify([body, face]);
  if (last?.key !== key || last.base !== base) last = { key, base, shaped: shapeBase(spec, base) };
  return last.shaped;
}

export function buildAvatar(spec: AvatarSpec): AvatarModel {
  const base = baseFor(spec.body.base);
  const shaped = base ? (base.gen ? shapeOnce(spec, base) : shapeBase(spec, base)) : null;
  const sk = shaped ? shaped.sk : buildSkeleton(spec.body, spec.face);
  if (shaped && base) sk.d.surf = new MeshFaceSurface(shaped, base);
  const rig = new Rig(sk);
  // 손가락 뼈는 늘 맨 앞에 (몸 가중치가 이 차례를 쓴다)
  for (const b of shaped?.gen?.fingers ?? []) rig.fixed(b.name, b.parent, b.pos);
  addBodyColliders(rig, torsoDims(sk), profile);
  const parts: MeshData[] = [];
  const materials: Record<string, MaterialDef> = {};
  const clothes = shaped ? buildClothes(shaped, spec, rig) : null;
  const body = shaped && clothes ? baseBodyMesh(shaped, clothes.hidden) : buildBody(sk);
  if (!shaped) body.computeNormals();
  finishSkin(body, sk);
  parts.push(body);
  const face = shaped?.gen ? buildAnimeFace(shaped.gen.body, shaped, spec) : buildFace(sk, spec.face, spec.body.skin, spec.hair.color);
  parts.push(...face.meshes);
  Object.assign(materials, face.materials);
  const hair = buildHair(sk, spec.hair, rig);
  parts.push(...hair.meshes);
  Object.assign(materials, hair.materials);
  materials.skin = skinMaterial(sk, spec.body.skin, face, hair.meshes);
  const outfit = clothes ?? buildOutfit(sk, spec, rig);
  parts.push(...outfit.meshes);
  Object.assign(materials, outfit.materials);

  // 같은 재질은 하나로 합친다
  const merged = new Map<string, MeshData>();
  for (const p of parts) {
    if (!p.triCount) continue;
    let m = merged.get(p.material);
    // 옷은 다음에도 다시 쓰므로 원본에 덧붙이지 않는다
    if (!m) merged.set(p.material, (m = new MeshData(p.name, p.material)));
    m.append(p);
  }
  if (shaped?.gen) return { spec, skeleton: sk, meshes: [...merged.values()], materials, rig, credit: `${AB_CREDIT} ${AB_URL}`, terms: AB_TERMS, tape: shaped.gen.tape, tapeRange: shaped.gen.tapeRange };
  const credit = base ? `Base body: "${base.credit.title}" by ${base.credit.author}, ${base.credit.license} (${base.credit.source}). ${base.credit.changes}.` : undefined;
  return { spec, skeleton: sk, meshes: [...merged.values()], materials, rig, credit };
}

export function triangleCount(m: AvatarModel): number {
  return m.meshes.reduce((s, x) => s + x.triCount, 0);
}
