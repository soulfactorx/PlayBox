// 내가 넣는 소품(.glb): 폰에서 파일을 고르면 저장소에 보관하고, 고른 뼈(머리·가슴 등)에 붙여 .vrm에 함께 넣는다.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { storeGet, storeSet, storeDel } from '@playbox/core';
import type { CustomPartSpec } from './avatar/spec';
import type { Skeleton } from './avatar/skeleton';
import type { ExtraMesh } from './avatar/vrm-writer';

/** 소품 하나를 읽어 둔 것 (모양은 소품 자신의 좌표, 크기 1 기준) */
interface Parsed {
  pieces: { positions: Float32Array; normals: Float32Array; uvs?: Float32Array; indices: Uint32Array; color: string; image?: { bytes: Uint8Array; mime: 'image/png' } }[];
  /** 가장 긴 변 (m) */
  size: number;
  triangles: number;
}

const cache = new Map<string, Promise<Parsed>>();
const MAX_TRIS = 60000;

export async function importPart(file: File): Promise<{ spec: CustomPartSpec; triangles: number }> {
  if (file.size > 25 * 1024 * 1024) throw new Error('파일이 너무 커요 (25MB까지).');
  const bytes = await file.arrayBuffer();
  const parsed = await parse(bytes);
  if (parsed.triangles > MAX_TRIS) throw new Error(`모양이 너무 복잡해요 (삼각형 ${parsed.triangles.toLocaleString()}개, ${MAX_TRIS.toLocaleString()}개까지).`);
  const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await storeSet(`part:${id}`, bytes);
  cache.set(id, Promise.resolve(parsed));
  const name = file.name.replace(/\.(glb|gltf)$/i, '').slice(0, 24) || '소품';
  // 처음 크기: 머리에 붙일 만한 0.18m 정도로
  const scale = parsed.size > 0 ? 0.18 / parsed.size : 1;
  return { spec: { id, name, bone: 'head', offset: [0, 0.12, 0], rotation: [0, 0, 0], scale: Number(scale.toPrecision(3)) }, triangles: parsed.triangles };
}

export async function removePart(id: string): Promise<void> {
  cache.delete(id);
  await storeDel(`part:${id}`).catch(() => undefined);
}

function load(id: string): Promise<Parsed> {
  let p = cache.get(id);
  if (!p) {
    p = storeGet<ArrayBuffer>(`part:${id}`).then((b) => {
      if (!b) throw new Error('저장된 소품 파일이 없어요.');
      return parse(b);
    });
    cache.set(id, p);
  }
  return p;
}

async function parse(bytes: ArrayBuffer): Promise<Parsed> {
  const gltf = await new GLTFLoader().parseAsync(bytes, '');
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  const sz = box.getSize(new THREE.Vector3());
  const pieces: Parsed['pieces'] = [];
  let triangles = 0;
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  for (const mesh of meshes) {
    const g = mesh.geometry.index ? mesh.geometry : mesh.geometry.toNonIndexed();
    const pos = g.getAttribute('position');
    if (!pos) continue;
    const nrm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const n = pos.count;
    const m = mesh.matrixWorld;
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const P = new Float32Array(n * 3);
    const N = new Float32Array(n * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m).sub(center);
      P.set([v.x, v.y, v.z], i * 3);
      if (nrm) {
        v.fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize();
        N.set([v.x, v.y, v.z], i * 3);
      }
    }
    const idx = g.index ? Uint32Array.from(g.index.array as ArrayLike<number>) : Uint32Array.from({ length: n }, (_, i) => i);
    triangles += idx.length / 3;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const color = mat?.color ? `#${mat.color.getHexString(THREE.SRGBColorSpace)}` : '#cccccc';
    let image: Parsed['pieces'][number]['image'];
    if (mat?.map?.image && uv) image = await imageToPng(mat.map.image as CanvasImageSource & { width: number; height: number });
    pieces.push({
      positions: P,
      normals: nrm ? N : computeNormals(P, idx),
      uvs: uv ? Float32Array.from({ length: n * 2 }, (_, k) => (k % 2 ? uv.getY(k >> 1) : uv.getX(k >> 1))) : undefined,
      indices: idx,
      color: image ? '#ffffff' : color,
      image,
    });
  }
  return { pieces, size: Math.max(sz.x, sz.y, sz.z), triangles };
}

function computeNormals(P: Float32Array, idx: Uint32Array): Float32Array {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g.getAttribute('normal').array as Float32Array;
}

async function imageToPng(img: CanvasImageSource & { width: number; height: number }): Promise<{ bytes: Uint8Array; mime: 'image/png' } | undefined> {
  try {
    const s = Math.min(1, 1024 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * s));
    c.height = Math.max(1, Math.round(img.height * s));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    if (!blob) return undefined;
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png' };
  } catch {
    return undefined;
  }
}

/** 설정에 맞춰 소품을 뼈 위치에 놓은 메시들 (.vrm에 넣을 것). 불러오지 못한 소품은 빼고 이름을 알려 준다. */
export async function customExtras(parts: CustomPartSpec[], sk: Skeleton): Promise<{ extras: ExtraMesh[]; failed: string[] }> {
  return placeParts(parts, (b) => sk.pos[b]);
}

/** base(뼈) 기준 위치에 소품을 놓는다. 바깥 .vrm에서는 뼈 기준 (0,0,0)으로 넣어 뼈의 자식 노드로 붙인다. */
export async function placeParts(
  parts: CustomPartSpec[],
  basePos: (bone: CustomPartSpec['bone']) => [number, number, number],
  flipZ = false,
): Promise<{ extras: ExtraMesh[]; failed: string[] }> {
  const extras: ExtraMesh[] = [];
  const failed: string[] = [];
  for (const p of parts) {
    let parsed: Parsed;
    try {
      parsed = await load(p.id);
    } catch {
      failed.push(p.name);
      continue;
    }
    const base = basePos(p.bone);
    const f = flipZ ? -1 : 1;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(base[0] + p.offset[0] * f, base[1] + p.offset[1], base[2] + p.offset[2] * f),
      new THREE.Quaternion()
        .setFromAxisAngle(new THREE.Vector3(0, 1, 0), flipZ ? Math.PI : 0)
        .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rotation.map((d) => (d * Math.PI) / 180) as [number, number, number])))),
      new THREE.Vector3(p.scale, p.scale, p.scale),
    );
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const v = new THREE.Vector3();
    parsed.pieces.forEach((pc, i) => {
      const P = new Float32Array(pc.positions.length);
      const N = new Float32Array(pc.normals.length);
      for (let k = 0; k < pc.positions.length; k += 3) {
        v.set(pc.positions[k], pc.positions[k + 1], pc.positions[k + 2]).applyMatrix4(m);
        P.set([v.x, v.y, v.z], k);
        v.set(pc.normals[k], pc.normals[k + 1], pc.normals[k + 2]).applyMatrix3(nm).normalize();
        N.set([v.x, v.y, v.z], k);
      }
      extras.push({ name: `${p.name}_${i}`, bone: p.bone, positions: P, normals: N, uvs: pc.uvs, indices: pc.indices, color: pc.color, image: pc.image });
    });
  }
  return { extras, failed };
}
