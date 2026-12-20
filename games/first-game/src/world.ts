import * as THREE from 'three/webgpu';
import { toonGradient, toonMaterial, type BoxCollider } from '@playbox/core';
import { terrainHeight } from './terrain';

export interface World {
  sun: THREE.DirectionalLight;
  /** 캐릭터가 부딪히고 올라서는 상자들 */
  colliders: BoxCollider[];
  /** 카메라가 뚫고 들어가지 않게 볼 물체들 */
  cameraBlockers: THREE.Object3D[];
  heightAt: (x: number, z: number) => number;
}

/** 풀밭 무늬 (작은 반복 그림). 움직일 때 속도가 눈에 보이게 해 준다. */
function grassTexture(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const edge = x === 0 || y === 0;
      const speck = rand() < 0.08 ? 0.9 : 1;
      const v = edge ? 0.9 : speck * (0.97 + rand() * 0.03);
      const c = Math.round(v * 255);
      data.set([c, c, c, 255], (y * n + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 하늘, 언덕진 풀밭, 올라설 수 있는 돌 계단과 상자들 */
export function buildWorld(scene: THREE.Scene): World {
  const sky = new THREE.Color(0xa9d6f2);
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 50, 170);

  const hemi = new THREE.HemisphereLight(0xdff1ff, 0x6f8a5a, 1.5);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff3e0, 2.4);
  sun.position.set(8, 14, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  const sc = sun.shadow.camera;
  sc.left = -16;
  sc.right = 16;
  sc.top = 16;
  sc.bottom = -16;
  sc.near = 1;
  sc.far = 50;
  scene.add(sun);
  scene.add(sun.target);

  const gradient = toonGradient([0.62, 0.84, 1]);

  // 언덕진 풀밭
  const size = 320;
  const seg = 160;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const low = new THREE.Color(0x7dbb5a);
  const high = new THREE.Color(0xb8d77a);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = terrainHeight(pos.getX(i), pos.getZ(i));
    pos.setY(i, h);
    tmp.copy(low).lerp(high, Math.min(1, Math.max(0, (h + 1) / 5)));
    colors.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const grass = grassTexture();
  grass.repeat.set(size / 2, size / 2);
  const groundMat = toonMaterial(0xffffff, gradient, grass);
  groundMat.vertexColors = true;
  const ground = new THREE.Mesh(geo, groundMat);
  ground.receiveShadow = true;
  scene.add(ground);

  const colliders: BoxCollider[] = [];
  const cameraBlockers: THREE.Object3D[] = [];
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const mats = new Map<number, THREE.Material>();
  const matFor = (color: number) => {
    let m = mats.get(color);
    if (!m) mats.set(color, (m = toonMaterial(color, gradient)));
    return m;
  };

  /** 땅에 박힌 상자 하나. height는 땅 위로 나온 높이. */
  const addBox = (x: number, z: number, w: number, d: number, height: number, rot: number, color: number) => {
    // 비탈에서도 뜨지 않게 네 귀퉁이 중 가장 낮은 땅까지 묻는다.
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    let minH = Infinity;
    for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, 0]]) {
      minH = Math.min(minH, terrainHeight(x + c * lx + s * lz, z - s * lx + c * lz));
    }
    const bottom = minH - 0.3;
    const top = terrainHeight(x, z) + height;
    const mesh = new THREE.Mesh(boxGeo, matFor(color));
    mesh.scale.set(w, top - bottom, d);
    mesh.position.set(x, (top + bottom) / 2, z);
    mesh.rotation.y = rot;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    colliders.push({ x, z, hx: w / 2, hz: d / 2, rot, bottom, top });
    cameraBlockers.push(mesh);
  };

  // 점프 연습용 돌계단: 앞(카메라가 처음 보는 쪽)으로 한 칸씩 높아진다.
  const stone = [0xd9cfc1, 0xcfc4b4, 0xc4b8a6, 0xb9ac99, 0xae9f8b];
  for (let i = 0; i < 5; i++) addBox(-3, -6 - i * 2.2, 2.2, 1.8, 0.45 * (i + 1), 0, stone[i]);
  // 계단 꼭대기 넓은 단
  addBox(-3, -19, 4, 3.2, 2.25, 0, 0xa89883);

  // 주변에 흩어진 상자와 기둥 (매번 같은 자리에 놓이게 고정된 난수)
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const palette = [0xe8b4a0, 0x9fc7e6, 0xc4dba0, 0xe6a5b8, 0xf0e2c0, 0xb7a6e0];
  for (let i = 0; i < 60; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = 12 + rand() * 70;
    const tall = i % 5 === 0;
    const h = tall ? 3 + rand() * 5 : 0.5 + rand() * 1.4;
    const w = tall ? 0.8 + rand() * 0.8 : 0.9 + rand() * 1.8;
    addBox(Math.cos(angle) * dist, Math.sin(angle) * dist, w, w, h, rand() * Math.PI, palette[i % palette.length]);
  }

  return { sun, colliders, cameraBlockers, heightAt: terrainHeight };
}
