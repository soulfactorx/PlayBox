// 공방 전용 캐릭터 파일 (.pbchar): 모든 선택·슬라이더·색과 직접 넣은 소품(.glb)까지 한 파일에 담는다.
// VRoid의 .vroid처럼, 이 파일을 다시 열면 그대로 이어서 꾸밀 수 있다. (.vrm은 게임에 넣을 결과물)
import { storeGet, storeSet } from '@playbox/core';
import { normalizeSpec, type AvatarSpec } from './avatar/spec';

export const CHAR_EXT = '.pbchar';

interface CharFile {
  format: 'playbox-character';
  version: 1;
  savedAt: string;
  spec: AvatarSpec;
  /** 소품 id → 이름과 .glb 내용(base64) */
  parts: Record<string, { name: string; glb: string }>;
}

function toBase64(u8: Uint8Array): string {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode(...u8.subarray(i, i + CH));
  return btoa(s);
}

function fromBase64(b: string): Uint8Array {
  const s = atob(b);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

/** 캐릭터 파일 내용. 소품 파일이 이 폰에 없으면 빼고 이름을 알려 준다. */
export async function makeCharFile(spec: AvatarSpec): Promise<{ blob: Blob; missing: string[] }> {
  const parts: CharFile['parts'] = {};
  const missing: string[] = [];
  for (const p of spec.custom) {
    const bytes = await storeGet<ArrayBuffer>(`part:${p.id}`).catch(() => undefined);
    if (bytes) parts[p.id] = { name: p.name, glb: toBase64(new Uint8Array(bytes)) };
    else missing.push(p.name);
  }
  const file: CharFile = { format: 'playbox-character', version: 1, savedAt: new Date().toISOString(), spec, parts };
  return { blob: new Blob([JSON.stringify(file)], { type: 'application/json' }), missing };
}

/** 캐릭터 파일을 읽어 설정을 돌려주고, 안에 든 소품은 폰 저장소에 넣는다. */
export async function readCharFile(file: File): Promise<AvatarSpec> {
  if (file.size > 80 * 1024 * 1024) throw new Error('파일이 너무 커요.');
  let data: CharFile;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('캐릭터 파일(.pbchar)이 아니에요.');
  }
  if (data?.format !== 'playbox-character' || !data.spec) throw new Error('캐릭터 파일(.pbchar)이 아니에요.');
  const spec = normalizeSpec(data.spec);
  for (const p of spec.custom) {
    const part = data.parts?.[p.id];
    if (!part) continue;
    const have = await storeGet(`part:${p.id}`).catch(() => undefined);
    if (!have) await storeSet(`part:${p.id}`, fromBase64(part.glb).buffer);
  }
  // 소품 파일이 없는 소품은 뺀다
  const keep = [];
  for (const p of spec.custom) if (data.parts?.[p.id] || (await storeGet(`part:${p.id}`).catch(() => undefined))) keep.push(p);
  spec.custom = keep;
  return spec;
}
