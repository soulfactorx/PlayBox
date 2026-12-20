// 공방 화면을 만드는 작은 부품들 (버튼 줄, 색 견본, 슬라이더)
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function section(parent: HTMLElement, title: string, hint?: string): HTMLDivElement {
  const s = el('div', 'ws-sec');
  const h = el('div', 'ws-sec__title', title);
  if (hint) h.append(el('span', 'ws-sec__hint', hint));
  s.append(h);
  parent.append(s);
  return s;
}

/** 글자 버튼 여러 개 중 하나 고르기 */
export function chips<T extends string>(parent: HTMLElement, opts: [T, string][], value: T, onPick: (v: T) => void): void {
  const row = el('div', 'ws-chips');
  for (const [v, label] of opts) {
    const b = el('button', 'ws-chip' + (v === value ? ' is-on' : ''), label);
    b.type = 'button';
    b.addEventListener('click', () => {
      row.querySelectorAll('.ws-chip').forEach((x) => x.classList.remove('is-on'));
      b.classList.add('is-on');
      onPick(v);
    });
    row.append(b);
  }
  parent.append(row);
}

/** 버튼만 (누르면 바로 실행) */
export function buttons(parent: HTMLElement, items: { label: string; onClick: () => void; primary?: boolean; danger?: boolean }[]): HTMLDivElement {
  const row = el('div', 'ws-chips');
  for (const it of items) {
    const b = el('button', 'ws-chip' + (it.primary ? ' is-primary' : '') + (it.danger ? ' is-danger' : ''), it.label);
    b.type = 'button';
    b.addEventListener('click', it.onClick);
    row.append(b);
  }
  parent.append(row);
  return row;
}

/** 색 견본 + 직접 고르기 */
export function swatches(parent: HTMLElement, colors: string[], value: string, onPick: (c: string) => void, label?: string): void {
  const wrap = el('div', 'ws-swatches');
  if (label) wrap.append(el('span', 'ws-swatches__label', label));
  const mark = (c: string) =>
    wrap.querySelectorAll<HTMLElement>('.ws-sw').forEach((x) => x.classList.toggle('is-on', x.dataset.c === c.toLowerCase()));
  for (const c of colors) {
    const b = el('button', 'ws-sw');
    b.type = 'button';
    b.dataset.c = c.toLowerCase();
    b.style.background = c;
    b.setAttribute('aria-label', c);
    b.addEventListener('click', () => {
      mark(c);
      custom.value = c;
      onPick(c);
    });
    wrap.append(b);
  }
  const custom = el('input', 'ws-sw ws-sw--custom');
  custom.type = 'color';
  custom.value = value;
  custom.title = '직접 고르기';
  custom.addEventListener('input', () => {
    mark(custom.value);
    onPick(custom.value);
  });
  wrap.append(custom);
  mark(value);
  parent.append(wrap);
}

export interface SliderOpts {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  /** 왼쪽·오른쪽 끝 설명 */
  ends?: [string, string];
  format?: (v: number) => string;
  /** 끄는 동안 */
  onInput: (v: number) => void;
  /** 손을 뗐을 때 */
  onChange: (v: number) => void;
}

export function slider(parent: HTMLElement, o: SliderOpts): void {
  const wrap = el('label', 'ws-slider');
  const top = el('div', 'ws-slider__top');
  const name = el('span', 'ws-slider__name', o.label);
  const val = el('span', 'ws-slider__val');
  const fmt = o.format ?? ((v: number) => v.toFixed(2));
  val.textContent = fmt(o.value);
  top.append(name, val);
  const input = el('input');
  input.type = 'range';
  input.min = String(o.min);
  input.max = String(o.max);
  input.step = String(o.step ?? (o.max - o.min) / 100);
  input.value = String(o.value);
  input.addEventListener('input', () => {
    val.textContent = fmt(Number(input.value));
    o.onInput(Number(input.value));
  });
  input.addEventListener('change', () => o.onChange(Number(input.value)));
  wrap.append(top, input);
  if (o.ends) {
    const ends = el('div', 'ws-slider__ends');
    ends.append(el('span', '', o.ends[0]), el('span', '', o.ends[1]));
    wrap.append(ends);
  }
  parent.append(wrap);
}

export function toggle(parent: HTMLElement, label: string, value: boolean, onChange: (v: boolean) => void): void {
  const b = el('button', 'ws-chip ws-toggle' + (value ? ' is-on' : ''), `${label}: ${value ? '켬' : '끔'}`);
  b.type = 'button';
  b.addEventListener('click', () => {
    value = !value;
    b.classList.toggle('is-on', value);
    b.textContent = `${label}: ${value ? '켬' : '끔'}`;
    onChange(value);
  });
  parent.append(b);
}
