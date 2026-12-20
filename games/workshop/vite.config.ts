import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

// `vite build` → dist/ (GitHub Pages용, 상대 경로). 공방은 웹에서만 쓴다 (앱 안에서는 파일 내려받기가 안 돼서).
export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 2000,
  },
  server: { host: true },
});
