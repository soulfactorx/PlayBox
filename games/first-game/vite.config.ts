import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

// `vite build`            → dist/      (GitHub Pages용, 상대 경로)
// `vite build --mode app` → dist-app/  (안드로이드 앱 안에 넣는 판)
export default defineConfig(({ mode }) => ({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_TARGET__: JSON.stringify(mode === 'app' ? 'app' : 'web'),
  },
  build: {
    outDir: mode === 'app' ? 'dist-app' : 'dist',
    chunkSizeWarningLimit: 2000,
  },
  server: { host: true },
}));
