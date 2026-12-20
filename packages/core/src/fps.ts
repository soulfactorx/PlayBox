/**
 * 화면 구석의 프레임 수 표시. 0.5초마다 평균 FPS와 그 사이 가장 느린 프레임을 보여 준다.
 * S25에서 숫자를 보고 알려 주면 성능을 판단할 수 있다.
 */
export class FpsMeter {
  readonly el: HTMLDivElement;
  private frames = 0;
  private acc = 0;
  private worst = 0;
  private extra = '';
  fps = 0;

  constructor(parent: HTMLElement = document.body) {
    this.el = document.createElement('div');
    this.el.className = 'pb-fps';
    parent.appendChild(this.el);
  }

  /** 프레임 수 옆에 붙일 정보 (예: 렌더러 종류, 버전) */
  setInfo(text: string): void {
    this.extra = text;
  }

  tick(dt: number): void {
    this.frames++;
    this.acc += dt;
    this.worst = Math.max(this.worst, dt);
    if (this.acc >= 0.5) {
      this.fps = Math.round(this.frames / this.acc);
      // 가장 느렸던 한 프레임을 FPS로 바꾼 값. 평균보다 클 수 없게 묶는다 (화면 주사율 오차 때문).
      const low = Math.min(this.fps, Math.round(1 / Math.max(this.worst, 0.001)));
      this.el.textContent = `${this.fps} FPS · 최저 ${low} · ${this.extra}`;
      this.el.dataset.level = this.fps >= 55 ? 'good' : this.fps >= 40 ? 'ok' : 'bad';
      this.frames = 0;
      this.acc = 0;
      this.worst = 0;
    }
  }
}
