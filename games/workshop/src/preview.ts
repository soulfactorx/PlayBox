// 위쪽 3D 미리보기. 공방이 만든 .vrm을 게임과 똑같은 방법(loadCharacter)으로 불러와 보여 준다.
// 한 손가락으로 끌면 돌리고, 두 손가락을 벌리면 확대한다.
import * as THREE from 'three/webgpu';
import {
  AutoBlink,
  createRenderer,
  LocomotionAnimator,
  loadCharacter,
  loadMotionLibrary,
  retargetMotions,
  RIGIFY_DEF_MAP,
  type Character,
  type GameRenderer,
  type MotionLibrary,
} from '@playbox/core';

const MOTIONS = 'assets/motions/locomotion.glb';
const CLIPS = { idle: 'Idle_Loop', walk: 'Walk_Loop', run: 'Jog_Fwd_Loop' } as const;

export type Pose = 'idle' | 'walk' | 'run' | 'tpose';
export type Framing = 'full' | 'upper' | 'face';

/**
 * 서 있는 동작이 게임용이라 다리를 넓게 벌리고 있다. 옷과 몸매를 보기 좋게,
 * 다리와 골반만 곧게 선 자세 쪽으로 당긴다 (숨 쉬는 움직임은 조금 남는다).
 */
function relaxStance(clip: THREE.AnimationClip, ch: Character): void {
  const h = ch.vrm.humanoid;
  const rest = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  const pull = (name: string, k: number) => {
    const t = clip.tracks.find((x) => x.name === `${name}.quaternion`);
    if (!t) return;
    for (let i = 0; i < t.values.length; i += 4) q.fromArray(t.values, i).slerp(rest, k).toArray(t.values, i);
  };
  for (const side of ['left', 'right'] as const) for (const part of ['UpperLeg', 'LowerLeg', 'Foot'] as const) {
    const b = h.getNormalizedBoneNode(`${side}${part}`);
    if (b) pull(b.uuid, 0.82);
  }
  // 골반이 비스듬히 돌아가 있던 만큼 윗몸도 같이 풀어 준다
  for (const part of ['hips', 'spine', 'chest', 'upperChest'] as const) {
    const b = h.getNormalizedBoneNode(part);
    if (b) pull(b.uuid, 0.7);
  }
  const hips = h.getNormalizedBoneNode('hips');
  const y = h.normalizedRestPose.hips?.position;
  const p = hips && clip.tracks.find((x) => x.name === `${hips.uuid}.position`);
  if (p && y) for (let i = 0; i < p.values.length; i++) p.values[i] += (y[i % 3] - p.values[i]) * 0.82;
}

export class Preview {
  gr!: GameRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  private lib: MotionLibrary | null = null;
  private ch: Character | null = null;
  private anim: LocomotionAnimator | null = null;
  private blink: AutoBlink | null = null;
  private token = 0;
  private yaw = 0.35;
  private yawTarget = 0.35;
  private zoom = 1;
  private framing: Framing = 'full';
  pose: Pose = 'idle';
  /** 미리보기 표정 */
  expression = 'none';
  private height = 1.6;
  private walkPhase = 0;

  /** 3D 그래픽을 켰는지. 못 켜도 메뉴와 저장은 쓸 수 있게 한다. */
  ready = false;

  constructor(private readonly box: HTMLElement) {}

