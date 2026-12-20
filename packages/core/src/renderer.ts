import * as THREE from 'three/webgpu';

export type Backend = 'WebGPU' | 'WebGL2';

export interface RendererOptions {
  /** 기기 픽셀 비율 상한. 폰은 화면이 매우 촘촘해서 2 정도로 묶어야 빠르다. */
  maxPixelRatio?: number;
  /** 그림자 사용 여부 */
  shadows?: boolean;
}

export interface GameRenderer {
  renderer: THREE.WebGPURenderer;
  backend: Backend;
  pixelRatio: number;
  /** 창 크기가 바뀌면 카메라 비율과 캔버스 크기를 맞춘다 */
  fit(camera: THREE.PerspectiveCamera): void;
}

/**
 * WebGPU로 먼저 시도하고, 안 되면 WebGL 2로 자동 전환되는 렌더러를 만든다.
 * 주소 끝에 ?gl=webgl 을 붙이면 WebGL 2를 강제한다 (비교·문제 확인용).
 */
export async function createRenderer(container: HTMLElement, opts: RendererOptions = {}): Promise<GameRenderer> {
  const params = new URLSearchParams(location.search);
  const forceWebGL = params.get('gl') === 'webgl';
  const maxPR = Number(params.get('pr')) || opts.maxPixelRatio || 2;

  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
  await renderer.init();
  const pixelRatio = Math.min(window.devicePixelRatio || 1, maxPR);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (opts.shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }
  renderer.domElement.classList.add('pb-canvas');
  container.appendChild(renderer.domElement);

  const backendAny = renderer.backend as unknown as { isWebGPUBackend?: boolean };
  const backend: Backend = backendAny.isWebGPUBackend ? 'WebGPU' : 'WebGL2';

  return {
    renderer,
    backend,
    pixelRatio,
    fit(camera) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
  };
}
