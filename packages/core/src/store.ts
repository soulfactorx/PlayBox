// 폰(브라우저) 안에 값을 저장하는 작은 창고 (IndexedDB).
// 같은 사이트(https://soulfactorx.github.io)에 있는 게임과 도구가 같은 창고를 같이 쓴다.
// 예: 캐릭터 공방이 'hero-vrm'에 캐릭터 파일을 넣으면, 첫 게임이 시작할 때 꺼내 쓴다.
// (안드로이드 앱(APK)은 사이트와 저장소가 따로라 공유되지 않는다.)

const DB = 'playbox';
const STORE = 'kv';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('이 브라우저는 저장소(IndexedDB)를 쓸 수 없어요.'));
      return;
    }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const storeGet = <T = unknown>(key: string): Promise<T | undefined> => run('readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
export const storeSet = (key: string, value: unknown): Promise<IDBValidKey> => run('readwrite', (s) => s.put(value, key));
export const storeDel = (key: string): Promise<undefined> => run('readwrite', (s) => s.delete(key) as IDBRequest<undefined>);

/** 공방에서 "게임에서 쓰기"로 넘긴 주인공 캐릭터 */
export interface SharedHero {
  name: string;
  /** .vrm 파일 내용 */
  vrm: ArrayBuffer;
  savedAt: number;
}

export const HERO_KEY = 'hero-vrm';

export async function loadSharedHero(): Promise<SharedHero | undefined> {
  try {
    const h = await storeGet<SharedHero>(HERO_KEY);
    return h && h.vrm instanceof ArrayBuffer && h.vrm.byteLength > 0 ? h : undefined;
  } catch {
    return undefined;
  }
}
