# PlayBox 스튜디오 작업 규칙

PlayBox는 한 사람의 개인 게임 스튜디오다. 주인은 게임 개발 지식이 없고 로컬 PC도 없다.
모든 개발은 클라우드 Claude 세션이 하고, 주인은 갤럭시 S25(안드로이드 크롬과 APK)로 플레이해 보고 느낌을 알려 준다.
상용화 계획은 없고, 목표는 "끝까지 완성한 내 작품"과 다음 게임에 다시 쓸 수 있는 스튜디오(부품 + 규칙)다.
장기 목표는 실버팰리스 느낌의 애니풍 3D 액션 게임을 작은 규모로 만드는 것.

## 저장소 구조
- `packages/core` (`@playbox/core`): 모든 게임이 같이 쓰는 부품. 렌더러(WebGPU→WebGL2 자동 전환), 게임 루프, 프레임 수 표시, 터치 조작, 3인칭 카메라, 순수 계산(`math.ts`).
  - `input/action-button.ts`: 점프·공격 같은 화면 버튼 (`consumePress()`, PC 키 연결).
  - `camera/follow-camera.ts`: `collide`(벽에 막히면 당겨짐), `groundAt`(언덕 속으로 안 들어감) 옵션.
  - `character/load-character.ts`: `.vrm` 또는 사람 뼈대 `.glb`를 불러온다. MToon(툰+외곽선)을 WebGPU용 `MToonNodeMaterial`로 만들고, `.glb`는 메모리에서 VRM으로 바꾼다(뼈 이름 추측은 `rig-maps.ts`). 팔이 A자면 `restCorrection`으로 T자 보정.
  - `character/retarget.ts`: 다른 뼈대의 동작을 VRM 정규화 뼈대용으로 다시 찍는다. 원본은 바인드 자세가 T자이고 +Z를 봐야 한다. 클립 `userData.retarget`에 원래 이동 속도와 발 박자를 재어 둔다.
  - `character/motion-library.ts`: 동작 모음 .glb 불러오기, 이름으로 골라 캐릭터용으로 바꾸기.
  - `character/locomotion.ts` (`LocomotionAnimator`): 속도에 맞춘 서기·걷기·뛰기·전력질주 섞기(발 박자 맞춤), 점프→공중→착지. `vrm.update(dt)`까지 대신 부른다.
  - `character/keyed-motion.ts` (순수 계산): 키 포즈 동작(`MoveClip`)을 캐릭터 비율에 맞춰 푼다. 발 고정(`pins`), 발이 지나는 길(`paths`), 두 뼈 IK. neko-animator(MIT)에서 옮김. `everyday-moves.ts`: 우리가 키로 적은 서기·가벼운 달리기·빠른 달리기. `keyed-clip.ts`: three 클립으로 바꾸기(`moveClip`), 게임 동작 묶음 손보기(`withEverydayMoves`: 다리 모은 서기, 공방 치마 캐릭터는 무릎 낮은 달리기). `LocomotionAnimator.play(clip)`로 인사 같은 동작을 얹는다.
  - `store.ts`: 폰 브라우저 저장소(IndexedDB) `storeGet/storeSet/storeDel`. 같은 사이트의 게임·도구가 같이 쓴다. `loadSharedHero()`는 공방이 "게임에서 쓰기"로 넘긴 캐릭터(`hero-vrm`)를 꺼낸다 (웹에서만, APK는 저장소가 따로).
  - `physics.ts`: 원(캐릭터) 대 돌아간 상자 밀어내기, 발밑 높이(지형+상자 윗면). `toon.ts`: 배경용 툰 재질. `ui.ts`: 불러오기 막대, 토스트, 파일 고르기.
