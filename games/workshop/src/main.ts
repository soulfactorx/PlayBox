// 캐릭터 공방: 위쪽은 3D 미리보기, 아래쪽은 머리·얼굴·몸·옷·소품·저장 메뉴.
import '@playbox/core/style.css';
import './style.css';
import { HERO_KEY, LoadingOverlay, pickFile, showStartError, startLoop, storeGet, storeSet, toast, type SharedHero } from '@playbox/core';
import { cloneSpec, defaultSpec, normalizeSpec, type AvatarSpec, type CustomPartSpec } from './avatar/spec';
import { buildAvatar } from './avatar/model';
import { hasAnimeBase, loadBase } from './avatar/base';
import { AB_FILE, AB_TERMS, AB_URL } from './avatar/animebody/use';
import { TAPES, type TapeName } from './avatar/animebody/solve';
import { importBodyFile, openSavedBody, removeBodyFile } from './bodyfile';
import { writeVrm } from './avatar/vrm-writer';
import { ACTIONS, Preview, type ActionName, type Framing, type Pose } from './preview';
import { customExtras, importPart, removePart } from './custom';
import { CHAR_EXT, makeCharFile, readCharFile } from './charfile';
import { BODY_SCULPT, FACE_SCULPT, sv, type SculptDef, type SculptGroup } from './avatar/sculpt';
import { randomize } from './random';
import * as O from './options';
import { buttons, chips, el, section, slider, swatches, toggle } from './ui/kit';

interface Slot {
  id: string;
  name: string;
  spec: AvatarSpec;
  thumb?: string;
  updatedAt: number;
}

const SLOTS_KEY = 'workshop:chars';
const CURRENT_KEY = 'workshop:current';
type Tab = 'hair' | 'face' | 'body' | 'outfit' | 'acc' | 'save';
const TABS: [Tab, string][] = [['hair', '머리'], ['face', '얼굴'], ['body', '몸'], ['outfit', '옷'], ['acc', '소품'], ['save', '저장']];
const TAB_FRAMING: Record<Tab, Framing> = { hair: 'upper', face: 'face', body: 'full', outfit: 'full', acc: 'upper', save: 'full' };
let tabsEl: HTMLDivElement;

let spec: AvatarSpec = defaultSpec();
let slots: Slot[] = [];
let currentId = '';
let tab: Tab = 'hair';
const undoStack: string[] = [];
const redoStack: string[] = [];
let dragStart: string | null = null;
let lastVrm: ArrayBuffer | null = null;
/** 지금 몸을 줄자로 잰 값 (anime-body) */
let measured: { cm: Record<TapeName, number>; range: Record<TapeName, [number, number]> } | null = null;
let preview: Preview;
let panel: HTMLDivElement;
let undoBtn: HTMLButtonElement;
let redoBtn: HTMLButtonElement;

// ---------- 다시 만들기 (늦은 요청은 합쳐서 한 번만) ----------
let building = false;
let pending = false;
let warnedFailed = '';
async function rebuild(): Promise<void> {
  if (building) {
    pending = true;
    return;
  }
  building = true;
  try {
    do {
      pending = false;
      const s = cloneSpec(spec);
      const model = buildAvatar(s);
      showTape(model.tape && model.tapeRange ? { cm: model.tape, range: model.tapeRange } : null);
      const r = await customExtras(s.custom, model.skeleton);
      const failed = r.failed;
      lastVrm = writeVrm(model, { extras: r.extras });
      await preview.show(lastVrm, s.body.height);
      if (failed.length && failed.join() !== warnedFailed) {
        warnedFailed = failed.join();
        toast(`소품을 불러오지 못했어요: ${failed.join(', ')}`);
      }
    } while (pending);
  } catch (e) {
    console.error(e);
    toast(`캐릭터를 만들지 못했어요.\n${e instanceof Error ? e.message : String(e)}`, 6000);
  } finally {
    building = false;
  }
}

// ---------- 바꾸기·되돌리기 ----------
function snapshotSpec(): string {
  return JSON.stringify(spec);
}
/** 끄는 중(슬라이더)에는 기록 없이 바로 바꾸고 다시 만든다 */
function live(mut: (s: AvatarSpec) => void): void {
  if (dragStart === null) dragStart = snapshotSpec();
  mut(spec);
  void rebuild();
}
/** 한 번의 바꿈으로 기록한다 */
function commit(mut: (s: AvatarSpec) => void, rerender = false): void {
  const before = dragStart ?? snapshotSpec();
  dragStart = null;
  mut(spec);
  if (snapshotSpec() !== before) {
    undoStack.push(before);
    if (undoStack.length > 80) undoStack.shift();
    redoStack.length = 0;
  }
  updateUndo();
  void rebuild();
  scheduleSave();
  if (rerender) renderPanel();
}
function undo(): void {
  const prev = undoStack.pop();
  if (!prev) return;
  redoStack.push(snapshotSpec());
  spec = normalizeSpec(JSON.parse(prev));
  afterJump();
}
function redo(): void {
  const next = redoStack.pop();
  if (!next) return;
  undoStack.push(snapshotSpec());
  spec = normalizeSpec(JSON.parse(next));
  afterJump();
}
function afterJump(): void {
  renderTabs();
  updateUndo();
  void rebuild();
  scheduleSave();
  renderPanel();
}
function updateUndo(): void {
  undoBtn.disabled = !undoStack.length;
  redoBtn.disabled = !redoStack.length;
}

