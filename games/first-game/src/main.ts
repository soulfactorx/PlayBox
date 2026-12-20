declare const __APP_VERSION__: string;
declare const __BUILD_TARGET__: 'web' | 'app';
import * as THREE from 'three/webgpu';
import '@playbox/core/style.css';
import {
  ActionButton,
  createRenderer,
  FollowCamera,
  FpsMeter,
  loadCharacter,
  LoadingOverlay,
  loadMotionLibrary,
  pickFile,
  retargetMotions,
  RIGIFY_DEF_MAP,
  setupGamePage,
  showStartError,
  startLoop,
  toast,
  TouchControls,
  type Character,
  type MotionLibrary,
} from '@playbox/core';
import { HERO_CHARACTER, LOCOMOTION_MOTIONS, MOTION_LIBRARY } from './config';
import { buildWorld } from './world';
import { Player } from './player';

async function main(): Promise<void> {
  setupGamePage();
  const app = document.getElementById('app')!;
  const loading = new LoadingOverlay('주인공을 불러오는 중…');

  const gr = await createRenderer(app, { shadows: true });
  const scene = new THREE.Scene();
  const world = buildWorld(scene);

  // 주소 끝에 ?char=파일주소 를 붙이면 다른 캐릭터로 시작한다 (시험용)
  const charUrl = new URLSearchParams(location.search).get('char') || HERO_CHARACTER;
  const [character, motions] = await Promise.all([
    loadCharacter(charUrl, { onProgress: (p) => loading.set(p * 0.9) }),
    loadMotionLibrary(MOTION_LIBRARY, RIGIFY_DEF_MAP),
  ]);
  loading.set(0.95, '동작 맞추는 중…');

  const player = new Player(scene, world);
  const equip = (ch: Character, lib: MotionLibrary) => player.setCharacter(ch, retargetMotions(lib, ch, LOCOMOTION_MOTIONS));
  equip(character, motions);

  const raycaster = new THREE.Raycaster();
  const follow = new FollowCamera({
    distance: 5,
    lookHeight: Math.max(1.1, character.hipsHeight * 1.45),
    groundAt: world.heightAt,
    collide: (from, dir, maxDist) => {
      raycaster.set(from, dir);
      raycaster.far = maxDist;
      const hit = raycaster.intersectObjects(world.cameraBlockers, false)[0];
      return hit ? hit.distance : maxDist;
    },
  });
  const controls = new TouchControls(app);
  const jump = new ActionButton(document.body, { label: '점프', right: 28, bottom: 40, size: 78, key: 'Space' });
  const fps = new FpsMeter();
  const info = () => `${gr.backend} · v${__APP_VERSION__}${__BUILD_TARGET__ === 'app' ? ' 앱' : ''}`;
  fps.setInfo(info());

  // 내 캐릭터 파일(.vrm / .glb)을 폰에서 골라 바로 바꿔 보기
  const pickBtn = document.createElement('button');
  pickBtn.type = 'button';
  pickBtn.className = 'pb-chip';
  pickBtn.textContent = '캐릭터 바꾸기';
  pickBtn.style.top = 'calc(env(safe-area-inset-top, 0px) + 10px)';
  pickBtn.style.right = 'calc(env(safe-area-inset-right, 0px) + 60px)';
  pickBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  pickBtn.addEventListener('click', async () => {
    const file = await pickFile('.vrm,.glb,model/gltf-binary');
    if (!file) return;
    const busy = new LoadingOverlay(`${file.name} 불러오는 중…`);
    try {
      const ch = await loadCharacter(file);
      equip(ch, motions);
      toast(`${ch.name} 캐릭터로 바꿨어요.${ch.converted ? '\n(.glb라 애니풍 색칠을 자동으로 입혔어요)' : ''}`);
    } catch (err) {
      console.error(err);
      toast(`캐릭터를 바꾸지 못했어요.\n${err instanceof Error ? err.message : String(err)}`, 6000);
    } finally {
      busy.done();
    }
  });
  document.body.appendChild(pickBtn);

  const onResize = () => gr.fit(follow.camera);
  window.addEventListener('resize', onResize);
  onResize();

  // 자동 점검용으로 상태를 밖에서 볼 수 있게 둔다.
  (window as unknown as { __pb: unknown }).__pb = { player, follow, controls, fps, world };

  loading.done();

  startLoop(gr.renderer, (dt) => {
    const look = controls.consumeLook();
    follow.applyLook(look.dx, look.dy);
    if (jump.consumePress()) player.requestJump();
    player.update(controls.move, follow.yaw, dt);
    follow.update(player.position, dt);

    // 그림자 영역이 캐릭터를 따라다니게
    const pp = player.position;
    world.sun.position.set(pp.x + 8, pp.y + 14, pp.z + 6);
    world.sun.target.position.copy(pp);

    gr.renderer.render(scene, follow.camera);
    fps.tick(dt);
  });
}

main().catch(showStartError);
