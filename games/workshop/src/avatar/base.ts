// 기본 모델: 사람이 만든 애니풍 몸 하나 (tools/base-model 에서 만든 female.json + female.bin).
// 꼭짓점, 삼각형, 뼈 가중치, 모프(모양 바꾸기)가 들어 있다. 공방은 이 몸을 모프와 뼈 길이로 바꿔 쓴다.
import type { BoneName, Vec3 } from './skeleton';
import type { AnimeBody } from './animebody/gen';

export interface BaseMorph {
  idx: Uint32Array;
  delta: Float32Array;
}

export interface BaseCredit {
  title: string;
  author: string;
  license: string;
  licenseUrl: string;
  source: string;
  changes: string;
}

export interface BaseLandmarks {
  top: number;
  chin: Vec3;
  /** 왼쪽 눈 중심 (오른쪽은 x 반대) */
  eye: Vec3;
  noseTip: Vec3;
  mouth: Vec3;
  earRoot: Vec3;
  bust: Vec3;
  crotch: number;
}

export interface BaseData {
  count: number;
  pos: Float32Array;
  nrm: Float32Array;
  idx: Uint32Array;
  joints: Uint8Array;
  weights: Float32Array;
  bones: BoneName[];
  rest: Record<BoneName, { head: Vec3; tail: Vec3 }>;
  morphs: Map<string, BaseMorph>;
  landmarks: BaseLandmarks;
  credit: BaseCredit;
  /** 있으면 모프 대신 치수로 몸을 만든다 (사용자가 넣은 anime-body) */
  gen?: AnimeBody;
}

interface BufRec {
  offset: number;
  length: number;
  dtype: string;
  shape: number[];
}

interface BaseJson {
  format: string;
  bones: BoneName[];
  boneRest: Record<BoneName, { head: Vec3; tail: Vec3 }>;
  buffers: Record<string, BufRec>;
  morphs: Record<string, { index: BufRec; delta: BufRec }>;
  landmarks: BaseLandmarks;
  credit: BaseCredit;
}

function view(bin: ArrayBuffer, r: BufRec): Float32Array | Uint32Array | Uint8Array {
  const n = r.shape.reduce((a, b) => a * b, 1);
  // 4바이트 정렬이 보장되지만, 안전하게 복사해서 만든다
  const bytes = new Uint8Array(bin, r.offset, r.length).slice();
  switch (r.dtype) {
    case 'float32': return new Float32Array(bytes.buffer, 0, n);
    case 'uint32': return new Uint32Array(bytes.buffer, 0, n);
    case 'uint8': return new Uint8Array(bytes.buffer, 0, n);
    default: throw new Error(`기본 모델 형식을 읽을 수 없어요 (${r.dtype})`);
  }
}

export function parseBase(json: unknown, bin: ArrayBuffer): BaseData {
  const j = json as BaseJson;
  if (j.format !== 'playbox-base') throw new Error('기본 모델 파일이 아니에요');
  const pos = view(bin, j.buffers.position) as Float32Array;
  const morphs = new Map<string, BaseMorph>();
  for (const [k, m] of Object.entries(j.morphs)) morphs.set(k, { idx: view(bin, m.index) as Uint32Array, delta: view(bin, m.delta) as Float32Array });
  return {
    count: pos.length / 3,
    pos,
    nrm: view(bin, j.buffers.normal) as Float32Array,
    idx: view(bin, j.buffers.index) as Uint32Array,
    joints: view(bin, j.buffers.joints) as Uint8Array,
    weights: view(bin, j.buffers.weights) as Float32Array,
    bones: j.bones,
    rest: j.boneRest,
    morphs,
    landmarks: j.landmarks,
    credit: j.credit,
  };
}

let current: BaseData | null = null;
let anime: BaseData | null = null;

/** 사용자가 넣은 anime-body 몸 (없으면 null) */
export function setAnimeBase(b: BaseData | null): void {
  anime = b;
}

export function hasAnimeBase(): boolean {
  return !!anime;
}

/** 이 캐릭터가 쓸 몸. anime-body로 만든 캐릭터라도 이 폰에 파일이 없으면 기본 몸으로 보여 준다. */
export function baseFor(kind: string | undefined): BaseData | null {
  return kind === 'anime' && anime ? anime : current;
}


export function setBase(b: BaseData | null): void {
  current = b;
}

export function getBase(): BaseData | null {
  return current;
}

/** 브라우저에서 읽기. url은 확장자 없이 (예: './assets/base/female') */
export async function loadBase(url: string): Promise<BaseData> {
  const [j, b] = await Promise.all([
    fetch(`${url}.json`).then((r) => {
      if (!r.ok) throw new Error(`기본 모델을 받지 못했어요 (${r.status})`);
      return r.json();
    }),
    fetch(`${url}.bin`).then((r) => {
      if (!r.ok) throw new Error(`기본 모델을 받지 못했어요 (${r.status})`);
      return r.arrayBuffer();
    }),
  ]);
  const data = parseBase(j, b);
  setBase(data);
  return data;
}
