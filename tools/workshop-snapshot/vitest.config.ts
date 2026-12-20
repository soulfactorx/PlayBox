import { defineConfig } from 'vitest/config';

// 캐릭터 공방에서 만든 캐릭터를 GPU 없이 그림(PNG)으로 찍어 보는 도구. `npm run snapshot:workshop`
export default defineConfig({
  test: {
    include: ['tools/workshop-snapshot/*.snap.ts'],
    environment: 'node',
    testTimeout: 600_000,
  },
});
