#!/usr/bin/env node
// GitHub Pages에 올릴 사이트를 만든다.
// games/* 를 하나씩 빌드해 dist-site/<id>/ 에 넣고, dist-site/index.html 에 게임 목록(스튜디오 첫 화면)을 만든다.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const studio = JSON.parse(readFileSync(join(root, 'studio.json'), 'utf8'));
const out = join(root, 'dist-site');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const games = readdirSync(join(root, 'games'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(root, 'games', d.name, 'package.json')))
  .map((d) => {
    const dir = join(root, 'games', d.name);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    return {
      id: d.name,
      dir,
      version: pkg.version,
      title: pkg.playbox?.title ?? d.name,
      kind: pkg.playbox?.kind ?? 'game',
      description: pkg.playbox?.description ?? '',
      hasAndroid: existsSync(join(dir, 'android')),
    };
  });

for (const g of games) {
  console.log(`▶ ${g.id} 빌드`);
  execFileSync('npx', ['vite', 'build'], { cwd: g.dir, stdio: 'inherit' });
  cpSync(join(g.dir, 'dist'), join(out, g.id), { recursive: true });
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const repoUrl = `https://github.com/${studio.owner}/${studio.repo}`;
const cards = games
  .map((g) => {
    const tag = `${g.id}-v${g.version}`;
    const apk = `${repoUrl}/releases/download/${tag}/${studio.repo.toLowerCase()}-${tag}.apk`;
    return `<li class="card">
      <h2>${esc(g.title)}</h2>
      <p class="ver">${g.kind === 'tool' ? '스튜디오 도구 · ' : ''}v${esc(g.version)}</p>
      ${g.description ? `<p class="desc">${esc(g.description)}</p>` : ''}
      <a class="btn primary" href="./${esc(g.id)}/">${g.kind === 'tool' ? '열기' : '바로 플레이'}</a>
      ${g.hasAndroid ? `<a class="btn" href="${esc(apk)}">APK 받기</a>` : ''}
    </li>`;
  })
  .join('\n');

writeFileSync(
  join(out, 'index.html'),
  `<!doctype html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="theme-color" content="#0d0f14" />
<title>${esc(studio.name)}</title>
<style>
  body { margin: 0; padding: 24px 16px 48px; background: #0d0f14; color: #eef0f4; font: 16px/1.6 system-ui, -apple-system, 'Noto Sans KR', sans-serif; }
  main { max-width: 560px; margin: 0 auto; }
  h1 { font-size: 28px; margin: 8px 0 4px; }
  .sub { color: #9aa1ad; margin: 0 0 24px; }
  ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 12px; }
  .card { background: #181b22; border: 1px solid #262a33; border-radius: 14px; padding: 16px; }
  .card h2 { margin: 0; font-size: 20px; }
  .ver { margin: 2px 0 12px; color: #9aa1ad; font-size: 14px; }
  .desc { margin: -6px 0 12px; color: #c6cbd4; font-size: 14px; }
  .btn { display: inline-block; min-height: 44px; line-height: 44px; padding: 0 18px; margin: 0 8px 0 0; border-radius: 10px; color: #eef0f4; background: #262a33; text-decoration: none; font-weight: 600; }
  .btn.primary { background: #3d6fd8; }
  .tip { margin-top: 24px; color: #9aa1ad; font-size: 14px; }
</style>
</head>
<body>
<main>
  <h1>${esc(studio.name)}</h1>
  <p class="sub">나만의 게임 스튜디오</p>
  <ul>
${cards}
  </ul>
  <p class="tip">폰을 가로로 돌리고, 게임 오른쪽 위 ⛶ 버튼으로 전체화면을 켜면 가장 편해요.</p>
</main>
</body>
</html>
`,
);
// Pages에서 Jekyll 처리를 끄기
writeFileSync(join(out, '.nojekyll'), '');
console.log(`✔ dist-site 완성 (게임 ${games.length}개)`);
