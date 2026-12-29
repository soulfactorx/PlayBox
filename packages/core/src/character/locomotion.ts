import * as THREE from 'three/webgpu';
import { damp, gaitPlaybackRate, gaitWeights, type GaitSpeeds } from '../math';
import type { Character } from './load-character';
import { motionInfo } from './motion-library';

/** 이동 캐릭터에 필요한 동작들. VRM용으로 바꾼(retarget) 클립이어야 한다. */
export interface LocomotionClips {
  idle: THREE.AnimationClip;
  walk: THREE.AnimationClip;
  run: THREE.AnimationClip;
  sprint?: THREE.AnimationClip;
  /** 뛰어오르는 동작 (웅크렸다 펴기) */
  jumpStart?: THREE.AnimationClip;
  /** 공중에 떠 있는 동안 반복 */
  jumpAir?: THREE.AnimationClip;
  /** 내려앉기 */
  land?: THREE.AnimationClip;
}

/** 한 번만 재생하는 동작을 어디서부터 어디까지 쓸지 (초). 원본 끝 프레임이 처음으로 돌아가는 경우가 있어 잘라 쓴다. */
export interface LocomotionTiming {
  jumpStartFrom: number;
  jumpStartTo: number;
  landFrom: number;
  landTo: number;
  /** 움직이고 있으면 착지 동작을 이만큼만 보고 달리기로 넘어간다 */
  landMovingCut: number;
}

export interface LocomotionOptions extends Partial<LocomotionTiming> {
  /**
   * 어느 속도에서 걷기·뛰기·전력질주로 완전히 넘어갈지 (m/s). 없으면 각 동작의 원래 속도를 쓴다.
   * 동작의 원래 속도가 게임 속도와 많이 다를 때 섞임이 어정쩡해지지 않게 따로 정한다.
   */
  blendSpeeds?: Partial<GaitSpeeds>;
}

export interface LocomotionInput {
  /** 땅 위 이동 속도 (m/s) */
  speed: number;
  grounded: boolean;
  /** 마지막으로 땅에서 떨어진 뒤 지난 시간 (초) */
  airTime: number;
}

type Mode = 'ground' | 'jump' | 'air' | 'land';

/**
 * 걷기·뛰기·점프 동작을 섞어 주는 부품.
 * - 땅에서는 속도에 맞춰 서기/걷기/뛰기/전력질주를 섞고, 발 박자를 맞춰 미끄러지지 않게 재생 속도를 바꾼다.
 * - jump()를 부르면 뛰어오르기 → 공중 → 착지 순서로 부드럽게 넘어간다.
 * 매 프레임 update(dt, input) 다음에 캐릭터의 vrm.update(dt)를 불러야 한다 (이 부품이 대신 부른다).
 */
export class LocomotionAnimator {
  readonly mixer: THREE.AnimationMixer;
  /** 동작 원래 속도 (재생 빠르기 계산용) */
  readonly gait: GaitSpeeds;
  /** 섞는 기준 속도 */
  readonly blend: GaitSpeeds;
  mode: Mode = 'ground';
  private readonly actions = new Map<keyof LocomotionClips, THREE.AnimationAction>();
  private readonly layer = { ground: 1, jump: 0, air: 0, land: 0 };
  private phase = 0;
  private idleTime = 0;
  private airLoopTime = 0;
  private jumpT = 0;
  private landT = 0;
  private extra: { action: THREE.AnimationAction; clip: THREE.AnimationClip; loop: boolean; t: number; ending: boolean } | null = null;
  private extraWeight = 0;
  private readonly timing: LocomotionTiming;
  private readonly footPhase: Record<'walk' | 'run' | 'sprint', number>;

  constructor(
    private readonly character: Character,
    private readonly clips: LocomotionClips,
    opts: LocomotionOptions = {},
  ) {
    this.mixer = new THREE.AnimationMixer(character.vrm.scene);
    for (const [k, clip] of Object.entries(clips) as [keyof LocomotionClips, THREE.AnimationClip | undefined][]) {
      if (!clip) continue;
      const a = this.mixer.clipAction(clip);
      a.timeScale = 0; // 시간은 직접 정한다
      a.setEffectiveWeight(0);
      a.play();
      this.actions.set(k, a);
    }
    const s = character.scale;
    this.gait = {
      walk: (motionInfo(clips.walk).groundSpeed || 1.3) * s,
      run: (motionInfo(clips.run).groundSpeed || 3.2) * s,
      sprint: clips.sprint ? (motionInfo(clips.sprint).groundSpeed || 4.5) * s : 0,
    };
    // 뛰기가 걷기보다 느리게 재어지는 이상한 동작이면 순서를 지켜 준다.
    if (this.gait.run <= this.gait.walk) this.gait.run = this.gait.walk * 2.2;
    if (this.gait.sprint && this.gait.sprint <= this.gait.run) this.gait.sprint = this.gait.run * 1.3;
    this.blend = { ...this.gait, ...opts.blendSpeeds };
    if (!clips.sprint) this.blend.sprint = 0;
    this.footPhase = {
      walk: motionInfo(clips.walk).leftFootForward,
      run: motionInfo(clips.run).leftFootForward,
      sprint: motionInfo(clips.sprint).leftFootForward,
    };
    this.timing = {
      jumpStartFrom: 0.05,
      jumpStartTo: Math.min(0.55, (clips.jumpStart?.duration ?? 0.6) * 0.6),
      landFrom: 0.06,
      landTo: Math.min(0.95, (clips.land?.duration ?? 1) * 0.8),
      landMovingCut: 0.22,
      ...opts,
    };
  }

  /** 뛰어오르는 순간에 부른다. */
  jump(): void {
    this.mode = this.actions.has('jumpStart') ? 'jump' : 'air';
    this.jumpT = this.timing.jumpStartFrom;
  }