// ---------- 치수 (anime-body) ----------
const TAPE_LABEL: Record<TapeName, string> = { bust: '가슴둘레', waist: '허리둘레', hip: '엉덩이둘레', thigh: '허벅지', calf: '종아리', neck: '목둘레' };
let tapeOut: HTMLElement | null = null;
/** 잰 값이 처음 나오면 치수 칸을 그리고, 그다음부터는 숫자만 바꾼다 */
function showTape(m: typeof measured): void {
  const first = !measured !== !m;
  measured = m;
  if (first && tab === 'body' && dragStart === null) renderPanel();
  else if (tapeOut && m) tapeOut.textContent = tapeText(m.cm);
}
const tapeText = (cm: Record<TapeName, number>) => `지금 치수 · 가슴 ${cm.bust.toFixed(0)} · 허리 ${cm.waist.toFixed(0)} · 엉덩이 ${cm.hip.toFixed(0)}cm`;
/** 느낌으로 고치는 슬라이더를 움직이면, 같은 곳에 직접 적은 치수는 지운다 */
const TAPE_OF: Record<string, TapeName> = { waist: 'waist', hips: 'hip', thigh: 'thigh', calf: 'calf', neckThick: 'neck', chestWidth: 'bust' };

function renderBodyKind(P: HTMLElement): void {
  const b = spec.body;
  const s = section(P, '몸 만드는 방식');
  chips(s, [['basic', '기본 몸'], ['anime', '치수로 만드는 몸']] as ['basic' | 'anime', string][], b.base, (v) => {
    commit((x) => (x.body.base = v), true);
  });
  if (b.base !== 'anime') {
    s.append(el('p', 'ws-note', '"치수로 만드는 몸"은 anime-body라는 무료 3D 캐릭터 생성 기술을 써요. 눈과 입, 표정, 손가락이 훨씬 자연스럽고, 가슴·허리 둘레를 cm로 정할 수 있어요.'));
    return;
  }
  if (!hasAnimeBase()) {
    const how = el('ol', 'ws-steps');
    const one = el('li');
    const a = el('a', '', '모델 파일 받기 (64MB)');
    a.href = AB_FILE;
    a.target = '_blank';
    a.rel = 'noopener';
    one.append(a, ': 만든 사람의 공식 주소에서 body_gen.bin이 내려받아져요.');
    how.append(one, el('li', '', '아래 버튼을 눌러 "다운로드" 폴더의 body_gen.bin을 골라요. 한 번만 하면 돼요.'));
    s.append(el('p', 'ws-note', '이 폰에 모델 파일이 아직 없어서 지금은 기본 몸으로 보여요. 만든 사람이 파일을 다른 사이트에 올리지 못하게 정해서, 직접 받아 넣어야 해요.'), how);
    buttons(s, [{ label: '받은 파일 넣기', primary: true, onClick: () => void addBodyFile() }]);
    s.append(terms());
    return;
  }
  const t = section(P, '치수로 정하기 (cm)', '줄자로 잰 둘레예요');
  if (measured) {
    const m = measured;
    t.append((tapeOut = el('p', 'ws-note ws-tape', tapeText(m.cm))));
    for (const k of TAPES) {
      const [lo, hi] = m.range[k];
      sl(t, TAPE_LABEL[k], Math.ceil(lo * 2) / 2, Math.floor(hi * 2) / 2, () => b.tape[k] ?? m.cm[k], (x, v) => (x.body.tape[k] = v), { step: 0.5, format: (v) => `${v.toFixed(1)}cm` });
    }
    if (TAPES.some((k) => b.tape[k])) buttons(t, [{ label: '적은 치수 지우기', onClick: () => commit((x) => (x.body.tape = {}), true) }]);
  }
  t.append(terms());
}

function terms(): HTMLElement {
  const p = el('p', 'ws-note');
  const link = (label: string, href: string) => {
    const a = el('a', '', label);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
  };
  p.append('3D 모델: ', link('anime-body', AB_URL), ' (', link('모델 데이터 이용 조건 1.1', AB_TERMS), '). 이 몸으로 만든 .vrm에도 같은 조건이 붙어요. 게임이나 영상에 쓰는 것은 자유이고, 출처를 적어야 하고, .vrm 파일을 다른 사람에게 나눠 주거나 올리는 것은 안 돼요.');
  return p;
}

async function addBodyFile(): Promise<void> {
  const file = await pickFile('.bin,application/octet-stream');
  if (!file) return;
  const busy = new LoadingOverlay('모델 파일을 읽는 중… (조금 걸려요)');
  // 안내가 먼저 그려지게 한 박자 쉰다
  await new Promise((r) => setTimeout(r, 60));
  try {
    await importBodyFile(file);
    toast('넣었어요. 이제 치수로 만드는 몸을 쓸 수 있어요.\n받은 파일은 지워도 괜찮아요.', 5000);
    await rebuild();
    renderPanel();
  } catch (e) {
    toast(`파일을 넣지 못했어요.\n${e instanceof Error ? e.message : String(e)}`, 6000);
  } finally {
    busy.done();
  }
}

