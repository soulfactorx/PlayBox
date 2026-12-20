import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MToonMaterialLoaderPlugin, VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import { MToonNodeMaterial } from '@pixiv/three-vrm/nodes';
import { guessHumanBoneMap, REQUIRED_HUMAN_BONES } from './rig-maps';

/** 게임에 넣은 캐릭터 하나 */
export interface Character {
  vrm: VRM;
  /** 게임 안에서 옮기고 돌리는 받침. 캐릭터 발밑이 원점이고 앞쪽이 +Z다. */
  root: THREE.Group;
  /** 화면에 보일 이름 */
  name: string;
  /** 엉덩이 높이 (m, 월드 기준). 동작 속도를 키에 맞출 때 쓴다. */
  hipsHeight: number;
  /** 원래 크기에 곱한 배율 (단위가 cm인 모델 등을 1.6m 안팎으로 맞춘 값) */
  scale: number;
  /** .glb를 VRM처럼 바꿔서 불러왔는지 */
  converted: boolean;
  /** T자가 아닌 처음 자세(A자 등)를 T자로 맞추기 위한 회전. 동작 바꾸기에 넘긴다. */
  restCorrection: Map<VRMHumanBoneName, THREE.Quaternion>;
  dispose(): void;
}

export interface LoadCharacterOptions {
  /** 0..1 진행률 */
  onProgress?: (p: number) => void;
}

/**
 * .vrm 또는 사람 뼈대가 들어간 .glb 캐릭터를 불러온다.
 * - .vrm: 그대로 불러오고 MToon(애니풍 셰이딩과 외곽선)을 WebGPU/WebGL2용으로 만든다.
 * - .glb: 뼈 이름으로 사람 뼈를 찾고 MToon 설정을 붙여서 VRM처럼 바꾼 뒤 같은 길로 불러온다.
 * source에는 주소(문자열), 파일 선택 창에서 고른 File, 또는 파일 내용(ArrayBuffer)을 넣을 수 있다.
 */
export async function loadCharacter(source: string | Blob | ArrayBuffer, opts: LoadCharacterOptions = {}): Promise<Character> {
  let buffer = await readSource(source, opts.onProgress);
  let converted = false;
  if (!isVrmGlb(buffer)) {
    buffer = convertGlbToVrm(buffer, typeof source === 'string' ? source : (source as File).name ?? 'character');
    converted = true;
  }

  const loader = new GLTFLoader();
  loader.register((parser) => {
    const mtoonMaterialPlugin = new MToonMaterialLoaderPlugin(parser, { materialType: MToonNodeMaterial });
    return new VRMLoaderPlugin(parser, { mtoonMaterialPlugin, autoUpdateHumanBones: true });
  });
  const gltf = await loader.parseAsync(buffer, '');
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error('캐릭터 파일을 읽었지만 VRM 정보를 만들지 못했어요.');

  // 폰에서 가볍게: 쓰지 않는 꼭짓점과 겹치는 뼈대를 정리한다.
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.combineMorphs(vrm);
  // VRM 0.x는 뒤를 보고 있으므로 돌린다.
  VRMUtils.rotateVRM0(vrm);

  vrm.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // 뼈로 움직이는 모델은 경계 상자가 맞지 않아 화면 밖으로 잘못 판단되는 일이 있다.
      mesh.frustumCulled = false;
    }
  });

  const root = new THREE.Group();
  root.name = 'character';
  root.add(vrm.scene);

  // 단위가 다른 모델(cm 등)을 사람 크기로 맞춘다. 엉덩이 높이를 0.85m 근처로.
  const restHips = vrm.humanoid.normalizedRestPose.hips?.position?.[1] ?? 0.9;
  let scale = 1;
  if (restHips > 0 && (restHips < 0.35 || restHips > 2)) scale = 0.85 / restHips;
  vrm.scene.scale.setScalar(scale);

  const meta = vrm.meta as { name?: string; title?: string };
  return {
    vrm,
    root,
    name: meta.name ?? meta.title ?? '캐릭터',
    hipsHeight: restHips * scale,
    scale,
    converted,
    restCorrection: computeArmRestCorrection(vrm),
    dispose() {
      root.removeFromParent();
      VRMUtils.deepDispose(vrm.scene);
    },
  };
}

