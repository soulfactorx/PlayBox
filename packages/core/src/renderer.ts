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

/** 이 브라우저에서 쓸 수 있는 3D 그래픽 기능 (문제 확인용) */
export async function graphicsSupport(): Promise<{ webgpu: boolean; webgl2: boolean; webgl: boolean }> {
  const test = (kind: string) => {
    try {
      return !!document.createElement('canvas').getContext(kind);
    } catch {
      return false;
    }
  };
  let webgpu = false;
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    webgpu = !!(gpu && (await gpu.requestAdapter()));
  } catch {
    webgpu = false;
  }
  return { webgpu, webgl2: test('webgl2'), webgl: test('webgl') };
}

/** 3D 그래픽을 켤 수 없는 기기일 때 나는 오류 */
export class NoGraphicsError extends Error {
  constructor(readonly support: Awaited<ReturnType<typeof graphicsSupport>>) {
    super('이 브라우저에서 3D 그래픽(WebGL 2)을 켤 수 없어요.');
    this.name = 'NoGraphicsError';
  }
}

/**
 * WebGPU로 먼저 시도하고, 안 되면 WebGL 2로 자동 전환되는 렌더러를 만든다.
 * 주소 끝에 ?gl=webgl 을 붙이면 WebGL 2를 강제한다 (비교·문제 확인용).
 */
export async function createRenderer(container: HTMLElement, opts: RendererOptions = {}): Promise<GameRenderer> {
  const params = new URLSearchParams(location.search);
  const forceWebGL = params.get('gl') === 'webgl';
  const maxPR = Number(params.get('pr')) || opts.maxPixelRatio || 2;

  const support = await graphicsSupport();
  // WebGPU도 없고 WebGL 2도 없으면 three가 알아듣기 어려운 오류를 내므로 먼저 걸러 낸다.
  if (!support.webgl2 && (forceWebGL || !support.webgpu)) throw new NoGraphicsError(support);

  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
  try {
    await renderer.init();
  } catch (err) {
    if (!support.webgl2) throw new NoGraphicsError(support);
    throw err;
  }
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