// ---------- 저장 (폰 안) ----------
let saveTimer = 0;
function scheduleSave(): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void saveNow(), 700);
}
async function saveNow(withThumb = false): Promise<void> {
  const slot = slots.find((s) => s.id === currentId);
  if (!slot) return;
  slot.spec = cloneSpec(spec);
  slot.name = spec.name;
  slot.updatedAt = Date.now();
  if (withThumb) slot.thumb = preview.snapshot() ?? slot.thumb;
  try {
    await storeSet(SLOTS_KEY, slots);
    localStorage.setItem(CURRENT_KEY, currentId);
  } catch (e) {
    console.warn('저장 실패', e);
  }
}
const newId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
async function switchTo(id: string): Promise<void> {
  await saveNow(true);
  const slot = slots.find((s) => s.id === id);
  if (!slot) return;
  currentId = id;
  spec = normalizeSpec(slot.spec);
  undoStack.length = 0;
  redoStack.length = 0;
  afterJump();
}

// ---------- 화면 ----------
function buildLayout(app: HTMLElement): void {
  app.className = 'ws';
  const view = el('div', 'ws-view');
  const tools = el('div', 'ws-tools');
  const left = el('div', 'ws-tools__group');
  const right = el('div', 'ws-tools__group');
  const mk = (label: string, title: string, fn: () => void) => {
    const b = el('button', 'ws-tool', label);
    b.type = 'button';
    b.title = title;
    b.addEventListener('click', fn);
    return b;
  };
  undoBtn = mk('↶', '되돌리기', undo);
  redoBtn = mk('↷', '다시하기', redo);
  let turned = false;
  const turn = () => {
    turned = !turned;
    preview.turnTo(turned ? Math.PI + 0.35 : 0.35);
  };
  right.append(undoBtn, redoBtn, mk('🎲', '무작위', () => commit((s) => Object.assign(s, randomize(s)), true)), mk('⟲', '뒤돌기', turn));
  const frameSel = el('div', 'ws-seg');
  const frames: [Framing, string][] = [['full', '전신'], ['upper', '상반신'], ['face', '얼굴']];
  for (const [f, label] of frames) {
    const b = el('button', 'ws-seg__b', label);
    b.type = 'button';
    b.dataset.f = f;
    b.addEventListener('click', () => setFraming(f));
    frameSel.append(b);
  }
  const poseSel = el('div', 'ws-seg');
  const poses: [Pose, string][] = [['idle', '서기'], ['walk', '걷기'], ['run', '달리기'], ['tpose', 'T자']];
  for (const [p, label] of poses) {
    const b = el('button', 'ws-seg__b' + (p === 'idle' ? ' is-on' : ''), label);
    b.type = 'button';
    b.addEventListener('click', () => {
      preview.pose = p;
      preview.stopAct();
      poseSel.querySelectorAll('.ws-seg__b').forEach((x) => x.classList.toggle('is-on', x === b));
    });
    poseSel.append(b);
  }
  left.append(frameSel);
  tools.append(left, right);
  const bottomTools = el('div', 'ws-tools ws-tools--bottom');
  const actSel = el('div', 'ws-seg ws-acts');
  actSel.hidden = true;
  for (const [name, label] of Object.entries(ACTIONS) as [ActionName, string][]) {
    const b = el('button', 'ws-seg__b', label);
    b.type = 'button';
    b.addEventListener('click', () => {
      setFraming('full');
      preview.act(name).catch((e) => {
        console.warn(e);
        toast('동작을 불러오지 못했어요. 인터넷 연결을 보고 다시 눌러 주세요.');
      });
    });
    actSel.append(b);
  }
  const actBtn = el('button', 'ws-seg__b', '동작');
  actBtn.type = 'button';
  actBtn.setAttribute('aria-expanded', 'false');
  actBtn.addEventListener('click', () => {
    actSel.hidden = !actSel.hidden;
    actBtn.setAttribute('aria-expanded', String(!actSel.hidden));
    actBtn.classList.toggle('is-open', !actSel.hidden);
  });
  poseSel.append(actBtn);
  bottomTools.append(actSel, poseSel);
  view.append(tools, bottomTools);

  tabsEl = el('div', 'ws-tabs');
  panel = el('div', 'ws-panel');
  app.append(view, tabsEl, panel);
  preview = new Preview(view);
  renderTabs();
}

function renderTabs(): void {
  const list = TABS;
  if (!list.some(([t]) => t === tab)) {
    tab = list[0][0];
    setFraming(TAB_FRAMING[tab]);
  }
  tabsEl.replaceChildren();
  for (const [t, label] of list) {
    const b = el('button', 'ws-tab' + (t === tab ? ' is-on' : ''), label);
    b.type = 'button';
    b.addEventListener('click', () => {
      tab = t;
      tabsEl.querySelectorAll('.ws-tab').forEach((x) => x.classList.toggle('is-on', x === b));
      setFraming(TAB_FRAMING[t]);
      renderPanel();
      panel.scrollTop = 0;
    });
    tabsEl.append(b);
  }
}

function setFraming(f: Framing): void {
  preview.setFraming(f);
  document.querySelectorAll<HTMLElement>('.ws-seg__b[data-f]').forEach((b) => b.classList.toggle('is-on', b.dataset.f === f));
}

/** 슬라이더 하나: 끄는 동안 바로 반영, 손을 떼면 기록 */
function sl(parent: HTMLElement, label: string, min: number, max: number, get: () => number, set: (s: AvatarSpec, v: number) => void, extra: { ends?: [string, string]; format?: (v: number) => string; step?: number } = {}) {
  slider(parent, {
    label, min, max, value: get(), ...extra,
    onInput: (v) => live((s) => set(s, v)),
    onChange: (v) => commit((s) => set(s, v)),
  });
}
const pct = (v: number) => `${Math.round(v * 100)}%`;
const fmtNum = (v: number) => (v > 0 ? '+' : '') + v.toFixed(2);

