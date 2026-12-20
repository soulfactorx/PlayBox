import type * as THREE from 'three/webgpu';

/**
 * 게임 루프. update(dt)를 매 프레임 부른다. dt는 초 단위이고 0.1초를 넘지 않게 자른다
 * (앱이 잠깐 멈췄다 돌아와도 캐릭터가 순간이동하지 않게).
 */
export function startLoop(renderer: THREE.WebGPURenderer, update: (dt: number, time: number) => void): () => void {
  let last = performance.now();
  renderer.setAnimationLoop((time: number) => {
    const dt = Math.min((time - last) / 1000, 0.1);
    last = time;
    update(dt, time / 1000);
  });
  const onVisible = () => {
    if (!document.hidden) last = performance.now();
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    renderer.setAnimationLoop(null);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
