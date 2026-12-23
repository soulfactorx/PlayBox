# 공방 기본 모델 만들기

원본: `src/alexzart-anime-girl-base.glb` — "Anime girl model T-pose base FREE", ALexz.art, CC BY 4.0
(https://sketchfab.com/3d-models/anime-girl-model-t-pose-base-free-5a1ef64055c748fd94447adbfa5a88a2)

```sh
pip install bpy==5.3.1 numpy
sh tools/base-model/build.sh   # → games/workshop/public/assets/base/female.json + female.bin
```

1. `rig.py` (bpy): 원본을 매끄럽게(면 4배), `joints.json` 자리에 VRM 뼈 22개, 자동 가중치.
2. `export.py` (bpy): 공방 형식(.json 머리말 + .bin 배열)으로, 좌표는 glTF(위 +Y, 앞 +Z).
3. `post.py` (numpy): 눈 자리·가슴·가랑이 세부를 메우고, `morphs.py`의 모프를 만들어 넣는다.
4. `refine.py` (numpy): 벌어진 입을 메우고 코·볼·턱·옆모습을 다듬고 다리를 곧게 편 뒤 모프를 다시 만든다. 반드시 3번 결과에 한 번만 돌린다.

모프 이름은 `games/workshop/src/avatar/sculpt.ts` 키와 같다. 새 모프를 넣으면 `avatar/shape.ts`의 `morphWeights`에 연결한다.
나중에 사람이 만든 모프로 바꿀 때도 같은 이름으로 넣으면 공방은 그대로 쓴다 (부품 규칙: `games/workshop/PARTS-RULES.md`).
