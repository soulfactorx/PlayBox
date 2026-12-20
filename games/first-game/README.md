# PlayBox 첫 게임

스튜디오의 첫 게임. M0(기반)부터 시작해 마일스톤마다 키워 간다.

- 웹: https://soulfactorx.github.io/PlayBox/first-game/
- 개발 서버: 저장소 루트에서 `npm run dev`

## 지금 들어 있는 것 (M1)
- 애니풍 주인공 (VRM, MToon 툰 셰이딩과 외곽선, 머리카락 흔들림)
- 서기·걷기·뛰기·전력질주를 속도에 맞춰 섞고, 점프·공중·착지 동작
- 완만한 언덕, 점프로 올라가는 돌계단, 부딪히는 상자, 벽에 막히면 다가오는 카메라

## 주인공 바꾸기
- 폰에서 바로: 오른쪽 위 "캐릭터 바꾸기"로 .vrm/.glb 파일을 고르면 그 자리에서 바뀐다 (새로고침하면 원래대로).
- 게임에 넣기: 파일을 `public/assets/characters/hero.vrm`에 두고 `src/config.ts`의 `HERO_CHARACTER`를 바꾼다.
- 시험: 주소 끝에 `?char=assets/characters/hero.vrm` 처럼 붙이면 그 캐릭터로 시작한다.
- .glb는 뼈 이름(Mixamo, Meshy, Rigify 등)으로 사람 뼈를 찾고 애니풍 재질을 자동으로 입힌다. A자 자세면 팔을 T자로 맞춰 준다.

에셋 출처와 라이선스는 [CREDITS.md](CREDITS.md).
