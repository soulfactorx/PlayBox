// .vrm 파일 열기.
// - 공방에서 만든 파일: 안에 넣어 둔 설정을 꺼내 그대로 이어 꾸민다.
// - 다른 곳에서 만든 파일(VRoid 등): 원본은 그대로 두고, 재질 색 덧입히기와 소품 붙이기만 한다.
//   VRM 안의 이용 조건에서 수정을 막아 둔 파일은 보기와 게임에서 쓰기만 된다.
import { storeGet, storeSet } from '@playbox/core';
import { BinAppender, readGlb, writeGlb } from './avatar/glb';
import { defaultSpec, normalizeSpec, type AvatarSpec, type CustomPartSpec } from './avatar/spec';
import { hexToRgb, toLinear } from './avatar/materials';
import { placeParts } from './custom';

export interface VrmInfo {
  title: string;
  authors: string;
  /** '0' = VRM 0.x, '1' = VRM 1.0 */
  version: '0' | '1';
  canModify: boolean;
  license: string;
  materials: { index: number; name: string }[];
}

const cache = new Map<string, Promise<ArrayBuffer>>();

export function loadBaseBytes(vrmId: string): Promise<ArrayBuffer> {
  let p = cache.get(vrmId);
  if (!p) {
    p = storeGet<ArrayBuffer>(`vrm:${vrmId}`).then((b) => {
      if (!b) throw new Error('이 캐릭터의 원본 .vrm 파일이 이 폰에 없어요.');
      return b;
    });
    cache.set(vrmId, p);
  }
  return p;
}

export function inspectVrm(bytes: ArrayBuffer): VrmInfo {
  const { json } = readGlb(bytes);
  const v1 = json.extensions?.VRMC_vrm;
  const v0 = json.extensions?.VRM;
  if (!v1 && !v0) throw new Error('VRM 정보가 없는 파일이에요. .vrm 파일을 골라 주세요.');
  const materials = (json.materials ?? []).map((m: any, i: number) => ({ index: i, name: String(m.name ?? `재질 ${i + 1}`) }));
  if (v1) {
    const meta = v1.meta ?? {};
    const mod = meta.modification ?? 'prohibited';
    return {
      title: meta.name ?? '이름 없음',
      authors: (meta.authors ?? []).join(', '),
      version: '1',
      canModify: mod !== 'prohibited',
      license: `${meta.licenseUrl ?? ''}${mod === 'prohibited' ? ' (수정 금지)' : ''}`,
      materials,
    };
  }
  const meta = v0.meta ?? {};
  const lic = String(meta.licenseName ?? 'Other');
  return {
    title: meta.title ?? '이름 없음',
    authors: meta.author ?? '',
    version: '0',
    canModify: !/_ND$/.test(lic),
    license: lic + (meta.otherPermissionUrl ? ` ${meta.otherPermissionUrl}` : ''),
    materials,
  };
}

export type Opened = { kind: 'workshop'; spec: AvatarSpec; missingParts: string[] } | { kind: 'external'; spec: AvatarSpec; info: VrmInfo };

export async function openVrmFile(file: File, knownPart: (id: string) => Promise<boolean>): Promise<Opened> {
  if (file.size > 60 * 1024 * 1024) throw new Error('파일이 너무 커요 (60MB까지).');
  const bytes = await file.arrayBuffer();
  const { json } = readGlb(bytes);
  const saved = json.asset?.extras?.playboxWorkshop;
  if (saved && !saved.base) {
    const spec = normalizeSpec(saved);
    const missingParts: string[] = [];
    for (const p of spec.custom) if (!(await knownPart(p.id))) missingParts.push(p.name);
    spec.custom = spec.custom.filter((p) => !missingParts.includes(p.name));
    return { kind: 'workshop', spec, missingParts };
  }
  const info = inspectVrm(bytes);
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await storeSet(`vrm:${id}`, bytes);
  cache.set(id, Promise.resolve(bytes));
  const spec = defaultSpec();
  spec.name = String(info.title || file.name.replace(/\.vrm$/i, '')).slice(0, 30);
  spec.base = { vrmId: id, tints: {} };
  return { kind: 'external', spec, info };
}

const HUMAN_FALLBACK: Record<CustomPartSpec['bone'], string[]> = {
  head: ['head'],
  upperChest: ['upperChest', 'chest', 'spine'],
  hips: ['hips'],
  leftHand: ['leftHand'],
  rightHand: ['rightHand'],
};