/**
 * 팔이 T자가 아닌 모델(A자 등)을 위해, 처음 자세의 팔 방향을 T자 방향으로 돌리는 회전을 구한다.
 * VRM 1.0은 원래 T자라 거의 0이 나온다.
 */
function computeArmRestCorrection(vrm: VRM): Map<VRMHumanBoneName, THREE.Quaternion> {
  const out = new Map<VRMHumanBoneName, THREE.Quaternion>();
  const h = vrm.humanoid;
  vrm.scene.updateMatrixWorld(true);
  const world = (b: VRMHumanBoneName) => h.getRawBoneNode(b)?.getWorldPosition(new THREE.Vector3()) ?? null;
  for (const side of ['left', 'right'] as const) {
    // 캐릭터가 +Z를 볼 때 왼팔은 +X 쪽으로 뻗는다.
    const ideal = new THREE.Vector3(side === 'left' ? 1 : -1, 0, 0);
    const pairs: [VRMHumanBoneName, VRMHumanBoneName][] = [
      [`${side}UpperArm`, `${side}LowerArm`],
      [`${side}LowerArm`, `${side}Hand`],
    ];
    for (const [a, b] of pairs) {
      const pa = world(a);
      const pb = world(b);
      if (!pa || !pb) continue;
      const dir = pb.sub(pa).normalize();
      if (dir.angleTo(ideal) < THREE.MathUtils.degToRad(8)) continue;
      out.set(a, new THREE.Quaternion().setFromUnitVectors(dir, ideal));
    }
    const lower = out.get(`${side}LowerArm`);
    if (lower) out.set(`${side}Hand`, lower.clone());
  }
  return out;
}

async function readSource(source: string | Blob | ArrayBuffer, onProgress?: (p: number) => void): Promise<ArrayBuffer> {
  if (source instanceof ArrayBuffer) return source;
  if (source instanceof Blob) {
    onProgress?.(1);
    return source.arrayBuffer();
  }
  const res = await fetch(source);
  if (!res.ok) throw new Error(`캐릭터 파일을 받지 못했어요 (${res.status}).`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total || !onProgress) return res.arrayBuffer();
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out.buffer;
}

// ---------- .glb 안 들여다보기 ----------

interface GlbParts {
  json: Record<string, any>;
  bin: Uint8Array | null;
}

