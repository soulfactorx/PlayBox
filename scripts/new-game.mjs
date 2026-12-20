#!/usr/bin/env node
// 새 게임 만들기: templates/game 을 games/<id> 로 복사하고 이름을 채운다.
// 사용법: npm run new-game -- <게임-id> "<게임 제목>"
//   예)   npm run new-game -- boss-rush "보스 러시"
// 게임 id는 영어 소문자·숫자·하이픈. 주소(…/PlayBox/<id>/)와 릴리스 태그(<id>-v0.1.0)에 쓰인다.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const studio = JSON.parse(readFileSync(join(root, 'studio.json'), 'utf8'));

const [id, titleArg] = process.argv.slice(2);
if (!id || !/^[a-z][a-z0-9-]{1,30}$/.test(id)) {
  console.error('게임 id가 필요해요. 영어 소문자로 시작하고 소문자·숫자·하이픈만 써요.\n  예) npm run new-game -- boss-rush "보스 러시"');
  process.exit(1);
}
const title = titleArg || id;
const dest = join(root, 'games', id);
if (existsSync(dest)) {
  console.error(`games/${id} 가 이미 있어요.`);
  process.exit(1);
}

const javaSeg = id.replace(/-/g, '');
const appId = `${studio.appIdPrefix}.${javaSeg}`;
const tokens = {
  __GAME_ID__: id,
  __GAME_TITLE__: title,
  __APP_ID__: appId,
  __JAVA_PKG__: appId,
};

const skip = new Set(['node_modules', 'dist', 'dist-app', 'build', '.gradle']);
cpSync(join(root, 'templates', 'game'), dest, {
  recursive: true,
  filter: (src) => !src.split(/[\\/]/).some((part) => skip.has(part)),
});

const textExt = /\.(json|ts|html|md|css|gradle|xml|java|properties|txt|pro)$/;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      walk(p);
    } else if (textExt.test(name)) {
      let s = readFileSync(p, 'utf8');
      for (const [k, v] of Object.entries(tokens)) s = s.split(k).join(v);
      writeFileSync(p, s);
    }
  }
}
walk(dest);

// 자바 패키지 폴더 이름 바꾸기 (__JAVA_PKG_DIR__ → io/github/…/<id>)
const javaRoot = join(dest, 'android', 'app', 'src', 'main', 'java');
const placeholder = join(javaRoot, '__JAVA_PKG_DIR__');
if (existsSync(placeholder)) {
  const target = join(javaRoot, ...appId.split('.'));
  mkdirSync(dirname(target), { recursive: true });
  renameSync(placeholder, target);
}
// 혹시 남은 빈 폴더 정리
rmSync(join(dest, 'node_modules'), { recursive: true, force: true });

console.log(`games/${id} 를 만들었어요 (앱 ID ${appId}).`);
console.log(`- 저장소 루트에서 npm install 을 한 번 돌려 주세요.`);
console.log(`- 웹 주소: https://${studio.owner}.github.io/${studio.repo}/${id}/`);
console.log(`- 경로: ${relative(root, dest)}`);
