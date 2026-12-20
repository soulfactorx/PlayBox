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
  /**
   * 카메라가 벽 뒤로 들어가지 않게: 초점(from)에서 dir 방향으로 maxDist 안에 부딪히는 것이 있으면 그 거리를 돌려준다.
   * 없으면 maxDist를 돌려준다.
   */
  collide?: (from: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => number;
  /** 그 자리 땅 높이 (카메라가 언덕 속으로 들어가지 않게) */
  groundAt?: (x: number, z: number) => number;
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
  private currentDistance = 0;
  private readonly collide?: FollowCameraOptions['collide'];
  private readonly groundAt?: FollowCameraOptions['groundAt'];
  private readonly dir = new THREE.Vector3();

  constructor(opts: FollowCameraOptions = {}) {
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 500);
    this.distance = opts.distance ?? 6;
    this.lookHeight = opts.lookHeight ?? 1.3;
    this.sensitivity = opts.sensitivity ?? 0.006;
    this.minPitch = opts.minPitch ?? -0.15;
    this.maxPitch = opts.maxPitch ?? 1.2;
    this.collide = opts.collide;
    this.groundAt = opts.groundAt;
    this.currentDistance = this.distance;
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
      this.focus.y = damp(this.focus.y, fy, 8, dt); // 위아래는 조금 더 천천히 (점프할 때 화면이 덜 흔들림)
      this.focus.z = damp(this.focus.z, fz, 14, dt);
    }
    const cosP = Math.cos(this.pitch);
    this.dir.set(Math.sin(this.yaw) * cosP, Math.sin(this.pitch), Math.cos(this.yaw) * cosP);
    // 벽에 막히면 바로 당겨 오고, 벽이 없어지면 천천히 원래 거리로 돌아간다.
    let want = this.distance;
    if (this.collide) want = Math.max(0.6, Math.min(want, this.collide(this.focus, this.dir, this.distance) - 0.25));
    this.currentDistance = want < this.currentDistance ? want : damp(this.currentDistance, want, 4, dt);
    const cam = this.camera.position;
    cam.copy(this.focus).addScaledVector(this.dir, this.currentDistance);
    // 땅 밑으로 내려가지 않게
    const floor = (this.groundAt ? this.groundAt(cam.x, cam.z) : 0) + 0.3;
    if (cam.y < floor) cam.y = floor;
    this.camera.lookAt(this.focus);
  }
}
