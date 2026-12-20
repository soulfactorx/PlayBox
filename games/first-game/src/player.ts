import * as THREE from 'three/webgpu';
import {
  AutoBlink,
  cameraRelativeMove,
  damp,
  groundHeightAt,
  headingFromMove,
  jumpVelocity,
  LocomotionAnimator,
  pushOutCircleBox,
  turnTowards,
  type Character,
  type LocomotionClips,
} from '@playbox/core';
import type { World } from './world';

// 조이스틱을 반쯤까지 밀면 걷고, 그 너머는 뛴다. 끝까지 밀면 전력질주에 가깝게.
export const WALK_MIN = 0.7; // m/s
export const WALK_MAX = 1.7;
export const RUN_MIN = 4.6;
export const RUN_MAX = 6.0;
const WALK_ZONE = 0.55; // 조이스틱 0..1 중 걷기 구간

export const GRAVITY = 24; // m/s² (현실보다 세게: 점프가 둥실거리지 않고 경쾌하게)
export const JUMP_HEIGHT = 1.3; // m
const FALL_MULT = 1.45; // 내려올 때 더 빨리 떨어져서 손맛이 좋다
const COYOTE = 0.12; // 발판을 막 벗어나도 이 시간 안에는 점프가 된다
const JUMP_BUFFER = 0.14; // 착지 직전에 누른 점프도 받아 준다
const RADIUS = 0.3; // 캐릭터 몸통 반지름
const STEP_UP = 0.3; // 이 높이까지는 걸어서 올라간다

/** 조이스틱 세기(0..1) → 목표 속도 */
export function speedFromStick(mag: number): number {
  if (mag <= 0) return 0;
  if (mag <= WALK_ZONE) return WALK_MIN + (WALK_MAX - WALK_MIN) * (mag / WALK_ZONE);
  return RUN_MIN + (RUN_MAX - RUN_MIN) * ((mag - WALK_ZONE) / (1 - WALK_ZONE));
}

/** 주인공: 캐릭터 모델 + 이동·점프 물리 + 동작 섞기 */
export class Player {
  /** 발밑이 원점. 이걸 옮기면 캐릭터가 따라온다. */
  readonly root = new THREE.Group();
  character: Character | null = null;
  private animator: LocomotionAnimator | null = null;
  private blink: AutoBlink | null = null;
  private readonly velocity = new THREE.Vector2();
  private vy = 0;
  private heading = Math.PI;
  grounded = true;
  private airTime = 0;
  private coyote = 0;
  private jumpBuffer = 0;
  private readonly spawn = new THREE.Vector3();

  constructor(scene: THREE.Scene, private readonly world: World) {
    this.root.rotation.y = this.heading;
    this.spawn.set(0, world.heightAt(0, 0), 0);
    this.root.position.copy(this.spawn);
    scene.add(this.root);
  }

  /** 캐릭터를 넣거나 바꾼다. clips는 이 캐릭터용으로 바꾼 동작들. */
  setCharacter(character: Character, clips: LocomotionClips): void {
    this.animator?.dispose();
    this.character?.dispose();
    this.character = character;
    this.root.add(character.root);
    this.blink = new AutoBlink(character.vrm);
    this.animator = new LocomotionAnimator(character, clips, {
      blendSpeeds: { walk: 1.2, run: RUN_MIN, sprint: RUN_MAX + 0.6 },
    });
  }

  /** 점프 버튼을 누른 순간 부른다. */
  requestJump(): void {
    this.jumpBuffer = JUMP_BUFFER;
  }

  /** input: 조이스틱 (x 오른쪽, y 앞쪽, mag 0..1), cameraYaw: 카메라가 보는 방향 */
  update(input: { x: number; y: number; mag: number }, cameraYaw: number, dt: number): void {
    const p = this.root.position;
    const dir = cameraRelativeMove(input, cameraYaw);
    const speed = speedFromStick(input.mag);
    const len = Math.hypot(dir.x, dir.z) || 1;
    const tx = input.mag > 0 ? (dir.x / len) * speed : 0;
    const tz = input.mag > 0 ? (dir.z / len) * speed : 0;
    // 땅에서는 빠르게 반응하고, 공중에서는 방향만 조금 틀 수 있다.
    const rate = this.grounded ? (input.mag > 0 ? 9 : 12) : 2.5;
    this.velocity.x = damp(this.velocity.x, tx, rate, dt);
    this.velocity.y = damp(this.velocity.y, tz, rate, dt);

    // 점프
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.grounded ? COYOTE : Math.max(0, this.coyote - dt);
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      this.vy = jumpVelocity(JUMP_HEIGHT, GRAVITY);
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
      this.animator?.jump();
    }

    // 중력
    this.vy -= GRAVITY * (this.vy < 0 ? FALL_MULT : 1) * dt;
    if (this.vy < -30) this.vy = -30;

    // 옆으로 이동하고 상자에 부딪히면 밀려난다
    p.x += this.velocity.x * dt;
    p.z += this.velocity.y * dt;
    for (let iter = 0; iter < 2; iter++) {
      for (const b of this.world.colliders) {
        // 발이 윗면 근처보다 높으면 부딪히지 않는다 (위에 서 있거나 넘어가는 중)
        if (p.y >= b.top - STEP_UP || p.y + 1.6 < b.bottom) continue;
        const push = pushOutCircleBox(p.x, p.z, RADIUS, b);
        if (push) {
          p.x += push.x;
          p.z += push.z;
        }
      }
    }

    // 위아래 이동과 땅에 서기
    const wasGrounded = this.grounded;
    p.y += this.vy * dt;
    const ground = groundHeightAt(p.x, p.z, p.y, this.world.heightAt, this.world.colliders, STEP_UP);
    // 내리막에서 발이 살짝 뜨는 것은 땅에 붙인다 (점프 중 올라가는 때는 빼고)
    const snap = wasGrounded && this.vy <= 0 ? 0.35 : 0;
    if (p.y <= ground + snap) {
      p.y = ground;
      this.vy = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }
    this.airTime = this.grounded ? 0 : this.airTime + dt;

    // 세상 밖으로 떨어지면 처음 자리로
    if (p.y < -30) {
      p.copy(this.spawn);
      this.vy = 0;
      this.velocity.set(0, 0);
    }

    // 가는 쪽을 바라본다
    if (input.mag > 0.05) {
      this.heading = turnTowards(this.heading, headingFromMove(dir.x, dir.z), this.grounded ? 12 : 5, dt);
      this.root.rotation.y = this.heading;
    }

    this.blink?.update(dt);
    this.animator?.update(dt, { speed: this.speed, grounded: this.grounded, airTime: this.airTime });
  }

  get position(): THREE.Vector3 {
    return this.root.position;
  }

  /** 땅 위 이동 속도 (m/s) */
  get speed(): number {
    return this.velocity.length();
  }

  get animationMode(): string {
    return this.animator?.mode ?? '-';
  }
}
