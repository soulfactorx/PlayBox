// 만든 캐릭터를 VRM 1.0 파일(.vrm = glTF 바이너리 + VRM 확장)로 쓴다.
// 뼈는 처음 자세에서 회전이 없고(T자), 위치만 있다. 그래서 역바인드 행렬은 위치를 빼 주는 이동 행렬이다.
import { BONE_NAMES, BONE_PARENT, type BoneName } from './skeleton';
import type { AvatarModel } from './model';
import type { TexImage } from './texture';
import { autoShade, darken, hexToRgb, toLinear, DEFAULT_OUTLINE } from './materials';

export interface ExtraImage {
  /** PNG 또는 JPEG 바이트 */
  bytes: Uint8Array;
  mime: 'image/png' | 'image/jpeg';
}

/** 사용자가 넣은 소품처럼 바깥에서 온 메시 (텍스처가 있을 수 있음) */
export interface ExtraMesh {
  name: string;
  bone: BoneName;
  positions: Float32Array;
  normals: Float32Array;
  uvs?: Float32Array;
  indices: Uint32Array;
  color: string;
  image?: ExtraImage;
}

export interface WriteOptions {
  extras?: ExtraMesh[];
  /** 만든 사람 이름 (파일 정보) */
  author?: string;
}

const lin = (hex: string): [number, number, number] => hexToRgb(hex).map(toLinear) as [number, number, number];

