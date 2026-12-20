/** 불러오는 중 화면. set(0..1)로 막대를 채우고 done()으로 사라진다. */
export class LoadingOverlay {
  readonly el: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly text: HTMLDivElement;

  constructor(message: string, parent: HTMLElement = document.body) {
    this.el = document.createElement('div');
    this.el.className = 'pb-loading';
    this.text = document.createElement('div');
    this.text.textContent = message;
    const barWrap = document.createElement('div');
    barWrap.className = 'pb-loading__bar';
    this.bar = document.createElement('div');
    barWrap.appendChild(this.bar);
    this.el.append(this.text, barWrap);
    parent.appendChild(this.el);
  }

  set(progress: number, message?: string): void {
    this.bar.style.width = `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;
    if (message) this.text.textContent = message;
  }

  done(): void {
    this.el.classList.add('pb-loading--done');
    setTimeout(() => this.el.remove(), 400);
  }
}

/** 화면 위쪽에 잠깐 안내 글을 띄운다. */
export function toast(message: string, ms = 3500): void {
  const el = document.createElement('div');
  el.className = 'pb-toast';
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 400);
  }, ms);
}

/** 파일 고르기 창을 열고 고른 파일을 돌려준다. 취소하면 null. */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      resolve(input.files?.[0] ?? null);
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve(null);
      input.remove();
    });
    input.click();
  });
}
