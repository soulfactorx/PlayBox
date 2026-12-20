# PlayBox 스튜디오 작업 규칙

PlayBox는 한 사람의 개인 게임 스튜디오다. 주인은 게임 개발 지식이 없고 로컬 PC도 없다.
모든 개발은 클라우드 Claude 세션이 하고, 주인은 갤럭시 S25(안드로이드 크롬과 APK)로 플레이해 보고 느낌을 알려 준다.
상용화 계획은 없고, 목표는 "끝까지 완성한 내 작품"과 다음 게임에 다시 쓸 수 있는 스튜디오(부품 + 규칙)다.
장기 목표는 실버팰리스 느낌의 애니풍 3D 액션 게임을 작은 규모로 만드는 것.

## 저장소 구조
- `packages/core` (`@playbox/core`): 모든 게임이 같이 쓰는 부품. 렌더러(WebGPU→WebGL2 자동 전환), 게임 루프, 프레임 수 표시, 터치 조작, 3인칭 카메라, 순수 계산(`math.ts`).
- `games/<게임-id>/`: 게임 하나. Vite + TypeScript + Three.js. `android/`는 Capacitor 안드로이드 프로젝트.
- `templates/game/`: 새 게임 틀. `npm run new-game -- <id> "<제목>"` 이 이걸 복사해 이름을 채운다.
- `scripts/`: `new-game.mjs`(새 게임), `build-site.mjs`(Pages용 사이트 빌드).
- `studio.json`: 스튜디오 이름, GitHub 주인/저장소, 앱 ID 앞부분.
- `tools/android/playbox-public.keystore`: APK 공개 서명 열쇠 (비밀번호 `playbox`). 모든 게임이 같이 쓴다.
- `docs/`: 회고(`retro.md`), 플레이 테스트 양식(`playtest.md`).

## 기술 규칙
- three는 항상 `three/webgpu`에서 가져온다 (`import * as THREE from 'three/webgpu'`). `three`와 섞으면 클래스가 둘로 갈린다.
- 렌더링은 `createRenderer`로 만든다. 주소에 `?gl=webgl`을 붙이면 WebGL 2 강제, `?pr=1.5`로 픽셀 비율 상한을 바꿔 성능 비교를 할 수 있다.
- 시간에 따른 움직임은 `dt`(초)를 곱하고, 부드럽게 따라가기는 `damp`처럼 프레임 수와 무관한 식을 쓴다.
- 화면 터치는 Pointer Events로 받는다. 왼쪽 절반 = 이동 조이스틱, 오른쪽 절반 = 카메라. 버튼을 추가할 땐 그 위에서 `pointerdown`의 전파를 막는다.
- 그림·모델 같은 에셋은 `games/<id>/public/` 아래에 두고, 파일 하나 100MB 미만(가능하면 몇 MB)으로 압축한다.
- 렌더러와 무관한 계산은 `math.ts`처럼 순수 함수로 빼고 `*.test.ts`로 테스트한다.

## 성능 예산 (S25 기준)
- 목표 60 FPS. 프레임 표시가 초록(55 이상)이어야 한다. 노랑(40~54)은 개선 대상, 빨강은 막는다.
- 클라우드 브라우저에는 GPU가 없어 FPS를 믿을 수 없다. 성능 판단은 주인이 S25에서 본 숫자로 한다.
- 픽셀 비율 상한 기본 2, 그림자 맵 1024 하나.

## 공용 부품 규칙 (스튜디오 키우기)
1. 두 번 쓰면 공용으로: 처음엔 게임 폴더에 만들고, 다른 게임에서도 필요해질 때 `packages/`로 옮긴다. 처음부터 엔진을 만들지 않는다.
2. 마일스톤이 끝날 때마다 `docs/retro.md`에 배운 것과 공용으로 옮길 것을 적는다.
3. 새 공용 부품을 만들면 이 파일의 구조 목록에 한 줄 추가한다.

## 확인과 배포
- 올리기 전에 `npm run check` (타입 검사 + 테스트 + 사이트 빌드)가 통과해야 한다.
- main에 올리면 Pages 워크플로가 사이트를 배포한다: https://soulfactorx.github.io/PlayBox/ (게임은 `…/PlayBox/<id>/`).
- APK: 게임의 `package.json` version을 올리고 그 게임의 `CHANGELOG.md` 맨 위에 같은 버전 섹션을 추가해 main에 올리면, Release 워크플로가 `<id>-v<버전>` 릴리스에 `playbox-<id>-v<버전>.apk`를 붙인다.
- 버전은 게임 기능이 바뀔 때마다 올린다 (작은 수정은 세 번째 숫자, 마일스톤 단위는 두 번째 숫자).
- 배포 뒤에는 Pages 주소를 클라우드 브라우저로 열어 화면과 콘솔 오류를 확인한다.

## 주인과 소통
- 주인은 한국어를 쓰고 개발 용어를 모른다. 결과는 "폰에서 무엇을 해 보면 되는지"로 설명한다.
- 플레이 피드백은 `docs/playtest.md` 양식처럼 FPS, 조작감, 버그, 바라는 점으로 받는다.