export function writeVrm(model: AvatarModel, opts: WriteOptions = {}): ArrayBuffer {
  const chunks: Uint8Array[] = [];
  let byteLen = 0;
  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  const pushView = (data: ArrayBufferView, target?: number): number => {
    const pad = (4 - (byteLen % 4)) % 4;
    if (pad) {
      chunks.push(new Uint8Array(pad));
      byteLen += pad;
    }
    const u8 = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    chunks.push(u8.slice());
    bufferViews.push({ buffer: 0, byteOffset: byteLen, byteLength: u8.byteLength, ...(target ? { target } : {}) });
    byteLen += u8.byteLength;
    return bufferViews.length - 1;
  };
  const accessor = (data: Float32Array | Uint16Array | Uint32Array, type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4', target?: number, minmax = false): number => {
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const componentType = data instanceof Float32Array ? 5126 : data instanceof Uint16Array ? 5123 : 5125;
    const acc: Record<string, unknown> = { bufferView: pushView(data, target), componentType, count: data.length / comps, type };
    if (minmax) {
      const min = new Array(comps).fill(Infinity), max = new Array(comps).fill(-Infinity);
      for (let i = 0; i < data.length; i++) {
        const k = i % comps;
        if (data[i] < min[k]) min[k] = data[i];
        if (data[i] > max[k]) max[k] = data[i];
      }
      acc.min = min;
      acc.max = max;
    }
    accessors.push(acc);
    return accessors.length - 1;
  };

  /** 표정처럼 일부 점만 움직이는 값: 움직이는 점만 적어 파일을 줄인다 */
  const sparse = (data: Float32Array): number => {
    const n = data.length / 3;
    const at: number[] = [];
    for (let i = 0; i < n; i++) if (data[i * 3] || data[i * 3 + 1] || data[i * 3 + 2]) at.push(i);
    if (!at.length || at.length > n * 0.6) return accessor(data, 'VEC3', 34962, true);
    const idx = n > 65535 ? new Uint32Array(at) : new Uint16Array(at);
    const val = new Float32Array(at.length * 3);
    at.forEach((v, i) => val.set(data.subarray(v * 3, v * 3 + 3), i * 3));
    const min = [0, 0, 0], max = [0, 0, 0];
    for (let i = 0; i < val.length; i++) {
      min[i % 3] = Math.min(min[i % 3], val[i]);
      max[i % 3] = Math.max(max[i % 3], val[i]);
    }
    accessors.push({
      componentType: 5126, count: n, type: 'VEC3', min, max,
      sparse: {
        count: at.length,
        indices: { bufferView: pushView(idx), componentType: idx instanceof Uint32Array ? 5125 : 5123 },
        values: { bufferView: pushView(val) },
      },
    });
    return accessors.length - 1;
  };

  // ---------- 뼈 노드 ----------
  const sk = model.skeleton;
  const nodes: Record<string, unknown>[] = [];
  const boneNode = new Map<BoneName, number>();
  for (const b of BONE_NAMES) {
    const p = sk.pos[b];
    const parent = BONE_PARENT[b];
    const pp = parent ? sk.pos[parent] : [0, 0, 0];
    boneNode.set(b, nodes.length);
    nodes.push({ name: b, translation: [p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]] });
  }
  for (const b of BONE_NAMES) {
    const kids = BONE_NAMES.filter((c) => BONE_PARENT[c] === b).map((c) => boneNode.get(c)!);
    if (kids.length) nodes[boneNode.get(b)!].children = kids;
  }
  // 흔들리는 뼈 (사람 뼈대가 아닌 추가 뼈)
  const rig = model.rig;
  const nodeOf = new Map<string, number>(BONE_NAMES.map((b) => [b, boneNode.get(b)!]));
  for (const e of rig.extra) {
    const pp = rig.pos(e.parent);
    const n = nodes.length;
    nodes.push({ name: e.name, translation: [e.pos[0] - pp[0], e.pos[1] - pp[1], e.pos[2] - pp[2]] });
    nodeOf.set(e.name, n);
    const parent = nodes[nodeOf.get(e.parent)!];
    parent.children = [...((parent.children as number[] | undefined) ?? []), n];
  }
  const jointNames = [...BONE_NAMES, ...rig.extra.map((e) => e.name)];
  const joints = jointNames.map((b) => nodeOf.get(b)!);
  const ibm = new Float32Array(16 * jointNames.length);
  jointNames.forEach((b, i) => {
    const p = rig.pos(b);
    ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1], i * 16);
  });
  const skins = [{ joints, inverseBindMatrices: accessor(ibm, 'MAT4'), skeleton: boneNode.get('hips') }];

  // ---------- 재질 ----------
  const materials: Record<string, unknown>[] = [];
  const matIndex = new Map<string, number>();
  const textures: Record<string, unknown>[] = [];
  const images: Record<string, unknown>[] = [];
  const mtoon = (_color: string, shade: string, outline: number, outlineColor: string, flat: boolean, rim = 1, shift = 0) => ({
    specVersion: '1.0',
    transparentWithZWrite: false,
    renderQueueOffsetNumber: 0,
    shadeColorFactor: lin(shade),
    // 애니풍: 그늘 경계는 또렷하되 살짝 부드럽게, 가장자리에 은은한 테두리 빛(림 라이트)
    shadingShiftFactor: flat ? 0 : -0.06 - shift,
    shadingToonyFactor: flat ? 1 : 0.92,
    giEqualizationFactor: 0.9,
    matcapFactor: [0, 0, 0],
    parametricRimColorFactor: flat ? [0, 0, 0] : [0.13 * rim, 0.12 * rim, 0.16 * rim],
    rimLightingMixFactor: 0.6,
    parametricRimFresnelPowerFactor: 4.5,
    parametricRimLiftFactor: 0,
    outlineWidthMode: outline > 0 ? 'worldCoordinates' : 'none',
    outlineWidthFactor: outline,
    outlineColorFactor: lin(outlineColor),
    outlineLightingMixFactor: 1,
    uvAnimationScrollXSpeedFactor: 0,
    uvAnimationScrollYSpeedFactor: 0,
    uvAnimationRotationSpeedFactor: 0,
  });
  const texOf = new Map<string, number>();
  const texture = (t: TexImage): number => {
    let i = texOf.get(t.key);
    if (i === undefined) {
      images.push({ bufferView: pushView(t.bytes), mimeType: 'image/png' });
      i = textures.push({ source: images.length - 1, sampler: t.clamp ? 1 : 0 }) - 1;
      texOf.set(t.key, i);
    }
    return i;
  };
  const used = new Set(model.meshes.filter((m) => m.triCount).map((m) => m.material));
  for (const [key, def] of Object.entries(model.materials)) {
    if (!used.has(key)) continue;
    const map = def.tex ? { index: texture(def.tex) } : null;
    const outline = def.outline ?? DEFAULT_OUTLINE;
    matIndex.set(key, materials.length);
    materials.push({
      name: key,
      pbrMetallicRoughness: { baseColorFactor: [...lin(def.color), 1], metallicFactor: 0, roughnessFactor: 1, ...(map ? { baseColorTexture: map } : {}) },
      doubleSided: !!def.doubleSided,
      alphaMode: 'OPAQUE',
      extensions: {
        VRMC_materials_mtoon: {
          ...mtoon(def.color, def.flat ? def.color : (def.shade ?? autoShade(def.color)), outline, def.outlineColor ?? darken(def.color, 0.65), !!def.flat, def.rim ?? 1, def.shadeShift ?? 0),
          ...(map ? { shadeMultiplyTexture: map } : {}),
        },
      },
    });
  }

  // ---------- 메시 ----------
  const meshes: Record<string, unknown>[] = [];
  const meshNodes: number[] = [];
  const expressionBinds: Record<string, { node: number; index: number; weight: number }[]> = { blink: [], blinkLeft: [], blinkRight: [], happy: [], angry: [], sad: [], surprised: [], aa: [], ih: [], ou: [], ee: [], oh: [] };
  for (const m of model.meshes) {
    if (!m.triCount) continue;
    const n = m.count;
    const pos = new Float32Array(m.pos);
    const nrm = new Float32Array(m.nrm.length === m.pos.length ? m.nrm : new Array(m.pos.length).fill(0));
    const jn = new Uint16Array(m.joints);
    const wt = new Float32Array(m.weights);
    const idx = n > 65535 ? new Uint32Array(m.idx) : new Uint16Array(m.idx);
    const attributes = {
      POSITION: accessor(pos, 'VEC3', 34962, true),
      NORMAL: accessor(nrm, 'VEC3', 34962),
      JOINTS_0: accessor(jn, 'VEC4', 34962),
      WEIGHTS_0: accessor(wt, 'VEC4', 34962),
      ...(model.materials[m.material]?.tex ? { TEXCOORD_0: accessor(new Float32Array(m.uv), 'VEC2', 34962) } : {}),
    };
    const morphs = m.morphs();
    const prim: Record<string, unknown> = { attributes, indices: accessor(idx, 'SCALAR', 34963), material: matIndex.get(m.material) ?? 0, mode: 4 };
    if (morphs.length) prim.targets = morphs.map((mo) => ({ POSITION: sparse(mo.delta) }));
    const mesh: Record<string, unknown> = { name: m.name, primitives: [prim] };
    if (morphs.length) {
      mesh.weights = morphs.map(() => 0);
      mesh.extras = { targetNames: morphs.map((mo) => mo.name) };
    }
    meshes.push(mesh);
    const node = nodes.length;
    nodes.push({ name: m.name, mesh: meshes.length - 1, skin: 0 });
    meshNodes.push(node);
    morphs.forEach((mo, i) => expressionBinds[mo.name]?.push({ node, index: i, weight: 1 }));
  }

  // ---------- 바깥 소품 ----------
  for (const ex of opts.extras ?? []) {
    const n = ex.positions.length / 3;
    const bi = BONE_NAMES.indexOf(ex.bone);
    const jn = new Uint16Array(n * 4);
    const wt = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      jn[i * 4] = bi;
      wt[i * 4] = 1;
    }
    const attributes: Record<string, number> = {
      POSITION: accessor(ex.positions, 'VEC3', 34962, true),
      NORMAL: accessor(ex.normals, 'VEC3', 34962),
      JOINTS_0: accessor(jn, 'VEC4', 34962),
      WEIGHTS_0: accessor(wt, 'VEC4', 34962),
    };
    if (ex.uvs) attributes.TEXCOORD_0 = accessor(ex.uvs, 'VEC2', 34962);
    const mat: Record<string, unknown> = {
      name: ex.name,
      pbrMetallicRoughness: { baseColorFactor: [...lin(ex.color), 1], metallicFactor: 0, roughnessFactor: 1 },
      alphaMode: ex.image ? 'MASK' : 'OPAQUE',
      ...(ex.image ? { alphaCutoff: 0.5 } : {}),
      doubleSided: true,
      extensions: { VRMC_materials_mtoon: mtoon(ex.color, autoShade(ex.color), 0.0012, darken(ex.color, 0.65), false) },
    };
    if (ex.image && ex.uvs) {
      images.push({ bufferView: pushView(ex.image.bytes), mimeType: ex.image.mime });
      textures.push({ source: images.length - 1, sampler: 0 });
      const tex = { index: textures.length - 1 };
      (mat.pbrMetallicRoughness as Record<string, unknown>).baseColorTexture = tex;
      (mat.extensions as { VRMC_materials_mtoon: Record<string, unknown> }).VRMC_materials_mtoon.shadeMultiplyTexture = tex;
    }
    materials.push(mat);
    const idx = n > 65535 ? new Uint32Array(ex.indices) : new Uint16Array(ex.indices);
    meshes.push({ name: ex.name, primitives: [{ attributes, indices: accessor(idx, 'SCALAR', 34963), material: materials.length - 1, mode: 4 }] });
    nodes.push({ name: ex.name, mesh: meshes.length - 1, skin: 0 });
    meshNodes.push(nodes.length - 1);
  }

  // ---------- VRM 정보 ----------
  const humanBones: Record<string, { node: number }> = {};
  for (const b of BONE_NAMES) humanBones[b] = { node: boneNode.get(b)! };
  for (const f of rig.fingers) humanBones[f] = { node: nodeOf.get(f)! };
  const preset: Record<string, unknown> = {};
  for (const [k, binds] of Object.entries(expressionBinds)) {
    if (binds.length) preset[k] = { morphTargetBinds: binds, isBinary: false, overrideBlink: k.startsWith('blink') || k.length === 2 ? 'none' : 'block', overrideLookAt: 'none', overrideMouth: 'none' };
  }
  const vrm = {
    specVersion: '1.0',
    meta: {
      name: model.spec.name || 'PlayBox 캐릭터',
      version: '1',
      authors: [opts.author || 'PlayBox 캐릭터 공방'],
      copyrightInformation: model.credit ?? '',
      licenseUrl: 'https://vrm.dev/licenses/1.0/',
      avatarPermission: 'onlyAuthor',
      allowExcessivelyViolentUsage: false,
      allowExcessivelySexualUsage: false,
      commercialUsage: 'personalNonProfit',
      allowPoliticalOrReligiousUsage: false,
      allowAntisocialOrHateUsage: false,
      creditNotation: model.credit ? 'required' : 'unnecessary',
      allowRedistribution: false,
      modification: 'allowModification',
      otherLicenseUrl: model.terms ?? '',
    },
    humanoid: { humanBones },
    firstPerson: { meshAnnotations: [] },
    expressions: { preset, custom: {} },
  };

  // 흔들림 설정 (VRMC_springBone)
  const groups = ['head', 'body', 'legs'] as const;
  const springExt = rig.springs.length
    ? {
        specVersion: '1.0',
        colliders: rig.colliders.map((c) => ({
          node: nodeOf.get(c.bone)!,
          shape: c.tail ? { capsule: { offset: c.offset, radius: c.radius, tail: c.tail } } : { sphere: { offset: c.offset, radius: c.radius } },
        })),
        colliderGroups: groups.map((g) => ({ name: g, colliders: rig.colliders.map((c, i) => (c.group === g ? i : -1)).filter((i) => i >= 0) })),
        springs: rig.springs.map((sp) => ({
          name: sp.name,
          // 엉덩이 기준으로 흔들림을 계산해, 달려서 생기는 이동 자체로는 머리가 뒤로 날리지 않게
          center: nodeOf.get('hips')!,
          joints: sp.joints.map((j) => ({ node: nodeOf.get(j)!, hitRadius: sp.hitRadius, stiffness: sp.stiffness, gravityPower: sp.gravity, gravityDir: [0, -1, 0], dragForce: sp.drag })),
          colliderGroups: sp.colliderGroups.map((g) => groups.indexOf(g)),
        })),
      }
    : null;

  const json: Record<string, unknown> = {
    // 공방에서 다시 열면 그대로 이어 꾸밀 수 있게 설정을 같이 넣어 둔다
    asset: { version: '2.0', generator: 'PlayBox 캐릭터 공방', extras: { playboxWorkshop: model.spec } },
    extensionsUsed: ['VRMC_vrm', 'VRMC_materials_mtoon', ...(springExt ? ['VRMC_springBone'] : [])],
    extensions: { VRMC_vrm: vrm, ...(springExt ? { VRMC_springBone: springExt } : {}) },
    scene: 0,
    scenes: [{ nodes: [boneNode.get('hips')!, ...meshNodes] }],
    nodes,
    meshes,
    skins,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: 0 }],
  };
  if (images.length) {
    json.images = images;
    json.textures = textures;
    json.samplers = [
      { magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 },
      { magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 },
    ];
  }

  // ---------- GLB로 묶기 ----------
  const binLen = Math.ceil(byteLen / 4) * 4;
  (json.buffers as { byteLength: number }[])[0].byteLength = binLen;
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = Math.ceil(jsonBytes.length / 4) * 4;
  const total = 12 + 8 + jsonLen + 8 + binLen;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  u8.set(jsonBytes, 20);
  u8.fill(0x20, 20 + jsonBytes.length, 20 + jsonLen);
  const b0 = 20 + jsonLen;
  dv.setUint32(b0, binLen, true);
  dv.setUint32(b0 + 4, 0x004e4942, true);
  let o = b0 + 8;
  for (const c of chunks) {
    u8.set(c, o);
    o += c.byteLength;
  }
  return out;
}