/** 원본 .vrm에 색 덧입히기와 소품을 적용한 새 파일 */
export async function buildExternal(spec: AvatarSpec): Promise<{ bytes: ArrayBuffer; info: VrmInfo; failed: string[] }> {
  const base = spec.base!;
  const orig = await loadBaseBytes(base.vrmId);
  const info = inspectVrm(orig);
  if (!info.canModify || (!Object.keys(base.tints).length && !spec.custom.length)) return { bytes: orig, info, failed: [] };
  const glb = readGlb(orig);
  const json = glb.json;
  // 색 덧입히기
  for (const [k, hex] of Object.entries(base.tints)) {
    const m = json.materials?.[Number(k)];
    if (!m) continue;
    const srgb = hexToRgb(hex);
    const lin = srgb.map(toLinear);
    const mulArr = (a: number[] | undefined, t: number[]) => (a ?? [1, 1, 1, 1]).map((x, i) => (i < 3 ? x * t[i] : x));
    m.pbrMetallicRoughness ??= {};
    m.pbrMetallicRoughness.baseColorFactor = mulArr(m.pbrMetallicRoughness.baseColorFactor, lin);
    const mt = m.extensions?.VRMC_materials_mtoon;
    if (mt?.shadeColorFactor) mt.shadeColorFactor = mulArr(mt.shadeColorFactor, lin).slice(0, 3);
    if (info.version === '0') {
      const mp = (json.extensions.VRM.materialProperties ?? []).find((p: any) => p.name === m.name);
      if (mp?.vectorProperties) {
        // VRM 0.x의 색은 sRGB 값으로 들어 있다
        if (mp.vectorProperties._Color) mp.vectorProperties._Color = mulArr(mp.vectorProperties._Color, srgb);
        if (mp.vectorProperties._ShadeColor) mp.vectorProperties._ShadeColor = mulArr(mp.vectorProperties._ShadeColor, srgb);
      }
    }
  }
  // 소품: 그 뼈 노드의 자식으로 붙인다
  const boneNode = (b: CustomPartSpec['bone']): number | undefined => {
    for (const name of HUMAN_FALLBACK[b]) {
      if (info.version === '1') {
        const n = json.extensions.VRMC_vrm.humanoid?.humanBones?.[name]?.node;
        if (n !== undefined) return n;
      } else {
        const hb = (json.extensions.VRM.humanoid?.humanBones ?? []).find((x: any) => x.bone === name);
        if (hb?.node !== undefined) return hb.node;
      }
    }
    return undefined;
  };
  const { extras, failed } = await placeParts(spec.custom, () => [0, 0, 0], info.version === '0');
  if (extras.length) {
    const app = new BinAppender(glb);
    json.meshes ??= [];
    json.materials ??= [];
    json.textures ??= [];
    json.images ??= [];
    json.samplers ??= [];
    for (const ex of extras) {
      const node = boneNode(ex.bone as CustomPartSpec["bone"]);
      if (node === undefined) continue;
      const attributes: Record<string, number> = {
        POSITION: app.accessor(ex.positions, 'VEC3', 34962, true),
        NORMAL: app.accessor(ex.normals, 'VEC3', 34962),
      };
      if (ex.uvs) attributes.TEXCOORD_0 = app.accessor(ex.uvs, 'VEC2', 34962);
      const lin = hexToRgb(ex.color).map(toLinear);
      const mat: Record<string, any> = {
        name: ex.name,
        pbrMetallicRoughness: { baseColorFactor: [...lin, 1], metallicFactor: 0, roughnessFactor: 1 },
        doubleSided: true,
      };
      if (ex.image && ex.uvs) {
        json.images.push({ bufferView: app.view(ex.image.bytes), mimeType: ex.image.mime });
        if (!json.samplers.length) json.samplers.push({ magFilter: 9729, minFilter: 9987 });
        json.textures.push({ source: json.images.length - 1, sampler: 0 });
        mat.pbrMetallicRoughness.baseColorTexture = { index: json.textures.length - 1 };
        mat.alphaMode = 'MASK';
        mat.alphaCutoff = 0.5;
      }
      json.materials.push(mat);
      const idx = ex.positions.length / 3 > 65535 ? ex.indices : Uint16Array.from(ex.indices);
      json.meshes.push({ name: ex.name, primitives: [{ attributes, indices: app.accessor(idx, 'SCALAR', 34963), material: json.materials.length - 1 }] });
      json.nodes.push({ name: ex.name, mesh: json.meshes.length - 1 });
      const parent = json.nodes[node];
      parent.children = [...(parent.children ?? []), json.nodes.length - 1];
    }
    app.finish();
    for (const k of ['textures', 'images', 'samplers'] as const) if (!json[k].length) delete json[k];
  }
  return { bytes: writeGlb(glb), info, failed };
}
