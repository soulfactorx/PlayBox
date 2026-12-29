// 사용자가 직접 받은 anime-body 모델 파일(body_gen.bin)을 읽어 폰 안에만 저장한다.
// 모델 데이터 이용 조건이 "누구나 내려받을 수 있는 곳에 두는 것"을 막기 때문에, 사이트에는 데이터를 올리지 않는다.
import { storeDel, storeGet, storeSet } from '@playbox/core';
import { setAnimeBase } from './avatar/base';
import { convertAnimeBody, KIT_VERSION, type DecodePicture, type Kit } from './avatar/animebody/convert';
import { animeBase } from './avatar/animebody/use';

const KEY = 'workshop:anime-body';

/** PNG를 정해진 크기로 풀기 */
const decode: DecodePicture = async (png, size) => {
  const bmp = await createImageBitmap(new Blob([png.slice()], { type: 'image/png' }), { resizeWidth: size, resizeHeight: size, resizeQuality: 'high', colorSpaceConversion: 'none' });
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('그림을 풀 수 없는 브라우저예요');
  g.drawImage(bmp, 0, 0);
  bmp.close();
  const rgba = g.getImageData(0, 0, size, size).data;
  c.width = c.height = 1;
  const px = new Uint8Array(size * size * 3);
  for (let i = 0, o = 0; i < rgba.length; i += 4) {
    px[o++] = rgba[i];
    px[o++] = rgba[i + 1];
    px[o++] = rgba[i + 2];
  }
  return { w: size, h: size, px };
};

/** 폰에 저장해 둔 것이 있으면 켠다 */
export async function openSavedBody(): Promise<boolean> {
  try {
    const kit = await storeGet<Kit>(KEY);
    if (!kit || kit.version !== KIT_VERSION) return false;
    setAnimeBase(animeBase(kit));
    return true;
  } catch (e) {
    console.warn('저장한 anime-body를 열지 못했어요', e);
    return false;
  }
}

export async function importBodyFile(file: File): Promise<void> {
  if (file.size > 200 * 1024 * 1024) throw new Error('파일이 너무 커요. body_gen.bin을 골라 주세요');
  const kit = await convertAnimeBody(await file.arrayBuffer(), decode);
  setAnimeBase(animeBase(kit));
  await storeSet(KEY, kit);
}

export async function removeBodyFile(): Promise<void> {
  setAnimeBase(null);
  await storeDel(KEY);
}
