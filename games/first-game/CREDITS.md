# 쓴 에셋과 라이선스

| 무엇 | 파일 | 만든 곳 | 라이선스 |
|---|---|---|---|
| 시험용 주인공 캐릭터 | `public/assets/characters/test-hero.vrm` | pixiv Inc. (three-vrm 예제 모델 `VRM1_Constraint_Twist_Sample.vrm`, https://github.com/pixiv/three-vrm) | VRM Public License 1.0: 누구나 사용, 재배포·수정 허용, 출처 표기 필요 없음 |
| 서기·걷기·뛰기·점프 동작 | `public/assets/motions/locomotion.glb` | Quaternius, Universal Animation Library 무료판 (https://quaternius.com, GitHub 사본 J-Ponzo/gltf-universal-animation-library) | CC0 1.0 (자유 사용) |
| 키 포즈 계산(곡선, 두 뼈 IK, 발 고정) | `packages/core/src/character/keyed-motion.ts` | neko-animator (https://github.com/neko-legends/neko-animator) | MIT, Copyright (c) 2026 Neko Legends. 전문은 `public/licenses/neko-animator.txt` |

동작 파일은 `npm run pack-motions -- <원본> <출력> <동작이름...>` 으로 원본에서 7개 동작만 골라 줄인 것이다.