  async init(): Promise<void> {
    try {
      this.gr = await createRenderer(this.box, { shadows: false, maxPixelRatio: 2 });
    } catch (e) {
      const msg = document.createElement('div');
      msg.className = 'ws-nogl';
      msg.textContent = '이 브라우저에서는 3D 미리보기를 켤 수 없어요. 메뉴와 저장은 그대로 쓸 수 있어요.';
      this.box.append(msg);
      console.warn(e);
      return;
    }
    this.ready = true;
    const canvas = this.gr.renderer.domElement;
    canvas.classList.remove('pb-canvas');
    canvas.classList.add('ws-canvas');
    this.scene.background = new THREE.Color('#2a2638');
    // 앞 위쪽에서 오는 따뜻한 빛 + 하늘빛 주변광 (MToon 그늘 경계가 얼굴에 예쁘게 지도록)
    const hemi = new THREE.HemisphereLight('#f4f2ff', '#5a5070', 1.5);
    const sun = new THREE.DirectionalLight('#fff4ea', 2.4);
    sun.position.set(1.2, 2.6, 3);
    const fill = new THREE.DirectionalLight('#b8c4ff', 0.5);
    fill.position.set(-2, 1, -1.5);
    this.scene.add(hemi, sun, fill);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 48), new THREE.MeshBasicMaterial({ color: '#3a3450' }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    this.bindTouch(canvas);
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.box);
    this.resize();
    loadMotionLibrary(MOTIONS, RIGIFY_DEF_MAP)
      .then((lib) => {
        this.lib = lib;
        if (this.ch) this.equip(this.ch);
      })
      .catch((e) => console.warn('동작을 불러오지 못했어요', e));
  }

  resize(): void {
    if (!this.ready) return;
    const w = Math.max(1, this.box.clientWidth);
    const h = Math.max(1, this.box.clientHeight);
    this.gr.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** 새 캐릭터 파일을 보여 준다. 늦게 끝난 옛 요청은 버린다. */
  async show(vrm: ArrayBuffer, height: number): Promise<void> {
    if (!this.ready) return;
    const my = ++this.token;
    const ch = await loadCharacter(vrm);
    if (my !== this.token) {
      ch.dispose();
      return;
    }
    const old = this.ch;
    this.ch = ch;
    this.scene.add(ch.root);
    old?.dispose();
    if (!height) {
      ch.vrm.scene.updateMatrixWorld(true);
      const head = ch.vrm.humanoid.getNormalizedBoneNode('head') ?? ch.vrm.humanoid.getRawBoneNode('head');
      height = Math.max(0.5, (head?.getWorldPosition(new THREE.Vector3()).y ?? 1.4) * 1.12);
    }
    this.height = height;
    this.equip(ch);
  }

  private equip(ch: Character): void {
    this.anim = null;
    this.blink = new AutoBlink(ch.vrm);
    if (!this.lib) return;
    try {
      const clips = retargetMotions(this.lib, ch, CLIPS);
      relaxStance(clips.idle, ch);
      this.anim = new LocomotionAnimator(ch, clips);
    } catch (e) {
      console.warn(e);
    }
  }

  setExpression(e: string): void {
    this.expression = e;
  }

  setFraming(f: Framing): void {
    this.framing = f;
    this.zoom = 1;
  }

  update(dt: number): void {
    if (!this.ready) return;
    const ch = this.ch;
    if (ch) {
      this.yaw += (this.yawTarget - this.yaw) * Math.min(1, dt * 10);
      ch.root.rotation.y = this.yaw;
      if (this.anim && this.pose !== 'tpose') {
        const speed = this.pose === 'walk' ? 1.3 : this.pose === 'run' ? 4.8 : 0;
        this.anim.update(dt, { speed, grounded: true, airTime: 0 });
      } else {
        ch.vrm.humanoid.resetNormalizedPose();
        ch.vrm.update(dt);
      }
      const em = ch.vrm.expressionManager;
      if (em) for (const e of ['happy', 'angry', 'sad', 'surprised']) if (em.getExpression(e)) em.setValue(e, this.expression === e ? 1 : 0);
      if (this.expression === 'none' || this.expression === 'surprised') this.blink?.update(dt);
      this.walkPhase += dt;
    }
    // 카메라
    const H = this.height;
    const head = ch?.vrm.humanoid.getNormalizedBoneNode('head');
    const headY = head ? head.getWorldPosition(new THREE.Vector3()).y + H * 0.04 : H * 0.92;
    let target: THREE.Vector3;
    let dist: number;
    if (this.framing === 'face') {
      target = new THREE.Vector3(0, headY, 0);
      dist = H * 0.55;
    } else if (this.framing === 'upper') {
      target = new THREE.Vector3(0, headY - H * 0.2, 0);
      dist = H * 1.25;
    } else {
      target = new THREE.Vector3(0, H * 0.5, 0);
      dist = H * 2.35;
    }
    dist *= this.zoom;
    this.camera.position.set(0, target.y + dist * 0.06, dist);
    this.camera.lookAt(target);
    this.gr.renderer.render(this.scene, this.camera);
  }

  /** 지금 화면을 작은 그림으로 (저장 목록 썸네일) */
  snapshot(size = 160): string | null {
    if (!this.ready) return null;
    try {
      this.update(0);
      const src = this.gr.renderer.domElement;
      const c = document.createElement('canvas');
      const s = Math.min(src.width, src.height);
      c.width = size;
      c.height = size;
      c.getContext('2d')!.drawImage(src, (src.width - s) / 2, (src.height - s) / 2, s, s, 0, 0, size, size);
      return c.toDataURL('image/jpeg', 0.8);
    } catch {
      return null;
    }
  }

  private bindTouch(c: HTMLCanvasElement): void {
    const pts = new Map<number, { x: number; y: number }>();
    let pinch0 = 0;
    let zoom0 = 1;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
        zoom0 = this.zoom;
      }
    });
    c.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      if (pts.size === 1) {
        this.yawTarget += ((e.clientX - p.x) / Math.max(200, c.clientWidth)) * Math.PI * 1.6;
      } else if (pts.size === 2) {
        p.x = e.clientX;
        p.y = e.clientY;
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch0 > 0) this.zoom = Math.min(1.6, Math.max(0.35, (zoom0 * pinch0) / Math.max(20, d)));
        return;
      }
      p.x = e.clientX;
      p.y = e.clientY;
    });
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      pinch0 = 0;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom = Math.min(1.6, Math.max(0.35, this.zoom * (e.deltaY > 0 ? 1.08 : 0.92)));
      },
      { passive: false },
    );
  }

  /** 앞·뒤 보기 */
  turnTo(yaw: number): void {
    this.yawTarget = yaw;
  }
}
