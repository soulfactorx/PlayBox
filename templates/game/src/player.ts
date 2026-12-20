import * as THREE from 'three/webgpu';
import { cameraRelativeMove, damp, headingFromMove, turnTowards } from '@playbox/core';

export const WALK_SPEED = 2.2; // m/s (살짝 밀었을 때)
export const RUN_SPEED = 6.5; // m/s (끝까지 밀었을 때)

/** M0의 주인공: 캡슐. 앞쪽을 알 수 있게 작은 코를 달았다. 모델 앞쪽은 +Z. */
export class Player {
  readonly root = new THREE.Group();
  private readonly velocity = new THREE.Vector2();
  private heading = Math.PI;

  constructor(scene: THREE.Scene) {
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.4, 1.0, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.5 }),
    );
    body.position.y = 0.9;
    body.castShadow = true;
    this.root.add(body);

    const nose = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.14, 0.28),
      new THREE.MeshStandardMaterial({ color: 0x3d6fd8, roughness: 0.6 }),
    );
    nose.position.set(0, 1.35, 0.38);
    nose.castShadow = true;
    this.root.add(nose);

    this.root.rotation.y = this.heading;
    scene.add(this.root);
  }

  /** input: 조이스틱 값 (x 오른쪽, y 앞쪽, mag 0..1), cameraYaw: 카메라가 보는 방향 */
  update(input: { x: number; y: number; mag: number }, cameraYaw: number, dt: number): void {
    const dir = cameraRelativeMove(input, cameraYaw);
    // 살짝 밀면 걷고, 끝까지 밀면 달린다.
    const speed = input.mag <= 0 ? 0 : WALK_SPEED + (RUN_SPEED - WALK_SPEED) * Math.max(0, (input.mag - 0.5) / 0.5);
    const len = Math.hypot(dir.x, dir.z) || 1;
    const tx = input.mag > 0 ? (dir.x / len) * speed : 0;
    const tz = input.mag > 0 ? (dir.z / len) * speed : 0;
    // 출발은 빠르게, 멈춤은 조금 더 빠르게.
    const rate = input.mag > 0 ? 10 : 14;
    this.velocity.x = damp(this.velocity.x, tx, rate, dt);
    this.velocity.y = damp(this.velocity.y, tz, rate, dt);

    this.root.position.x += this.velocity.x * dt;
    this.root.position.z += this.velocity.y * dt;

    if (input.mag > 0.05) {
      this.heading = turnTowards(this.heading, headingFromMove(dir.x, dir.z), 12, dt);
      this.root.rotation.y = this.heading;
    }
  }

  get position(): THREE.Vector3 {
    return this.root.position;
  }

  get speed(): number {
    return this.velocity.length();
  }
}
