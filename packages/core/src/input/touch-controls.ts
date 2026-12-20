import { stickFromDrag, type Vec2 } from '../math';

export interface TouchControlsOptions {
  /** 조이스틱 반경 (CSS 픽셀). 이만큼 밀면 최대 속도 */
  joystickRadius?: number;
  /** 화면 왼쪽에서 이 비율까지는 조이스틱 구역, 나머지는 카메라 구역 */
  leftFraction?: number;
}

interface Track {
  id: number;
  origin: Vec2;
  last: Vec2;
}

/**
 * 모바일 터치 조작.
 * - 왼쪽: 손가락을 댄 곳에 조이스틱이 생기고, 밀면 이동 (move.x 오른쪽, move.y 앞쪽, 0..1)
 * - 오른쪽: 드래그하면 카메라 회전 (consumeLook으로 픽셀 이동량을 가져간다)
 * - PC 확인용: WASD/방향키 이동, 마우스도 손가락과 똑같이 동작
 */
export class TouchControls {
  readonly move = { x: 0, y: 0, mag: 0 };
  private stick: Track | null = null;
  private lookPtr: Track | null = null;
  private lookAcc = { dx: 0, dy: 0 };
  private keys = new Set<string>();
  private stickMove = { x: 0, y: 0, mag: 0 };
  private readonly radius: number;
  private readonly leftFraction: number;
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private readonly abort = new AbortController();

  constructor(private readonly el: HTMLElement, opts: TouchControlsOptions = {}) {
    this.radius = opts.joystickRadius ?? 60;
    this.leftFraction = opts.leftFraction ?? 0.5;

    this.base = document.createElement('div');
    this.base.className = 'pb-stick pb-stick--idle';
    this.knob = document.createElement('div');
    this.knob.className = 'pb-stick__knob';
    this.base.appendChild(this.knob);
    this.base.style.setProperty('--r', `${this.radius}px`);
    el.appendChild(this.base);
    this.placeIdle();

    const sig = { signal: this.abort.signal };
    el.addEventListener('pointerdown', (e) => this.onDown(e), sig);
    el.addEventListener('pointermove', (e) => this.onMove(e), sig);
    el.addEventListener('pointerup', (e) => this.onUp(e), sig);
    el.addEventListener('pointercancel', (e) => this.onUp(e), sig);
    el.addEventListener('lostpointercapture', (e) => this.onUp(e), sig);
    window.addEventListener('keydown', (e) => { this.keys.add(e.code); this.combine(); }, sig);
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); this.combine(); }, sig);
    window.addEventListener('blur', () => { this.keys.clear(); this.combine(); }, sig);
    window.addEventListener('resize', () => { if (!this.stick) this.placeIdle(); }, sig);
  }

  /** 지난번 이후 카메라 구역에서 끈 거리 (픽셀) */
  consumeLook(): { dx: number; dy: number } {
    const out = { ...this.lookAcc };
    this.lookAcc.dx = 0;
    this.lookAcc.dy = 0;
    return out;
  }

  dispose(): void {
    this.abort.abort();
    this.base.remove();
  }

  private onDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = { x: e.clientX, y: e.clientY };
    const inLeft = p.x < window.innerWidth * this.leftFraction;
    if (inLeft && !this.stick) {
      // 조이스틱 받침이 화면 밖으로 나가지 않게 시작점을 안쪽으로 당긴다.
      const r = this.radius;
      const origin = {
        x: Math.min(Math.max(p.x, r + 8), window.innerWidth - r - 8),
        y: Math.min(Math.max(p.y, r + 8), window.innerHeight - r - 8),
      };
      this.stick = { id: e.pointerId, origin, last: p };
      this.base.classList.remove('pb-stick--idle');
      this.base.classList.add('pb-stick--active');
      this.placeBase(origin);
      this.updateStick(p);
    } else if (!inLeft && !this.lookPtr) {
      this.lookPtr = { id: e.pointerId, origin: p, last: p };
    } else {
      return;
    }
    this.el.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  private onMove(e: PointerEvent): void {
    const p = { x: e.clientX, y: e.clientY };
    if (this.stick && e.pointerId === this.stick.id) {
      this.updateStick(p);
    } else if (this.lookPtr && e.pointerId === this.lookPtr.id) {
      this.lookAcc.dx += p.x - this.lookPtr.last.x;
      this.lookAcc.dy += p.y - this.lookPtr.last.y;
      this.lookPtr.last = p;
    }
  }

  private onUp(e: PointerEvent): void {
    if (this.stick && e.pointerId === this.stick.id) {
      this.stick = null;
      this.stickMove = { x: 0, y: 0, mag: 0 };
      this.base.classList.remove('pb-stick--active');
      this.base.classList.add('pb-stick--idle');
      this.placeIdle();
      this.knob.style.transform = 'translate(-50%, -50%)';
      this.combine();
    } else if (this.lookPtr && e.pointerId === this.lookPtr.id) {
      this.lookPtr = null;
    }
  }

  private updateStick(p: Vec2): void {
    if (!this.stick) return;
    this.stick.last = p;
    this.stickMove = stickFromDrag(this.stick.origin, p, this.radius);
    let dx = p.x - this.stick.origin.x;
    let dy = p.y - this.stick.origin.y;
    const len = Math.hypot(dx, dy);
    if (len > this.radius) {
      dx = (dx / len) * this.radius;
      dy = (dy / len) * this.radius;
    }
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    this.combine();
  }

  private combine(): void {
    let x = this.stickMove.x;
    let y = this.stickMove.y;
    const k = this.keys;
    const kx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const ky = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (kx || ky) {
      const len = Math.hypot(kx, ky);
      const slow = k.has('ShiftLeft') || k.has('ShiftRight') ? 0.4 : 1;
      x = (kx / len) * slow;
      y = (ky / len) * slow;
    }
    this.move.x = x;
    this.move.y = y;
    this.move.mag = Math.min(1, Math.hypot(x, y));
  }

  private placeIdle(): void {
    // 쉬고 있을 때는 왼쪽 아래에 흐릿하게 보여 줘서 어디를 누르면 되는지 알려 준다.
    const r = this.radius;
    this.placeBase({ x: r + 40, y: window.innerHeight - r - 40 });
  }

  private placeBase(p: Vec2): void {
    this.base.style.left = `${p.x}px`;
    this.base.style.top = `${p.y}px`;
  }
}
