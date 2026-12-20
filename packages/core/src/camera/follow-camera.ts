import * as THREE from 'three/webgpu';
import { clamp, damp } from '../math';

export interface FollowCameraOptions {
  distance?: number;
  /** 캐릭터 발 기준으로 카메라가 바라보는 높이 */
  lookHeight?: number;
  /** 드래그 1픽셀당 회전 (라디안) */
  sensitivity?: number;
  minPitch?: number;
  maxPitch?: number;
}

/**
 * 캐릭터 뒤를 따라가는 3인칭 카메라.
 * yaw는 카메라가 바라보는 방향 (0이면 -Z), pitch는 내려다보는 각도 (0이면 수평).
 */
export class FollowCamera {
  readonly camera: THREE.PerspectiveCamera;
  yaw = 0;
  pitch = 0.32;
  distance: number;
  private readonly lookHeight: number;
  private readonly sensitivity: number;
  private readonly minPitch: number;
  private readonly maxPitch: number;
  private readonly focus = new THREE.Vector3();
  private started = false;

  constructor(opts: FollowCameraOptions = {}) {
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 500);
    this.distance = opts.distance ?? 6;
    this.lookHeight = opts.lookHeight ?? 1.3;
    this.sensitivity = opts.sensitivity ?? 0.006;
    this.minPitch = opts.minPitch ?? -0.15;
    this.maxPitch = opts.maxPitch ?? 1.2;
  }

  /** 화면 드래그 픽셀만큼 돌린다. 오른쪽으로 끌면 오른쪽을 보고, 아래로 끌면 위에서 내려다본다. */
  applyLook(dx: number, dy: number): void {
    this.yaw -= dx * this.sensitivity;
    this.pitch = clamp(this.pitch + dy * this.sensitivity, this.minPitch, this.maxPitch);
  }

  update(target: THREE.Vector3, dt: number): void {
    const fx = target.x;
    const fy = target.y + this.lookHeight;
    const fz = target.z;
    if (!this.started) {
      this.focus.set(fx, fy, fz);
      this.started = true;
    } else {
      // 초점은 살짝 늦게 따라가서 움직임이 부드럽다.
      this.focus.x = damp(this.focus.x, fx, 14, dt);
      this.focus.y = damp(this.focus.y, fy, 14, dt);
      this.focus.z = damp(this.focus.z, fz, 14, dt);
    }
    const cosP = Math.cos(this.pitch);
    const back = this.distance * cosP;
    const cam = this.camera.position;
    cam.set(
      this.focus.x + Math.sin(this.yaw) * back,
      this.focus.y + Math.sin(this.pitch) * this.distance,
      this.focus.z + Math.cos(this.yaw) * back,
    );
    // 땅 밑으로 내려가지 않게
    if (cam.y < 0.3) cam.y = 0.3;
    this.camera.lookAt(this.focus);
  }
}
