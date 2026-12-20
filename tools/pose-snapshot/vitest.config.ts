import { defineConfig } from 'vitest/config';

// GPU 없는 클라우드에서 캐릭터 자세를 그림(PNG)으로 찍어 보는 도구. `npm run snapshot`
export default defineConfig({
  test: {
    include: ['tools/pose-snapshot/*.snap.ts'],
    environment: 'node',
    testTimeout: 300_000,
  },
});
