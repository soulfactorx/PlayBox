export interface ActionButtonOptions {
  /** 버튼에 보일 글자나 기호 */
  label: string;
  /** 화면 오른쪽·아래에서 떨어진 거리 (CSS 픽셀) */
  right: number;
  bottom: number;
  /** 지름 (CSS 픽셀) */
  size?: number;
  /** PC 확인용 키 (예: 'Space') */
  key?: string;
  /** 화면 읽기용 이름 */
  ariaLabel?: string;
}

/**
 * 화면 위 동그란 행동 버튼 (점프, 공격 등). 누른 순간을 consumePress()로 가져간다.
 * 버튼을 누른 손가락이 카메라 드래그로 새지 않게 pointerdown 전파를 막는다.
 */
export class ActionButton {
  readonly el: HTMLButtonElement;
  /** 지금 누르고 있는지 */
  held = false;
  private pressed = false;
  private readonly abort = new AbortController();

  constructor(parent: HTMLElement, opts: ActionButtonOptions) {
    const size = opts.size ?? 72;
    this.el = document.createElement('button');
    this.el.type = 'button';
    this.el.className = 'pb-action';
    this.el.textContent = opts.label;
    this.el.setAttribute('aria-label', opts.ariaLabel ?? opts.label);
    this.el.style.width = `${size}px`;
    this.el.style.height = `${size}px`;
    this.el.style.right = `calc(env(safe-area-inset-right, 0px) + ${opts.right}px)`;
    this.el.style.bottom = `calc(env(safe-area-inset-bottom, 0px) + ${opts.bottom}px)`;
    parent.appendChild(this.el);

    const sig = { signal: this.abort.signal };
    this.el.addEventListener(
      'pointerdown',
      (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.el.setPointerCapture?.(e.pointerId);
        this.press();
      },
      sig,
    );
    const release = () => {
      this.held = false;
      this.el.classList.remove('pb-action--down');
    };
    this.el.addEventListener('pointerup', release, sig);
    this.el.addEventListener('pointercancel', release, sig);
    this.el.addEventListener('lostpointercapture', release, sig);
    if (opts.key) {
      window.addEventListener('keydown', (e) => { if (e.code === opts.key && !e.repeat) this.press(); }, sig);
      window.addEventListener('keyup', (e) => { if (e.code === opts.key) release(); }, sig);
    }
  }

  /** 지난번 이후 눌렸으면 true (한 번만) */
  consumePress(): boolean {
    const p = this.pressed;
    this.pressed = false;
    return p;
  }

  dispose(): void {
    this.abort.abort();
    this.el.remove();
  }

  private press(): void {
    this.pressed = true;
    this.held = true;
    this.el.classList.add('pb-action--down');
  }
}
