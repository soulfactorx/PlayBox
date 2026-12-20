import type { VRM } from '@pixiv/three-vrm';

/** 몇 초마다 저절로 눈을 깜빡이게 한다. 눈 깜빡임 표정이 없는 모델이면 아무 일도 하지 않는다. */
export class AutoBlink {
  private wait = 2 + Math.random() * 2;
  private t = -1;

  constructor(private readonly vrm: VRM) {}

  update(dt: number): void {
    const em = this.vrm.expressionManager;
    if (!em?.getExpression('blink')) return;
    if (this.t < 0) {
      this.wait -= dt;
      if (this.wait <= 0) this.t = 0;
      return;
    }
    this.t += dt;
    const dur = 0.16;
    // 빨리 감고 조금 천천히 뜬다
    const v = this.t < dur * 0.4 ? this.t / (dur * 0.4) : Math.max(0, 1 - (this.t - dur * 0.4) / (dur * 0.6));
    em.setValue('blink', v);
    if (this.t >= dur) {
      em.setValue('blink', 0);
      this.t = -1;
      this.wait = 2 + Math.random() * 3.5;
    }
  }
}