- `tools/pose-snapshot/`: `npm run snapshot`. GPU 없이 캐릭터에 동작을 입혀 앞·옆 모습을 `shots/poses.png`로 그린다. 동작을 바꾸거나 새 캐릭터를 넣으면 이 그림을 보고 확인한다.
- `tools/workshop-snapshot/`: `npm run snapshot:workshop`. 공방 캐릭터 몇 가지(`variants.ts`)를 .vrm으로 써서 게임과 같은 방법으로 읽고, 앞·옆·뒤·얼굴·눈 감음·달리기를 `shots/workshop.png`로 그린다. 공방 모양을 고치면 이 그림을 본다.
- `games/workshop/` (캐릭터 공방, 웹 전용 스튜디오 도구, `playbox.kind: "tool"`): 부품을 골라 캐릭터를 만들고 .vrm으로 저장한다.
  - `src/avatar/`: 몸은 기본 모델(`public/assets/base`), 나머지 모양과 그림(질감)은 전부 코드로 만든다 (VRoid 부품 안 씀). `spec.ts`(설정 한 벌, 저장은 이것만), `skeleton.ts`(키·등신·체형 → 뼈 위치), `geom.ts`(관 쓸기·가중치), `body.ts`, `face.ts`(눈은 그림 한 장, 속눈썹·눈썹·입은 띠, 표정 모프), `texture.ts`(픽셀 칠하기 + PNG 쓰기 + 그림 기억), `skin.ts`(홍조·입술·앞머리 그림자 그림), `hair.ts`(캡 + 다발, 머리·몸통 충돌), `garment.ts`(Tailor: 몸 표면을 띄워 고르고 선으로 잘라 옷감 만들기. 좁은 띠는 |x| 대신 양쪽 선 두 개로 자른다), `clothes.ts`(상의·하의·신발 전부, 모양이 같으면 기억해 둔 것을 쓰고 색만 바꿈), `outfit.ts`(머리 소품, 기본 모델이 없을 때의 옛 옷), `rig.ts`(흔들리는 뼈 사슬·충돌 구 → VRMC_springBone, center는 hips), `model.ts`, `vrm-writer.ts`(VRM 1.0 + MToon + 표정 직접 쓰기, `asset.extras.playboxWorkshop`에 설정을 넣어 다시 열 수 있게).
  - `src/avatar/sculpt.ts`: 세밀 조정 슬라이더 목록(FACE_SCULPT·BODY_SCULPT). 값은 `spec.face.sculpt`·`spec.body.sculpt`에 저장, 모양 코드는 `sv(값들, 키)`로 읽는다. 새 조정은 여기 한 줄 + 모양 코드.
  - `src/charfile.ts`: 공방 전용 캐릭터 파일 `.pbchar` (JSON: 설정 + 소품 .glb base64). 주인 결정(2026-12-20): .vrm은 결과물로만 쓰고 공방에서 다시 열지 않는다.
  - `src/avatar/animebody/`: "치수로 만드는 몸". anime-body(Apache 2.0)의 계산을 TS로 옮긴 것. `table.ts`(body_gen.bin 읽기), `convert.ts`(폰에서 꾸러미 Kit로 줄이기), `grid.ts`(B-스플라인 격자 움직임), `solve.ts`(둘레 cm 맞추기), `gen.ts`(슬라이더 → 움직임·표정), `face.ts`(눈·입 메시와 그림), `use.ts`(BaseData로 감싸기, 출처·조건 주소). `src/bodyfile.ts`가 폰 저장소(IndexedDB `workshop:anime-body`)에 넣고 꺼낸다. **모델 데이터와 거기서 나온 값·.vrm은 저장소와 사이트에 절대 올리지 않는다** (조건은 CREDITS.md). 시험은 `fake-file.ts`의 가짜 파일로. 캐릭터마다 `spec.body.base`('basic'|'anime')로 고른다.
  - 미리보기는 만든 .vrm을 `loadCharacter`로 다시 읽어 게임과 똑같이 보여 준다. 내 소품(.glb)은 IndexedDB `part:<id>`에 보관.
  - APK를 만들지 않는다 (Capacitor 웹뷰는 파일 내려받기가 안 됨). 사이트 첫 화면에 "열기" 버튼으로 뜬다.
- `games/<게임-id>/`: 게임 하나. Vite + TypeScript + Three.js. `android/`는 Capacitor 안드로이드 프로젝트.
- `templates/game/`: 새 게임 틀. `npm run new-game -- <id> "<제목>"` 이 이걸 복사해 이름을 채운다.
- `scripts/`: `new-game.mjs`(새 게임), `build-site.mjs`(Pages용 사이트 빌드), `pack-neko-moves.mjs`(neko-animator 닌자 동작 → `neko-moves.json`), `pack-motions.mjs`(동작 모음에서 필요한 동작만 골라 작은 .glb로).
- `studio.json`: 스튜디오 이름, GitHub 주인/저장소, 앱 ID 앞부분.
- `tools/android/playbox-public.keystore`: APK 공개 서명 열쇠 (비밀번호 `playbox`). 모든 게임이 같이 쓴다.
- `docs/`: 회고(`retro.md`), 플레이 테스트 양식(`playtest.md`).

