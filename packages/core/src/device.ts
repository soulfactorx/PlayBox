/** 앱(APK) 안에서 돌고 있는지. Capacitor가 넣어 주는 전역 값으로 판단한다. */
export function isNativeApp(): boolean {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return !!cap?.isNativePlatform?.();
}

/**
 * 게임 화면에서 브라우저 기본 동작(길게 눌러 메뉴, 두 번 눌러 확대, 당겨서 새로고침)을 막는다.
 * 웹에서는 전체화면 버튼도 붙인다 (앱은 처음부터 전체화면).
 */
export function setupGamePage(opts: { fullscreenButton?: boolean } = {}): void {
  document.documentElement.classList.add('pb-game');
  const stop = (e: Event) => e.preventDefault();
  document.addEventListener('contextmenu', stop);
  document.addEventListener('gesturestart', stop);
  document.addEventListener('dblclick', stop);
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

  if ((opts.fullscreenButton ?? true) && !isNativeApp() && document.fullscreenEnabled) {
    const btn = document.createElement('button');
    btn.className = 'pb-fullscreen';
    btn.type = 'button';
    btn.textContent = '⛶';
    btn.setAttribute('aria-label', '전체화면');
    btn.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else {
          await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
          // 가로로 돌려 고정 (지원하는 브라우저만)
          const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          await orientation.lock?.('landscape').catch(() => undefined);
        }
      } catch {
        /* 지원하지 않으면 조용히 무시 */
      }
    });
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(btn);
  }
}

/** 게임이 시작하지 못했을 때 화면에 이유를 보여 준다. 폰 화면을 찍어 보내면 원인을 찾기 쉽다. */
export function showStartError(err: unknown): void {
  console.error(err);
  const box = document.createElement('div');
  box.className = 'pb-error';
  const msg = err instanceof Error ? err.message : String(err);
  const support = (err as { support?: Record<string, boolean> } | null)?.support;
  const detail = support
    ? `\n\nWebGPU ${support.webgpu ? '있음' : '없음'} · WebGL2 ${support.webgl2 ? '있음' : '없음'} · WebGL ${support.webgl ? '있음' : '없음'}` +
      '\n크롬 설정에서 하드웨어 가속이 켜져 있는지 확인해 주세요.'
    : '';
  box.textContent = `게임을 시작하지 못했어요.\n${msg}${detail}`;
  document.body.appendChild(box);
}