function readGlb(buffer: ArrayBuffer): GlbParts {
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('.vrm 또는 .glb 파일이 아니에요.');
  let off = 12;
  let json: Record<string, any> | null = null;
  let bin: Uint8Array | null = null;
  while (off < buffer.byteLength) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    const data = new Uint8Array(buffer, off + 8, len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  if (!json) throw new Error('모델 파일 안의 정보(JSON)를 찾지 못했어요.');
  return { json, bin };
}

function writeGlb({ json, bin }: GlbParts): ArrayBuffer {
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = Math.ceil(enc.length / 4) * 4;
  const binLen = bin ? Math.ceil(bin.length / 4) * 4 : 0;
  const total = 12 + 8 + jsonLen + (bin ? 8 + binLen : 0);
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  u8.set(enc, 20);
  u8.fill(0x20, 20 + enc.length, 20 + jsonLen);
  if (bin) {
    const o = 20 + jsonLen;
    dv.setUint32(o, binLen, true);
    dv.setUint32(o + 4, 0x004e4942, true);
    u8.set(bin, o + 8);
  }
  return out;
}

function isVrmGlb(buffer: ArrayBuffer): boolean {
  const { json } = readGlb(buffer);
  return !!(json.extensions?.VRMC_vrm || json.extensions?.VRM);
}

/**
 * 사람 뼈대가 있는 일반 .glb(Meshy·Tripo·Mixamo 등)에 VRM 정보를 붙인다.
 * - 뼈 이름으로 사람 뼈를 짝짓는다.
 * - 모든 재질에 MToon(애니풍 2단 그림자 + 얇은 외곽선)을 붙인다.
 * 파일 자체는 바꾸지 않고 메모리에서만 바꾼다.
 */
export function convertGlbToVrm(buffer: ArrayBuffer, label: string): ArrayBuffer {
  const parts = readGlb(buffer);
  const json = parts.json;
  const nodes: { name?: string }[] = json.nodes ?? [];
  const jointSet = new Set<number>();
  for (const skin of json.skins ?? []) for (const j of skin.joints ?? []) jointSet.add(j);
  if (!jointSet.size) throw new Error('이 .glb에는 뼈대(리깅)가 없어요. 걷게 하려면 리깅한 파일이 필요해요.');

  const names = [...jointSet].map((i) => nodes[i]?.name ?? '').filter(Boolean);
  const map = guessHumanBoneMap(names);
  const missing = REQUIRED_HUMAN_BONES.filter((b) => !map[b]);
  if (missing.length) {
    throw new Error(`이 모델에서 사람 뼈를 다 찾지 못했어요 (없는 뼈: ${missing.join(', ')}).`);
  }
  const indexOf = new Map<string, number>();
  for (const i of jointSet) if (nodes[i]?.name) indexOf.set(nodes[i].name!, i);
  const humanBones: Record<string, { node: number }> = {};
  for (const [bone, name] of Object.entries(map)) humanBones[bone] = { node: indexOf.get(name!)! };

  json.extensions ??= {};
  json.extensions.VRMC_vrm = {
    specVersion: '1.0',
    meta: {
      name: label.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, ''),
      version: '1',
      authors: ['unknown'],
      licenseUrl: 'https://vrm.dev/licenses/1.0/',
      avatarPermission: 'onlyAuthor',
      commercialUsage: 'personalNonProfit',
      allowExcessivelyViolentUsage: false,
      allowExcessivelySexualUsage: false,
      allowPoliticalOrReligiousUsage: false,
      allowAntisocialOrHateUsage: false,
      creditNotation: 'required',
      allowRedistribution: false,
      modification: 'prohibited',
    },
    humanoid: { humanBones },
  };

  for (const mat of json.materials ?? []) {
    const pbr = mat.pbrMetallicRoughness ?? {};
    const base: number[] = pbr.baseColorFactor ?? [1, 1, 1, 1];
    mat.extensions ??= {};
    mat.extensions.VRMC_materials_mtoon = {
      specVersion: '1.0',
      transparentWithZWrite: false,
      renderQueueOffsetNumber: 0,
      shadeColorFactor: [base[0] * 0.72, base[1] * 0.66, base[2] * 0.74],
      ...(pbr.baseColorTexture ? { shadeMultiplyTexture: { index: pbr.baseColorTexture.index, texCoord: pbr.baseColorTexture.texCoord ?? 0 } } : {}),
      shadingShiftFactor: -0.1,
      shadingToonyFactor: 0.92,
      giEqualizationFactor: 0.9,
      matcapFactor: [0, 0, 0],
      parametricRimColorFactor: [0.25, 0.25, 0.3],
      parametricRimFresnelPowerFactor: 4,
      parametricRimLiftFactor: 0,
      rimLightingMixFactor: 1,
      outlineWidthMode: 'worldCoordinates',
      outlineWidthFactor: 0.0025,
      outlineColorFactor: [0.16, 0.12, 0.13],
      outlineLightingMixFactor: 1,
    };
  }
  json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), 'VRMC_vrm', 'VRMC_materials_mtoon'])];
  return writeGlb(parts);
}