## 기술 규칙
- three는 항상 `three/webgpu`에서 가져온다 (`import * as THREE from 'three/webgpu'`). `three`와 섞으면 클래스가 둘로 갈린다.
- 렌더링은 `createRenderer`로 만든다. 주소에 `?gl=webgl`을 붙이면 WebGL 2 강제, `?pr=1.5`로 픽셀 비율 상한을 바꿔 성능 비교를 할 수 있다.
- 시간에 따른 움직임은 `dt`(초)를 곱하고, 부드럽게 따라가기는 `damp`처럼 프레임 수와 무관한 식을 쓴다.
- 화면 터치는 Pointer Events로 받는다. 왼쪽 절반 = 이동 조이스틱, 오른쪽 절반 = 카메라. 버튼을 추가할 땐 그 위에서 `pointerdown`의 전파를 막는다.
- 그림·모델 같은 에셋은 `games/<id>/public/assets/` 아래에 두고, 파일 하나 100MB 미만(가능하면 몇 MB)으로 압축한다.
  - 캐릭터: `public/assets/characters/*.vrm` (VRM 1.0이 가장 좋음, 0.x와 뼈대 .glb도 됨). 게임의 `src/config.ts`에서 고른다.
  - 동작: `public/assets/motions/*.glb` (뼈대+동작만, `npm run pack-motions`로 줄임).
  - 에셋을 넣으면 그 게임 `CREDITS.md`에 출처와 라이선스를 적는다. 라이선스를 확인하지 못한 에셋은 넣지 않는다.
- 이 세션에서 내려받기 되는 곳: npm, GitHub(공개 저장소 git clone). opengameart.org 같은 에셋 사이트는 막혀 있었다 (2026-12). 무료 에셋은 GitHub에 올라온 사본을 찾는다.
- three-vrm은 `@pixiv/three-vrm`(로더)와 `@pixiv/three-vrm/nodes`(WebGPU용 `MToonNodeMaterial`)를 쓴다.
- 렌더러와 무관한 계산은 `math.ts`처럼 순수 함수로 빼고 `*.test.ts`로 테스트한다.

## 성능 예산 (S25 기준)
- 최소 60 FPS. 프레임 표시가 초록(55 이상)이어야 한다. 노랑(40~54)은 개선 대상, 빨강은 막는다.
- S25 화면은 120Hz라 가벼운 장면은 120 FPS가 나온다 (M0 기준값 120). 새 기능을 넣은 뒤 이 값에서 얼마나 떨어지는지 본다.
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
- 배포 뒤에는 Pages 주소를 클라우드 브라우저로 열어 페이지가 뜨는지 확인한다.
- 알아 둘 것 (2026-12 확인): 클라우드 브라우저에는 WebGL도 WebGPU도 없어서 3D 화면이 그려지지 않고 "3D 그래픽을 켤 수 없어요" 안내가 뜬다. 이 안내가 뜨면 스크립트는 정상적으로 렌더러까지 온 것이다. 실제 화면 확인은 주인이 S25에서 하고, 그래서 계산은 테스트로 최대한 확인한다. 이 세션에서는 Playwright·Chrome 브라우저 내려받기도 막혀 있었다.

## 주인과 소통
- 주인은 한국어를 쓰고 개발 용어를 모른다. 결과는 "폰에서 무엇을 해 보면 되는지"로 설명한다.
- 플레이 피드백은 `docs/playtest.md` 양식처럼 FPS, 조작감, 버그, 바라는 점으로 받는다.
- 캐릭터 공방 부품 규칙: `games/workshop/PARTS-RULES.md` (기준 몸 하나, 이음매, 층, 공유 모프, MToon 화풍, 색 마스크). 2026-12-21 주인 결정: 사람이 만든 애니풍 기본 모델로 바꾸고 이 규칙으로 부품을 만든다.
- 공방 기본 모델: `tools/base-model/build.sh`(bpy 5.3.1 + numpy)로 원본 GLB → `games/workshop/public/assets/base/female.json/.bin`. 모프는 `tools/base-model/morphs.py`, 공방 쪽은 `avatar/base.ts`(읽기)·`avatar/shape.ts`(모프 섞기, 뼈 길이, 잰 값). CC BY 4.0이라 .vrm 메타와 CREDITS에 만든 사람 표시를 지킨다.