  /** 인사, 휘두르기 같은 따로 넣은 동작을 튼다. loop가 아니면 끝난 뒤 원래 동작으로 부드럽게 돌아간다. */
  play(clip: THREE.AnimationClip, loop = false): void {
    this.dropExtra();
    const action = this.mixer.clipAction(clip);
    action.timeScale = 0;
    action.play();
    this.extra = { action, clip, loop, t: 0, ending: false };
    this.extraWeight = 0;
  }

  /** play()로 튼 동작을 부드럽게 멈춘다. */
  stop(): void {
    if (this.extra) this.extra.ending = true;
  }

  /** 따로 넣은 동작이 나오는 중인지 */
  get playing(): boolean {
    return !!this.extra && !this.extra.ending;
  }

  private dropExtra(): void {
    if (!this.extra) return;
    this.extra.action.stop();
    this.mixer.uncacheClip(this.extra.clip);
    this.extra = null;
    this.extraWeight = 0;
  }

  private updateExtra(dt: number): void {
    const x = this.extra;
    if (!x) return;
    x.t += dt;
    if (x.loop) x.t %= x.clip.duration;
    else if (x.t >= x.clip.duration - 0.12) x.ending = true;
    this.extraWeight = damp(this.extraWeight, x.ending ? 0 : 1, 11, dt);
    if (x.ending && this.extraWeight < 0.01) {
      this.dropExtra();
      return;
    }
    x.action.setEffectiveWeight(this.extraWeight);
    x.action.time = Math.min(x.t, x.clip.duration - 1e-4);
  }

  update(dt: number, input: LocomotionInput): void {
    this.updateExtra(dt);
    // --- 상태 바꾸기 ---
    switch (this.mode) {
      case 'ground':
        if (!input.grounded && input.airTime > 0.15) this.mode = 'air';
        break;
      case 'jump':
        this.jumpT += dt;
        if (input.grounded && this.jumpT > this.timing.jumpStartFrom + 0.15) this.startLand(input);
        else if (this.jumpT >= this.timing.jumpStartTo) this.mode = 'air';
        break;
      case 'air':
        if (input.grounded) this.startLand(input);
        break;
      case 'land': {
        this.landT += dt;
        const end = input.speed > 0.6 ? this.timing.landFrom + this.timing.landMovingCut : this.timing.landTo;
        if (this.landT >= end) this.mode = 'ground';
        if (!input.grounded && input.airTime > 0.15) this.mode = 'air';
        break;
      }
    }

    // --- 층 무게: 지금 상태로 빠르게 옮겨 간다 ---
    const fast = this.mode === 'jump' || this.mode === 'land' ? 22 : 12;
    for (const k of ['ground', 'jump', 'air', 'land'] as const) {
      const target = this.mode === k ? 1 : 0;
      this.layer[k] = damp(this.layer[k], target, fast, dt);
    }
    if (!this.actions.has('jumpStart')) this.layer.jump = 0;
    if (!this.actions.has('land')) {
      this.layer.ground += this.layer.land;
      this.layer.land = 0;
    }
    const sum = this.layer.ground + this.layer.jump + this.layer.air + this.layer.land || 1;

    // --- 땅 위 동작: 속도로 섞고 박자 맞추기 ---
    const w = gaitWeights(input.speed, this.blend);
    if (!this.actions.has('sprint')) {
      w.run += w.sprint;
      w.sprint = 0;
    }
    const rate = gaitPlaybackRate(input.speed, w, this.gait);
    const moving = w.walk + w.run + w.sprint;
    const cycle =
      moving > 1e-4
        ? (w.walk * this.clips.walk.duration + w.run * this.clips.run.duration + w.sprint * (this.clips.sprint?.duration ?? 0)) / moving
        : this.clips.walk.duration;
    this.phase = (this.phase + (dt * rate) / cycle) % 1;
    this.idleTime = (this.idleTime + dt) % this.clips.idle.duration;

    const g = this.layer.ground / sum;
    this.set('idle', w.idle * g, this.idleTime);
    for (const k of ['walk', 'run', 'sprint'] as const) {
      const clip = this.clips[k];
      if (!clip) continue;
      // 발 박자: 모든 동작에서 "왼발이 가장 앞"인 순간이 같은 phase에 오도록 맞춘다.
      const local = (((this.phase + this.footPhase[k]) % 1) + 1) % 1;
      this.set(k, w[k] * g, local * clip.duration);
    }

    // --- 점프·공중·착지 ---
    if (this.clips.jumpStart) this.set('jumpStart', this.layer.jump / sum, Math.min(this.jumpT, this.timing.jumpStartTo));
    if (this.clips.jumpAir) {
      this.airLoopTime = (this.airLoopTime + dt) % this.clips.jumpAir.duration;
      this.set('jumpAir', this.layer.air / sum, this.airLoopTime);
    }
    if (this.clips.land) this.set('land', this.layer.land / sum, Math.min(this.landT, this.timing.landTo));

    this.mixer.update(0);
    this.character.vrm.update(dt);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.character.vrm.scene);
  }

  private startLand(input: LocomotionInput): void {
    // 짧게 뜬 것(작은 턱)은 착지 동작 없이 바로 걷기로
    if (!this.actions.has('land') || input.airTime < 0.3) {
      this.mode = 'ground';
      return;
    }
    this.mode = 'land';
    this.landT = this.timing.landFrom;
  }

  private set(k: keyof LocomotionClips, weight: number, time: number): void {
    const a = this.actions.get(k);
    if (!a) return;
    a.setEffectiveWeight(weight * (1 - this.extraWeight));
    a.time = time;
  }
}