type FaceRegion = Exclude<SculptGroup, 'head' | 'torso' | 'arms' | 'legs'>;
const FACE_REGIONS: [FaceRegion, string][] = [['shape', '얼굴형'], ['eyes', '눈'], ['brows', '눈썹'], ['nose', '코'], ['mouth', '입·볼'], ['ears', '귀']];
const BODY_REGIONS: [SculptGroup, string][] = [['head', '머리·목'], ['torso', '몸통'], ['arms', '팔·손'], ['legs', '다리·발']];
let faceRegion: FaceRegion = 'shape';
let bodyRegion: SculptGroup = 'torso';

type NumKey = { [K in keyof AvatarSpec['face']]: AvatarSpec['face'][K] extends number ? K : never }[keyof AvatarSpec['face']];
interface Named {
  key: NumKey;
  label: string;
  min: number;
  max: number;
  ends?: [string, string];
  fmt?: (v: number) => string;
}
/** 부위마다 따로 이름이 있는 얼굴 값 (예전부터 있던 것) */
const FACE_NAMED: Partial<Record<FaceRegion, Named[]>> = {
  shape: [
    { key: 'jaw', label: '턱 너비', min: 0, max: 1, ends: ['갸름하게', '넓게'], fmt: pct },
    { key: 'chin', label: '턱 끝 모양', min: 0, max: 1, ends: ['둥글게', '뾰족하게'], fmt: pct },
    { key: 'cheek', label: '볼살', min: 0, max: 1, fmt: pct },
    { key: 'faceLength', label: '얼굴 길이', min: 0, max: 1, ends: ['짧게', '길게'], fmt: pct },
  ],
  eyes: [
    { key: 'eyeSize', label: '눈 크기', min: 0.7, max: 1.4, fmt: pct },
    { key: 'eyeRound', label: '눈 세로', min: 0, max: 1, ends: ['가늘게', '동그랗게'], fmt: pct },
    { key: 'eyeTilt', label: '눈꼬리 기울기', min: -1, max: 1, ends: ['처지게', '올라가게'] },
    { key: 'eyeGap', label: '눈 사이', min: 0.85, max: 1.15, ends: ['가깝게', '멀게'], fmt: pct },
    { key: 'eyeHeight', label: '눈 높이', min: -1, max: 1, ends: ['아래', '위'] },
    { key: 'irisSize', label: '눈동자 크기', min: 0.8, max: 1.25, fmt: pct },
    { key: 'lashes', label: '속눈썹', min: 0.5, max: 1.6, ends: ['연하게', '진하게'], fmt: pct },
  ],
  brows: [
    { key: 'browHeight', label: '눈썹 높이', min: -1, max: 1, ends: ['아래', '위'] },
    { key: 'browThick', label: '눈썹 두께', min: 0.6, max: 1.8, fmt: pct },
  ],
  nose: [{ key: 'nose', label: '콧날', min: 0, max: 1.5, ends: ['없음', '또렷하게'], fmt: pct }],
  mouth: [
    { key: 'mouthSize', label: '입 크기', min: 0.6, max: 1.5, fmt: pct },
    { key: 'mouthHeight', label: '입 높이', min: -1, max: 1, ends: ['아래', '위'] },
  ],
};

/** 세밀 조정 슬라이더 하나 */
function sculptSlider(parent: HTMLElement, d: SculptDef, where: 'face' | 'body'): void {
  const get = () => sv(where === 'face' ? spec.face.sculpt : spec.body.sculpt, d.key);
  const set = (x: AvatarSpec, v: number) => {
    (where === 'face' ? x.face.sculpt : x.body.sculpt)[d.key] = v;
    if (where === 'body' && TAPE_OF[d.key]) delete x.body.tape[TAPE_OF[d.key]];
  };
  sl(parent, d.label, d.min, d.max, get, set, {
    ends: d.ends,
    format: d.show === 'pct' ? pct : fmtNum,
    step: (d.max - d.min) / 100,
  });
}

function resetFaceRegion(r: FaceRegion): void {
  const d = defaultSpec().face;
  commit((x) => {
    for (const n of FACE_NAMED[r] ?? []) (x.face[n.key] as number) = d[n.key] as number;
    for (const q of FACE_SCULPT.filter((q) => q.group === r)) delete x.face.sculpt[q.key];
    if (r === 'eyes') x.face.eyeStyle = d.eyeStyle;
    if (r === 'brows') x.face.brow = d.brow;
    if (r === 'nose') x.face.noseStyle = d.noseStyle;
    if (r === 'mouth') x.face.mouth = d.mouth;
  }, true);
}

