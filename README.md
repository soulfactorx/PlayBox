# PlayBox

클라우드 Claude로 만드는 나만의 게임 스튜디오.

- 웹에서 바로 하기: https://soulfactorx.github.io/PlayBox/
- 안드로이드 앱(APK): [Releases](https://github.com/soulfactorx/PlayBox/releases)

## 게임
| 게임 | 폴더 | 웹 |
|---|---|---|
| PlayBox 첫 게임 | `games/first-game` | https://soulfactorx.github.io/PlayBox/first-game/ |

## 조작 (폰)
- 화면 왼쪽 아무 곳이나 누르고 밀기: 이동 (조금 밀면 걷기, 끝까지 밀면 달리기)
- 화면 오른쪽 끌기: 카메라 돌리기
- 오른쪽 위 ⛶: 전체화면 (웹)

## 개발 (Claude용)
작업 규칙은 [CLAUDE.md](CLAUDE.md)에 있다.

```bash
npm install
npm run dev            # 첫 게임 개발 서버
npm run check          # 타입 검사 + 테스트 + 사이트 빌드
npm run new-game -- boss-rush "보스 러시"   # 새 게임 만들기
```
