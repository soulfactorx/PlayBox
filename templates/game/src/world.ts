import * as THREE from 'three/webgpu';

/** 회색 바닥과 방향을 알 수 있게 해 주는 기둥·상자들 */
export function buildWorld(scene: THREE.Scene): { sun: THREE.DirectionalLight } {
  scene.background = new THREE.Color(0xaab4c3);
  scene.fog = new THREE.Fog(0xaab4c3, 40, 140);

  const hemi = new THREE.HemisphereLight(0xeef2ff, 0x5a5f66, 1.6);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(8, 14, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = -18;
  sc.right = 18;
  sc.top = 18;
  sc.bottom = -18;
  sc.near = 1;
  sc.far = 50;
  scene.add(sun);
  scene.add(sun.target);

  // 회색 바닥
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    new THREE.MeshStandardMaterial({ color: 0x8a8d92, roughness: 0.95 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // 움직임이 눈에 보이도록 2m 간격 격자
  const grid = new THREE.GridHelper(400, 200, 0x6c6f74, 0x7a7d82);
  grid.position.y = 0.01;
  scene.add(grid);

  // 방향 감각용 기둥과 상자 (매번 같은 자리에 놓이게 고정된 난수)
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const colors = [0xc9a27e, 0x8fb3c9, 0xb9c98f, 0xc98f9f, 0xd8d2c4];
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < 60; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = 6 + rand() * 60;
    const h = 0.5 + rand() * (i % 5 === 0 ? 6 : 2);
    const w = 0.6 + rand() * 1.6;
    const mesh = new THREE.Mesh(
      boxGeo,
      new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.8 }),
    );
    mesh.scale.set(w, h, w);
    mesh.position.set(Math.cos(angle) * dist, h / 2, Math.sin(angle) * dist);
    mesh.rotation.y = rand() * Math.PI;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  return { sun };
}