function renderPanel(): void {
  panel.replaceChildren();
  tapeOut = null;
  const P = panel;
  const h = spec.hair, f = spec.face, b = spec.body, o = spec.outfit;
  switch (tab) {
    case 'hair': {
      let s = section(P, '한 번에 고르기', '아래에서 부분마다 더 바꿀 수 있어요');
      buttons(s, O.HAIR_LOOKS.map((l) => ({ label: l.label, onClick: () => commit((x) => Object.assign(x.hair, l.set), true) })));
      s = section(P, '머리 색');
      swatches(s, O.HAIR_COLORS, h.color, (c) => commit((x) => (x.hair.color = c)));
      s = section(P, '앞머리');
      chips(s, O.BANGS, h.bangs, (v) => commit((x) => (x.hair.bangs = v)));
      sl(s, '앞머리 길이', 0, 1, () => h.bangsLength, (x, v) => (x.hair.bangsLength = v), { ends: ['짧게', '눈 덮게'], format: pct });
      s = section(P, '뒷머리');
      chips(s, O.BACK, h.back, (v) => commit((x) => (x.hair.back = v)));
      sl(s, '길이', 0, 1, () => h.length, (x, v) => (x.hair.length = v), { ends: ['짧게', '허리까지'], format: pct });
      s = section(P, '묶은 머리');
      chips(s, O.TAIL, h.tail, (v) => commit((x) => (x.hair.tail = v), true));
      if (h.tail !== 'none') {
        if (h.tail !== 'bun' && h.tail !== 'double-bun') sl(s, '묶은 머리 길이', 0, 1, () => h.tailLength, (x, v) => (x.hair.tailLength = v), { ends: ['짧게', '길게'], format: pct });
        swatches(s, O.CLOTH_COLORS, h.tieColor, (c) => commit((x) => (x.hair.tieColor = c)), '머리끈');
      }
      s = section(P, '옆머리', '귀 앞으로 내려오는 머리');
      chips(s, O.SIDE, h.side, (v) => commit((x) => (x.hair.side = v)));
      s = section(P, '바보털', '정수리에 튀어나온 머리카락');
      chips(s, O.AHOGE, h.ahoge, (v) => commit((x) => (x.hair.ahoge = v)));
      s = section(P, '숱');
      sl(s, '머리 부피', 0, 1, () => h.volume, (x, v) => (x.hair.volume = v), { ends: ['차분하게', '풍성하게'], format: pct });
      break;
    }
    case 'face': {
      const s0 = section(P, '고칠 부위', '고른 부위의 조정만 보여요');
      chips(s0, FACE_REGIONS, faceRegion, (v) => {
        faceRegion = v;
        renderPanel();
      });
      const label = FACE_REGIONS.find(([k]) => k === faceRegion)?.[1] ?? '';
      const s = section(P, label);
      const named = FACE_NAMED[faceRegion] ?? [];
      switch (faceRegion) {
        case 'eyes':
          chips(s, O.EYES, f.eyeStyle, (v) => commit((x) => (x.face.eyeStyle = v)));
          break;
        case 'brows':
          chips(s, O.BROWS, f.brow, (v) => commit((x) => (x.face.brow = v)));
          break;
        case 'nose':
          chips(s, O.NOSES, f.noseStyle, (v) => commit((x) => (x.face.noseStyle = v)));
          break;
        case 'mouth':
          chips(s, O.MOUTHS, f.mouth, (v) => commit((x) => (x.face.mouth = v)));
          break;
      }
      for (const n of named) sl(s, n.label, n.min, n.max, () => f[n.key] as number, (x, v) => ((x.face[n.key] as number) = v), { ends: n.ends, format: n.fmt ?? fmtNum });
      for (const d of FACE_SCULPT.filter((x) => x.group === faceRegion)) sculptSlider(s, d, 'face');
      if (faceRegion === 'eyes') {
        const c = section(P, '눈동자 색');
        swatches(c, O.EYE_COLORS, f.iris, (col) => commit((x) => (x.face.iris = col)));
        toggle(c, '양쪽 다른 색(오드아이)', !!f.iris2, (on) => commit((x) => (x.face.iris2 = on ? O.EYE_COLORS[(O.EYE_COLORS.indexOf(x.face.iris) + 3) % O.EYE_COLORS.length] : ''), true));
        if (f.iris2) swatches(c, O.EYE_COLORS, f.iris2, (col) => commit((x) => (x.face.iris2 = col)), '오른쪽 눈');
      }
      if (faceRegion === 'mouth') toggle(s, '볼 홍조', f.blush, (on) => commit((x) => (x.face.blush = on)));
      buttons(s, [{ label: `${label} 처음으로`, onClick: () => resetFaceRegion(faceRegion) }]);
      const e = section(P, '표정 미리보기', '게임에서도 쓸 수 있게 파일에 들어가요');
      chips(e, [['none', '기본'], ['happy', '웃음'], ['angry', '화남'], ['sad', '슬픔'], ['surprised', '놀람']] as [string, string][], preview.expression, (v) => preview.setExpression(v));
      break;
    }
    case 'body': {
      renderBodyKind(P);
      let s = section(P, '몸 비율', '바꾸면 머리 크기와 다리 길이가 같이 바뀌어요');
      sl(s, '등신', 2.5, 8, () => b.heads, (x, v) => (x.body.heads = v), { ends: ['꼬마', '늘씬'], format: (v) => `${v.toFixed(1)}등신`, step: 0.1 });
      sl(s, '키', 1.0, 1.95, () => b.height, (x, v) => (x.body.height = v), { format: (v) => `${Math.round(v * 100)}cm`, step: 0.01 });
      sl(s, '체형', 0, 1, () => b.masculine, (x, v) => (x.body.masculine = v), { ends: ['여성', '남성'], format: pct });
      sl(s, '다리 길이', 0.85, 1.15, () => b.legs, (x, v) => (x.body.legs = v), { format: pct });
      sl(s, '몸 굵기', 0.8, 1.25, () => b.build, (x, v) => { x.body.build = v; x.body.tape = {}; }, { ends: ['가늘게', '튼튼하게'], format: pct });
      if (b.masculine < 0.7) sl(s, '가슴', 0, 1, () => b.bust, (x, v) => { x.body.bust = v; delete x.body.tape.bust; }, { format: pct });
      s = section(P, '피부색');
      swatches(s, O.SKIN_COLORS, b.skin, (c) => commit((x) => (x.body.skin = c)));
      s = section(P, '자세히 고치기', '부위를 고르면 그 부위 조정만 보여요');
      chips(s, BODY_REGIONS, bodyRegion, (v) => {
        bodyRegion = v;
        renderPanel();
      });
      for (const d of BODY_SCULPT.filter((x) => x.group === bodyRegion)) sculptSlider(s, d, 'body');
      buttons(s, [
        {
          label: `${BODY_REGIONS.find(([k]) => k === bodyRegion)?.[1]} 처음으로`,
          onClick: () => commit((x) => {
            for (const d of BODY_SCULPT.filter((q) => q.group === bodyRegion)) delete x.body.sculpt[d.key];
          }, true),
        },
      ]);
      break;
    }
    case 'outfit': {
      let s = section(P, '상의');
      chips(s, O.TOPS, o.top, (v) => commit((x) => (x.outfit.top = v), true));
      swatches(s, O.CLOTH_COLORS, o.topColor, (c) => commit((x) => (x.outfit.topColor = c)), '색');
      if (o.top === 'sailor' || o.top === 'long' || o.top === 'hoodie') swatches(s, O.CLOTH_COLORS, o.accentColor, (c) => commit((x) => (x.outfit.accentColor = c)), '포인트');
      s = section(P, o.top === 'dress' ? '치마 모양 (원피스)' : '하의');
      chips(s, O.BOTTOMS, o.bottom, (v) => commit((x) => (x.outfit.bottom = v)));
      if (o.top !== 'dress' || o.bottom === 'shorts' || o.bottom === 'pants') swatches(s, O.CLOTH_COLORS, o.bottomColor, (c) => commit((x) => (x.outfit.bottomColor = c)), '색');
      s = section(P, '양말·스타킹');
      chips(s, O.LEGWEAR, o.legwear, (v) => commit((x) => (x.outfit.legwear = v)));
      swatches(s, ['#22232a', '#f4f5f8', '#2c3e78', '#7a2338', '#f08bb8', '#9aa0ad', '#e8d9c8'], o.legwearColor, (c) => commit((x) => (x.outfit.legwearColor = c)), '색');
      s = section(P, '신발');
      chips(s, O.SHOES, o.shoes, (v) => commit((x) => (x.outfit.shoes = v)));
      swatches(s, ['#4a2f25', '#22232a', '#f4f5f8', '#7a2338', '#c98a4a', '#e04848', '#3a5fa0'], o.shoesColor, (c) => commit((x) => (x.outfit.shoesColor = c)), '색');
      break;
    }
    case 'acc': {
      let s = section(P, '머리 장식');
      chips(s, O.HEAD_ACC, o.head, (v) => commit((x) => (x.outfit.head = v)));
      swatches(s, O.CLOTH_COLORS, o.headColor, (c) => commit((x) => (x.outfit.headColor = c)), '색');
      s = section(P, '목 장식');
      chips(s, O.NECK_ACC, o.neck, (v) => commit((x) => (x.outfit.neck = v)));
      renderCustomParts(section(P, '내 소품 넣기', '.glb 파일'));
      break;
    }
    case 'save':
      renderSave(P);
      break;
  }
}

