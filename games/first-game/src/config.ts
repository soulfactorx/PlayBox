// 이 게임에서 쓰는 파일들. 주인공을 바꾸려면 HERO_CHARACTER만 바꾸면 된다.

/**
 * 주인공 캐릭터 파일 (public/ 아래 경로). .vrm 또는 사람 뼈대가 있는 .glb.
 * 지금은 시험용 무료 캐릭터 (pixiv 샘플, VRM Public License 1.0: 재배포·수정 허용, 출처 표기 필요 없음).
 * 주인이 만든 캐릭터가 오면 public/assets/characters/hero.vrm 로 넣고 아래를 바꾼다.
 */
export const HERO_CHARACTER = 'assets/characters/test-hero.vrm';

/** 동작 모음 파일. Quaternius Universal Animation Library (CC0)에서 필요한 것만 골라 줄인 것. */
export const MOTION_LIBRARY = 'assets/motions/locomotion.glb';

/** 게임에서 부르는 이름 → 동작 파일 안의 이름 */
export const LOCOMOTION_MOTIONS = {
  idle: 'Idle_Loop',
  walk: 'Walk_Loop',
  run: 'Jog_Fwd_Loop',
  sprint: 'Sprint_Loop',
  jumpStart: 'Jump_Start',
  jumpAir: 'Jump_Loop',
  land: 'Jump_Land',
} as const;
