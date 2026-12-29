# 쓴 에셋과 라이선스

| 무엇 | 파일 | 만든 곳 | 라이선스 |
|---|---|---|---|
| 기본 몸·얼굴 모양 | `public/assets/base/female.*` (원본: `tools/base-model/src/alexzart-anime-girl-base.glb`) | ["Anime girl model T-pose base FREE"](https://sketchfab.com/3d-models/anime-girl-model-t-pose-base-free-5a1ef64055c748fd94447adbfa5a88a2), ALexz.art. PlayBox가 고침: 면을 매끄럽게 나눔, 눈 자리·가슴·가랑이 세부를 메움, VRM 뼈대와 가중치, 모프 37개 추가, 벌어진 입 메움, 코·볼·턱·옆모습 다듬음, 다리 곧게 폄 | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| "치수로 만드는 몸"의 계산 코드 (격자로 몸 움직이기, 줄자로 치수 맞추기, 눈꺼풀 깊이, 눈동자 색 바꾸기) | `src/avatar/animebody/*` | [anime-body](https://github.com/aigamedev916/anime-body) v0.2.0의 Rust 코드를 TypeScript로 옮기고 고침, Copyright 2026 The anime-body authors | [Apache License 2.0](src/avatar/animebody/LICENSE), [NOTICE](src/avatar/animebody/NOTICE) |
| 눈·눈썹·입·피부·머릿결 그림(질감), 머리카락, 옷 모양 | `src/avatar/*` (코드로 만듦) | PlayBox (이 저장소) | 저장소 주인 것 |
| 미리보기 동작 (서기·걷기·뛰기) | `public/assets/motions/locomotion.glb` | Quaternius, Universal Animation Library 무료판 (first-game과 같은 파일) | CC0 1.0 |
| 동작 (합장 인사·다섯 세기·휘두르기·뒤로 돌기) | `public/assets/motions/neko-moves.json` | neko-animator의 닌자 동작 (https://github.com/neko-legends/neko-animator)을 VRM 뼈대로 바꿈 | MIT, Copyright (c) 2026 Neko Legends |
| 키 포즈 계산(곡선, 두 뼈 IK, 발 고정) | `packages/core/src/character/keyed-motion.ts` | neko-animator (https://github.com/neko-legends/neko-animator) | MIT, Copyright (c) 2026 Neko Legends. 전문은 `public/licenses/neko-animator.txt` |

VRoid의 기본 모델이나 프리셋 부품은 쓰지 않는다 (VRoid 가이드라인상 그 부품으로 캐릭터를 만들어 주는 앱은 따로 허락이 필요).
사용자가 공방에서 직접 넣는 소품(.glb)은 폰 안에만 저장되고 이 저장소에는 올라가지 않는다. 그 라이선스는 넣는 사람이 확인한다.
공방이 내보내는 .vrm에는 기본 몸을 만든 사람 표시가 파일 정보(copyrightInformation, creditNotation: required)로 들어간다. CC BY 4.0 조건이라 지우면 안 된다.

## anime-body 모델 데이터 (이 저장소와 사이트에는 없음)

"치수로 만드는 몸"의 모양·표정·그림 데이터(`body_gen.bin`)는 [모델 데이터 이용 조건 1.1](https://github.com/aigamedev916/anime-body/blob/v0.2.0/LICENSE-MODEL.ja.md)을 따른다. 이 조건은 게임이나 도구에 넣어 쓰는 것을 허락하지만, 데이터나 그것으로 만든 3D 모델을 누구나 내려받을 수 있는 곳에 두는 것은 막는다. 그래서:
- `body_gen.bin`, 거기서 뽑은 값, 그 몸으로 만든 .vrm을 저장소·깃 기록·사이트에 절대 넣지 않는다. 시험은 `fake-file.ts`가 만드는 가짜 파일로 한다.
- 사용자가 공식 주소에서 직접 받아 공방에 넣고, 읽은 결과는 그 폰의 저장소(IndexedDB)에만 둔다.
- 그 몸으로 만든 .vrm에도 같은 조건이 붙는다. 공방 화면과 .vrm 파일 정보에 아래 표시와 조건 주소를 넣는다.

```
3Dモデル: anime-body（モデルデータ利用条件 1.1）
https://github.com/aigamedev916/anime-body
```