const BONES: [CustomPartSpec['bone'], string][] = [['head', '머리'], ['upperChest', '가슴'], ['hips', '허리'], ['leftHand', '왼손'], ['rightHand', '오른손']];

function renderCustomParts(s: HTMLElement): void {
  s.append(el('p', 'ws-note', '폰에 있는 .glb 3D 파일(모자, 날개, 무기 등)을 골라 캐릭터에 붙여요. 저작권이 괜찮은 것(직접 만든 것, CC0·CC BY 같은 무료 라이선스)만 넣어 주세요. 파일은 이 폰에만 저장돼요.'));
  buttons(s, [
    {
      label: '+ 소품 파일 고르기',
      primary: true,
      onClick: async () => {
        const file = await pickFile('.glb,model/gltf-binary');
        if (!file) return;
        const busy = new LoadingOverlay(`${file.name} 읽는 중…`);
        try {
          const { spec: part, triangles } = await importPart(file);
          commit((x) => x.custom.push(part), true);
          toast(`${part.name}을(를) 머리에 붙였어요 (삼각형 ${triangles.toLocaleString()}개).\n아래에서 붙일 곳과 크기를 바꿀 수 있어요.`, 5000);
        } catch (e) {
          toast(`소품을 넣지 못했어요.\n${e instanceof Error ? e.message : String(e)}`, 6000);
        } finally {
          busy.done();
        }
      },
    },
  ]);
  spec.custom.forEach((p, i) => {
    const card = el('div', 'ws-card');
    card.append(el('div', 'ws-card__title', p.name));
    chips(card, BONES, p.bone, (v) => commit((x) => (x.custom[i].bone = v)));
    const at = (k: 0 | 1 | 2) => (x: AvatarSpec, v: number) => (x.custom[i].offset[k] = v);
    sl(card, '위아래', -0.4, 0.4, () => p.offset[1], at(1), { format: (v) => `${Math.round(v * 100)}cm`, step: 0.005 });
    sl(card, '앞뒤', -0.4, 0.4, () => p.offset[2], at(2), { format: (v) => `${Math.round(v * 100)}cm`, step: 0.005 });
    sl(card, '좌우', -0.4, 0.4, () => p.offset[0], at(0), { format: (v) => `${Math.round(v * 100)}cm`, step: 0.005 });
    const base = p.scale;
    sl(card, '크기', Math.log(0.2), Math.log(5), () => 0, (x, v) => (x.custom[i].scale = base * Math.exp(v)), { format: (v) => `${Math.round(Math.exp(v) * 100)}%`, step: 0.01 });
    const rot = (k: 0 | 1 | 2) => (x: AvatarSpec, v: number) => (x.custom[i].rotation[k] = v);
    sl(card, '좌우로 돌리기', -180, 180, () => p.rotation[1], rot(1), { format: (v) => `${Math.round(v)}°`, step: 1 });
    sl(card, '앞뒤로 기울이기', -180, 180, () => p.rotation[0], rot(0), { format: (v) => `${Math.round(v)}°`, step: 1 });
    sl(card, '옆으로 기울이기', -180, 180, () => p.rotation[2], rot(2), { format: (v) => `${Math.round(v)}°`, step: 1 });
    buttons(card, [
      {
        label: '빼기',
        danger: true,
        onClick: () => {
          const id = p.id;
          commit((x) => x.custom.splice(i, 1), true);
          // 다른 캐릭터나 되돌리기에서 쓸 수 있으니 파일은 어디에도 안 쓰일 때만 지운다
          if (!slots.some((sl) => sl.id !== currentId && sl.spec.custom.some((c) => c.id === id))) void removePart(id);
        },
      },
    ]);
    s.append(card);
  });
}

