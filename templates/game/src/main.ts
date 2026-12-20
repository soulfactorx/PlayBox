import * as THREE from 'three/webgpu';
import '@playbox/core/style.css';
import { createRenderer, FollowCamera, FpsMeter, setupGamePage, startLoop, TouchControls } from '@playbox/core';
import { buildWorld } from './world';
import { Player } from './player';

async function main(): Promise<void> {
  setupGamePage();
  const app = document.getElementById('app')!;

  const gr = await createRenderer(app, { shadows: true });
  const scene = new THREE.Scene();
  const { sun } = buildWorld(scene);

  const player = new Player(scene);
  const follow = new FollowCamera({ distance: 6.5 });
  const controls = new TouchControls(app);
  const fps = new FpsMeter();
  fps.setInfo(`${gr.backend} · v${__APP_VERSION__}${__BUILD_TARGET__ === 'app' ? ' 앱' : ''}`);

  const onResize = () => gr.fit(follow.camera);
  window.addEventListener('resize', onResize);
  onResize();

  // 자동 점검(스크린샷)용으로 상태를 밖에서 볼 수 있게 둔다.
  (window as unknown as { __pb: unknown }).__pb = { player, follow, controls, fps };

  startLoop(gr.renderer, (dt) => {
    const look = controls.consumeLook();
    follow.applyLook(look.dx, look.dy);
    player.update(controls.move, follow.yaw, dt);
    follow.update(player.position, dt);

    // 그림자 영역이 캐릭터를 따라다니게
    sun.position.set(player.position.x + 8, 14, player.position.z + 6);
    sun.target.position.copy(player.position);

    gr.renderer.render(scene, follow.camera);
    fps.tick(dt);
  });
}

main().catch((err: unknown) => {
  console.error(err);
  const box = document.createElement('div');
  box.className = 'pb-error';
  box.textContent = `게임을 시작하지 못했어요.\n${err instanceof Error ? err.message : String(err)}`;
  document.body.appendChild(box);
});
