#!/usr/bin/env node
// 큰 동작 모음 파일(.gltf/.glb)에서 필요한 동작만 골라 작은 .glb로 만든다.
// 모델(메시)과 재질은 버리고 뼈대와 동작만 남긴다. 회전과 엉덩이 위치만 남겨 크기를 줄인다.
//
// 사용법: node scripts/pack-motions.mjs <원본.gltf|glb> <출력.glb> <동작이름1> <동작이름2> ...
// 예: Quaternius Universal Animation Library(CC0) → games/first-game/public/assets/motions/locomotion.glb
import { NodeIO } from '@gltf-transform/core';
import { prune, dedup } from '@gltf-transform/functions';

const [src, out, ...keep] = process.argv.slice(2);
if (!src || !out || keep.length === 0) {
  console.error('사용법: node scripts/pack-motions.mjs <원본> <출력.glb> <동작이름...>');
  process.exit(1);
}

const io = new NodeIO();
const doc = await io.read(src);
const root = doc.getRoot();

const names = root.listAnimations().map((a) => a.getName());
const missing = keep.filter((k) => !names.includes(k));
if (missing.length) {
  console.error(`없는 동작: ${missing.join(', ')}\n있는 동작: ${names.join(', ')}`);
  process.exit(1);
}

for (const anim of root.listAnimations()) {
  if (!keep.includes(anim.getName())) {
    anim.dispose();
    continue;
  }
  for (const ch of anim.listChannels()) {
    const path = ch.getTargetPath();
    const node = ch.getTargetNode();
    const isHips = /hips|pelvis/i.test(node?.getName() ?? '');
    if (path === 'rotation' || (path === 'translation' && isHips)) continue;
    ch.getSampler()?.dispose();
    ch.dispose();
  }
}

// 모델은 버리고 뼈대(노드)만 남긴다.
for (const node of root.listNodes()) {
  node.setMesh(null);
  node.setSkin(null);
}
for (const m of root.listMeshes()) m.dispose();
for (const s of root.listSkins()) s.dispose();

await doc.transform(dedup(), prune({ keepLeaves: true }));
await io.write(out, doc);
console.log(`✓ ${out} (${keep.length}개 동작)`);
