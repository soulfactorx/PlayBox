// 설정 한 벌 → 뼈대 + 메시 + 재질. 화면 미리보기와 .vrm 저장이 모두 이 결과를 쓴다.
import { buildSkeleton, type Skeleton } from './skeleton';
import { buildBody } from './body';
import { buildFace } from './face';
import { buildHair } from './hair';
import { buildOutfit } from './outfit';
import { buildClothes } from './clothes';
import { getBase } from './base';
import { baseBodyMesh, MeshFaceSurface, shapeBase } from './shape';
import { MeshData } from './geom';
import type { MaterialDef } from './materials';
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
}

export function buildAvatar(spec: AvatarSpec): AvatarModel {
  const base = getBase();
  const shaped = base ? shapeBase(spec, base) : null;
  const sk = shaped ? shaped.sk : buildSkeleton(spec.body, spec.face);
  if (shaped && base) sk.d.surf = new MeshFaceSurface(shaped, base);
  const rig = new Rig(sk);
  addBodyColliders(rig, torsoDims(sk), profile);
  const parts: MeshData[] = [];
  const materials: Record<string, MaterialDef> = {};
  const clothes = shaped ? buildClothes(shaped, spec, rig) : null;
  const body = shaped && clothes ? baseBodyMesh(shaped, clothes.hidden) : buildBody(sk);
  if (!shaped) body.computeNormals();
  finishSkin(body, sk);
  parts.push(body);
  const face = buildFace(sk, spec.face, spec.body.skin, spec.hair.color);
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
  const credit = base ? `Base body: "${base.credit.title}" by ${base.credit.author}, ${base.credit.license} (${base.credit.source}). ${base.credit.changes}.` : undefined;
  return { spec, skeleton: sk, meshes: [...merged.values()], materials, rig, credit };
}

export function triangleCount(m: AvatarModel): number {
  return m.meshes.reduce((s, x) => s + x.triCount, 0);
}