function renderSave(P: HTMLElement): void {
  let s = section(P, '이름');
  const name = el('input', 'ws-input');
  name.value = spec.name;
  name.maxLength = 30;
  name.addEventListener('change', () => commit((x) => (x.name = name.value.trim() || '이름 없음')));
  s.append(name);

  s = section(P, '게임에 넣기');
  buttons(s, [
    { label: '게임에서 쓰기', primary: true, onClick: () => void useInGame() },
    { label: '.vrm 내려받기', onClick: () => download() },
  ]);
  s.append(el('p', 'ws-note', '"게임에서 쓰기"는 웹 게임(바로 플레이)의 주인공을 바로 바꿔요. APK 게임에서는 .vrm을 내려받은 뒤, 게임의 "캐릭터 바꾸기"에서 그 파일을 골라 주세요.'));

  if (spec.body.base === 'anime' && hasAnimeBase()) s.append(terms());

  s = section(P, '내 캐릭터', '폰에 저장돼요');
  buttons(s, [
    {
      label: '+ 새 캐릭터',
      onClick: async () => {
        await saveNow(true);
        const sp = defaultSpec();
        sp.name = `캐릭터 ${slots.length + 1}`;
        if (hasAnimeBase()) sp.body.base = 'anime';
        const slot: Slot = { id: newId(), name: sp.name, spec: sp, updatedAt: Date.now() };
        slots.unshift(slot);
        await switchTo(slot.id);
      },
    },
    {
      label: '복제',
      onClick: async () => {
        await saveNow(true);
        const sp = cloneSpec(spec);
        sp.name = `${spec.name} 복사`;
        const slot: Slot = { id: newId(), name: sp.name, spec: sp, updatedAt: Date.now() };
        slots.unshift(slot);
        await switchTo(slot.id);
      },
    },
    {
      label: '처음 모습으로',
      onClick: () => commit((x) => {
        const d = defaultSpec();
        d.body.base = x.body.base;
        Object.assign(x, { ...d, name: x.name, custom: x.custom });
      }, true),
    },
  ]);

  s = section(P, '캐릭터 파일 (.pbchar)', '공방 전용');
  buttons(s, [
    { label: '💾 캐릭터 파일로 저장', primary: true, onClick: () => void saveCharFile() },
    { label: '📂 캐릭터 파일 열기', onClick: () => void openCharFile() },
  ]);
  s.append(el('p', 'ws-note', '캐릭터 파일에는 모든 선택과 슬라이더, 색, 직접 넣은 소품까지 들어가요. 다시 열면 그대로 이어서 꾸밀 수 있고, 다른 폰으로 옮기거나 백업할 때도 써요. .vrm은 게임에 넣는 결과물이라 공방에서 다시 열지 않아요.'));
  const list = el('div', 'ws-slots');
  for (const slot of slots) {
    const row = el('div', 'ws-slot' + (slot.id === currentId ? ' is-on' : ''));
    const img = el('div', 'ws-slot__img');
    if (slot.thumb) img.style.backgroundImage = `url(${slot.thumb})`;
    const info = el('div', 'ws-slot__info');
    info.append(el('div', 'ws-slot__name', slot.id === currentId ? `${spec.name} (지금)` : slot.name), el('div', 'ws-slot__date', new Date(slot.updatedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })));
    row.append(img, info);
    if (slot.id !== currentId) {
      const open = el('button', 'ws-chip', '열기');
      open.type = 'button';
      open.addEventListener('click', () => void switchTo(slot.id));
      const del = el('button', 'ws-chip is-danger', '지우기');
      del.type = 'button';
      del.addEventListener('click', async () => {
        if (!confirm(`${slot.name}을(를) 지울까요? 되돌릴 수 없어요.`)) return;
        slots = slots.filter((x) => x.id !== slot.id);
        await storeSet(SLOTS_KEY, slots);
        renderPanel();
      });
      row.append(open, del);
    }
    list.append(row);
  }
  s.append(list);
  if (hasAnimeBase()) buttons(section(P, '치수로 만드는 몸', '이 폰에 모델 파일이 있어요'), [{ label: '모델 파일 빼기', danger: true, onClick: () => void dropBodyFile() }]);
  P.append(el('p', 'ws-note ws-ver', `캐릭터 공방 v${__APP_VERSION__} · 바꾼 내용은 저절로 저장돼요.`));
}

