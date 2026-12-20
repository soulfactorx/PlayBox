import * as THREE from 'three/webgpu';

/**
 * 애니풍 2~3단 그림자용 그라데이션 텍스처. MeshToonNodeMaterial의 gradientMap에 넣는다.
 * steps: 밝기 단계 (예: [0.55, 1] → 그림자와 밝은 면 두 단계)
 */
export function toonGradient(steps: number[] = [0.58, 0.82, 1]): THREE.DataTexture {
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => {
    const c = Math.round(Math.max(0, Math.min(1, v)) * 255);
    data.set([c, c, c, 255], i * 4);
  });
  const tex = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** 배경(땅·건물)용 툰 재질 */
export function toonMaterial(color: THREE.ColorRepresentation, gradient: THREE.Texture, map?: THREE.Texture): THREE.MeshToonNodeMaterial {
  return new THREE.MeshToonNodeMaterial({ color, gradientMap: gradient, map: map ?? null });
}
