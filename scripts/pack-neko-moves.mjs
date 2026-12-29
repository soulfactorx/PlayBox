// neko-animator의 닌자 동작(public/characters/ninja.glb + ninja.json, MIT)을 VRM 뼈대용 키 포즈 파일로 바꾼다.
//   node scripts/pack-neko-moves.mjs <neko-animator 폴더> <나올 파일.json>
// 키는 그대로 두고 값만 "T자에서 얼마나 돌았는지"로 바꾸므로, 캐릭터 비율이 달라도 자연스럽게 풀린다.
import { readFileSync, writeFileSync } from 'node:fs';

const [, , src, out] = process.argv;
const glb = readFileSync(`${src}/public/characters/ninja.glb`);
const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
const data = JSON.parse(readFileSync(`${src}/public/characters/ninja.json`, 'utf8'));

const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
const qrot = (q, v) => qmul(qmul(q, [...v, 0]), qinv(q)).slice(0, 3);
const round = (v, d) => v.map((x) => Number(x.toFixed(d)));

// 처음 자세의 월드 회전과 자리
const nodes = json.nodes;
const parent = new Map();
nodes.forEach((n, i) => n.children?.forEach((c) => parent.set(c, i)));
const world = (i) => {
  const n = nodes[i], p = parent.get(i);
  const q = n.rotation ?? [0, 0, 0, 1], t = n.translation ?? [0, 0, 0], s = n.scale?.[0] ?? 1;
  if (p === undefined) return { q, t, s };
  const w = world(p);
  return { q: qmul(w.q, q), t: qrot(w.q, t.map((x) => x * w.s)).map((x, k) => x + w.t[k]), s: w.s * s };
};
const idx = new Map(nodes.map((n, i) => [(n.name ?? '').replace(/[^A-Za-z0-9]/g, ''), i]));

const MAP = { Hips: 'hips', Spine: 'spine', Spine1: 'chest', Spine2: 'upperChest', Neck: 'neck', Head: 'head' };
for (const [S, s] of [['Left', 'left'], ['Right', 'right']]) {
  for (const [a, b] of [['Shoulder', 'Shoulder'], ['Arm', 'UpperArm'], ['ForeArm', 'LowerArm'], ['Hand', 'Hand'], ['UpLeg', 'UpperLeg'], ['Leg', 'LowerLeg'], ['Foot', 'Foot'], ['ToeBase', 'Toes']]) MAP[S + a] = s + b;
  for (const [f, v] of [['Index', 'Index'], ['Middle', 'Middle'], ['Ring', 'Ring'], ['Pinky', 'Little']]) ['Proximal', 'Intermediate', 'Distal'].forEach((p, k) => (MAP[`${S}Hand${f}${k + 1}`] = s + v + p));
  ['Metacarpal', 'Proximal', 'Distal'].forEach((p, k) => (MAP[`${S}HandThumb${k + 1}`] = `${s}Thumb${p}`));
}

const hipsRest = world(idx.get('mixamorigHips')).t;
const dist = (a, b) => Math.hypot(...a.map((x, k) => x - b[k]));
const footOf = (s) => world(idx.get(`mixamorig${s}Foot`));
const leg = (s) => dist(world(idx.get(`mixamorig${s}UpLeg`)).t, world(idx.get(`mixamorig${s}Leg`)).t) + dist(world(idx.get(`mixamorig${s}Leg`)).t, footOf(s).t);
const same = (a, b) => a.every((x, k) => Math.abs(x - b[k]) < 2e-4);
/** 값이 바뀌지 않는 키는 하나만 남긴다 */
const slim = (rows) => (rows.every((r) => same(r.slice(1, 5).filter((x) => typeof x === 'number'), rows[0].slice(1, 5).filter((x) => typeof x === 'number'))) ? [rows[0]] : rows);
const FACES = { blink: 'blink', smile: 'happy' };

// 서기·걷기·뛰기는 몸을 낮춘 닌자 자세라 공방에는 따로 만든 것(everyday-moves.ts)을 쓴다
const USE = ['Greeting', 'Count to five', 'Slash', 'Backflip'];
const clips = data.clips.filter((c) => USE.includes(c.name)).map((c) => {
  const turns = {}, faces = {};
  let hips = [];
  for (const [id, keys] of Object.entries(c.tracks)) {
    const at = id.lastIndexOf('|');
    const name = id.slice(0, at), ch = id.slice(at + 1);
    const e = (k) => (k.e === 'auto' ? [] : [k.e]);
    if (ch === 'w') {
      if (FACES[name]) faces[FACES[name]] = keys.map((k) => [k.f, ...round(k.v, 3), ...e(k)]);
      continue;
    }
    const bone = MAP[name.replace('mixamorig', '')];
    const i = idx.get(name);
    if (!bone || i === undefined) continue;
    const up = parent.get(i) === undefined ? { q: [0, 0, 0, 1], t: [0, 0, 0], s: 1 } : world(parent.get(i));
    if (ch === 'p') {
      if (bone === 'hips') hips = keys.map((k) => [k.f, ...round(qrot(up.q, k.v.map((x) => x * up.s)).map((x, a) => (x + up.t[a] - hipsRest[a]) / hipsRest[1]), 5), ...e(k)]);
      continue;
    }
    if (ch !== 'q') continue;
    const r = nodes[i].rotation ?? [0, 0, 0, 1];
    turns[bone] = slim(keys.map((k) => [k.f, ...round(qmul(qmul(up.q, qmul(k.v, qinv(r))), qinv(up.q)), 4), ...e(k)]));
    if (turns[bone].length === 1 && same(turns[bone][0].slice(1, 5), [0, 0, 0, 1])) delete turns[bone];
  }
  const pins = c.pins.filter((p) => p.limb.endsWith('foot')).map((p) => {
    const S = p.limb.startsWith('left') ? 'Left' : 'Right';
    const f = footOf(S);
    return { limb: `${S.toLowerCase()}Foot`, start: p.start, end: p.end, ease: p.ease, at: round(p.pos.map((x, k) => (x - f.t[k]) / leg(S)), 4), turn: round(p.lockRot ? qmul(p.rot, qinv(f.q)) : [0, 0, 0, 1], 4) };
  });
  return { name: c.name, fps: c.fps, length: c.length, loop: c.loop, hips, turns, pins, ...(Object.keys(faces).length ? { faces } : {}) };
});
const text = JSON.stringify({ format: 'playbox-moves', credit: 'Ninja animations from neko-animator (https://github.com/neko-legends/neko-animator), MIT License, Copyright (c) 2026 Neko Legends. Converted to VRM bones by PlayBox.', clips });
writeFileSync(out, text);
console.log(clips.map((c) => `${c.name}: 뼈 ${Object.keys(c.turns).length}, 발 고정 ${c.pins.length}`).join('\n'), `\n${(text.length / 1024) | 0}KB`);