async function dropBodyFile(): Promise<void> {
  if (!confirm('이 폰에서 anime-body 모델 파일을 뺄까요? 이 몸으로 만든 캐릭터는 기본 몸으로 보이고, 파일을 다시 넣으면 돌아와요.')) return;
  await removeBodyFile();
  await rebuild();
  renderPanel();
}

async function saveCharFile(): Promise<void> {
  try {
    const { blob, missing } = await makeCharFile(cloneSpec(spec));
    const url = URL.createObjectURL(blob);
    const a = el('a');
    a.href = url;
    a.download = fileName(CHAR_EXT);
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast(`${fileName(CHAR_EXT)}을(를) 저장했어요.\n폰의 "다운로드" 폴더에 있어요.${missing.length ? `\n이 폰에 없는 소품은 빠졌어요: ${missing.join(', ')}` : ''}`, 5000);
  } catch (e) {
    toast(`저장하지 못했어요.\n${e instanceof Error ? e.message : String(e)}`, 6000);
  }
}

async function openCharFile(): Promise<void> {
  const file = await pickFile(`${CHAR_EXT},.json,application/json,application/octet-stream,text/plain`);
  if (!file) return;
  const busy = new LoadingOverlay(`${file.name} 여는 중…`);
  try {
    const opened = await readCharFile(file);
    await saveNow(true);
    const slot: Slot = { id: newId(), name: opened.name, spec: opened, updatedAt: Date.now() };
    slots.unshift(slot);
    await storeSet(SLOTS_KEY, slots);
    await switchTo(slot.id);
    toast(`${opened.name}을(를) 열었어요. 이어서 꾸밀 수 있어요.`);
  } catch (e) {
    toast(`파일을 열지 못했어요.\n${e instanceof Error ? e.message : String(e)}`, 6000);
  } finally {
    busy.done();
  }
}

function fileName(ext = '.vrm'): string {
  return `${(spec.name || 'character').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}${ext}`;
}

function download(): void {
  if (!lastVrm) return toast('캐릭터를 만드는 중이에요. 잠시 뒤에 다시 눌러 주세요.');
  const url = URL.createObjectURL(new Blob([lastVrm], { type: 'model/gltf-binary' }));
  const a = el('a');
  a.href = url;
  a.download = fileName();
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  toast(`${fileName()}을(를) 내려받았어요.\n폰의 "다운로드" 폴더에 있어요.`);
}

async function useInGame(): Promise<void> {
  if (!lastVrm) return toast('캐릭터를 만드는 중이에요. 잠시 뒤에 다시 눌러 주세요.');
  try {
    await saveNow(true);
    const hero: SharedHero = { name: spec.name, vrm: lastVrm.slice(0), savedAt: Date.now() };
    await storeSet(HERO_KEY, hero);
    toast(`${spec.name}을(를) 게임 주인공으로 정했어요. 게임을 열게요.`);
    setTimeout(() => (location.href = '../first-game/'), 900);
  } catch (e) {
    toast(`게임에 넘기지 못했어요.\n${e instanceof Error ? e.message : String(e)}`, 6000);
  }
}

async function main(): Promise<void> {
  const app = document.getElementById('app')!;
  const loading = new LoadingOverlay('캐릭터 공방을 여는 중…');
  buildLayout(app);
  await preview.init();
  try {
    await loadBase('./assets/base/female');
  } catch (e) {
    console.error(e);
    toast('기본 모델을 받지 못해서 예전 몸으로 만들어요. 인터넷을 확인하고 다시 열어 주세요.', 6000);
  }
  await openSavedBody();
  try {
    slots = ((await storeGet<Slot[]>(SLOTS_KEY)) ?? []).map((s) => ({ ...s, spec: normalizeSpec(s.spec) }));
  } catch {
    slots = [];
  }
  if (!slots.length) {
    const sp = defaultSpec();
    slots = [{ id: newId(), name: sp.name, spec: sp, updatedAt: Date.now() }];
  }
  currentId = localStorage.getItem(CURRENT_KEY) ?? '';
  const cur = slots.find((s) => s.id === currentId) ?? slots[0];
  currentId = cur.id;
  spec = normalizeSpec(cur.spec);
  updateUndo();
  setFraming(TAB_FRAMING[tab]);
  renderPanel();
  await rebuild();
  loading.done();
  if (preview.ready) startLoop(preview.gr.renderer, (dt) => preview.update(dt));
  window.addEventListener('pagehide', () => void saveNow(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void saveNow(true);
  });
  (window as unknown as { __ws: unknown }).__ws = { get spec() { return spec; }, preview };
}

main().catch(showStartError);
