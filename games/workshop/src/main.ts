// 캐릭터 공방: 위쪽은 3D 미리보기, 아래쪽은 머리·얼굴·몸·옷·소품·저장 메뉴.
import '@playbox/core/style.css';
import './style.css';
import { HERO_KEY, LoadingOverlay, pickFile, showStartError, startLoop, storeGet, storeSet, toast, type SharedHero } from '@playbox/core';
import { cloneSpec, defaultSpec, normalizeSpec, type AvatarSpec, type CustomPartSpec } from './avatar/spec';
import { buildAvatar } from './avatar/model';
import { writeVrm } from './avatar/vrm-writer';
import { Preview, type Framing, type Pose } from './preview';
import { customExtras, importPart, removePart } from './custom';
import { buildExternal, openVrmFile, type VrmInfo } from './external';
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
type Tab = 'hair' | 'face' | 'body' | 'outfit' | 'acc' | 'save' | 'color';
const TABS: [Tab, string][] = [['hair', '머리'], ['face', '얼굴'], ['body', '몸'], ['outfit', '옷'], ['acc', '소품'], ['save', '저장']];
/** 바깥 .vrm 바탕일 때 */
const BASE_TABS: [Tab, string][] = [['color', '색'], ['acc', '소품'], ['save', '저장']];
const TAB_FRAMING: Record<Tab, Framing> = { hair: 'upper', face: 'face', body: 'full', outfit: 'full', acc: 'upper', save: 'full', color: 'full' };
let baseInfo: VrmInfo | null = null;
let tabsEl: HTMLDivElement;

let spec: AvatarSpec = defaultSpec();
let slots: Slot[] = [];
let currentId = '';
let tab: Tab = 'hair';
const undoStack: string[] = [];
const redoStack: string[] = [];
let dragStart: string | null = null;
let lastVrm: ArrayBuffer | null = null;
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
      let failed: string[];
      if (s.base) {
        const r = await buildExternal(s);
        failed = r.failed;
        const modeChanged = !baseInfo;
        baseInfo = r.info;
        if (modeChanged) {
          renderTabs();
          renderPanel();
        }
        lastVrm = r.bytes;
        await preview.show(lastVrm, 0);
      } else {
        const modeChanged = !!baseInfo;
        baseInfo = null;
        if (modeChanged) {
          renderTabs();
          renderPanel();
        }
        const model = buildAvatar(s);
        const r = await customExtras(s.custom, model.skeleton);
        failed = r.failed;
        lastVrm = writeVrm(model, { extras: r.extras });
        await preview.show(lastVrm, s.body.height);
      }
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
      poseSel.querySelectorAll('.ws-seg__b').forEach((x) => x.classList.toggle('is-on', x === b));
    });
    poseSel.append(b);
  }
  left.append(frameSel);
  tools.append(left, right);
  const bottomTools = el('div', 'ws-tools ws-tools--bottom');
  bottomTools.append(poseSel);
  view.append(tools, bottomTools);

  tabsEl = el('div', 'ws-tabs');
  panel = el('div', 'ws-panel');
  app.append(view, tabsEl, panel);
  preview = new Preview(view);
  renderTabs();
}

function renderTabs(): void {
  const list = spec.base ? BASE_TABS : TABS;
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

function renderPanel(): void {
  panel.replaceChildren();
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
      let s = section(P, '얼굴형');
      sl(s, '턱 너비', 0, 1, () => f.jaw, (x, v) => (x.face.jaw = v), { ends: ['갸름하게', '넓게'], format: pct });
      sl(s, '턱 끝', 0, 1, () => f.chin, (x, v) => (x.face.chin = v), { ends: ['둥글게', '뾰족하게'], format: pct });
      sl(s, '볼살', 0, 1, () => f.cheek, (x, v) => (x.face.cheek = v), { format: pct });
      sl(s, '얼굴 길이', 0, 1, () => f.faceLength, (x, v) => (x.face.faceLength = v), { ends: ['짧게', '길게'], format: pct });
      s = section(P, '눈 모양');
      chips(s, O.EYES, f.eyeStyle, (v) => commit((x) => (x.face.eyeStyle = v)));
      sl(s, '눈 크기', 0.7, 1.4, () => f.eyeSize, (x, v) => (x.face.eyeSize = v), { format: pct });
      sl(s, '눈 세로', 0, 1, () => f.eyeRound, (x, v) => (x.face.eyeRound = v), { ends: ['가늘게', '동그랗게'], format: pct });
      sl(s, '눈꼬리', -1, 1, () => f.eyeTilt, (x, v) => (x.face.eyeTilt = v), { ends: ['처지게', '올라가게'], format: (v) => v.toFixed(1) });
      sl(s, '눈동자 크기', 0.8, 1.25, () => f.irisSize, (x, v) => (x.face.irisSize = v), { format: pct });
      sl(s, '속눈썹', 0.5, 1.6, () => f.lashes, (x, v) => (x.face.lashes = v), { ends: ['연하게', '진하게'], format: pct });
      sl(s, '눈 사이', 0.85, 1.15, () => f.eyeGap, (x, v) => (x.face.eyeGap = v), { ends: ['가깝게', '멀게'], format: pct });
      sl(s, '눈 높이', -1, 1, () => f.eyeHeight, (x, v) => (x.face.eyeHeight = v), { ends: ['아래', '위'], format: (v) => v.toFixed(1) });
      s = section(P, '눈동자 색');
      swatches(s, O.EYE_COLORS, f.iris, (c) => commit((x) => (x.face.iris = c)));
      toggle(s, '양쪽 다른 색(오드아이)', !!f.iris2, (on) => commit((x) => (x.face.iris2 = on ? O.EYE_COLORS[(O.EYE_COLORS.indexOf(x.face.iris) + 3) % O.EYE_COLORS.length] : ''), true));
      if (f.iris2) swatches(s, O.EYE_COLORS, f.iris2, (c) => commit((x) => (x.face.iris2 = c)), '오른쪽 눈');
      s = section(P, '눈썹');
      chips(s, O.BROWS, f.brow, (v) => commit((x) => (x.face.brow = v)));
      sl(s, '눈썹 높이', -1, 1, () => f.browHeight, (x, v) => (x.face.browHeight = v), { ends: ['아래', '위'], format: (v) => v.toFixed(1) });
      sl(s, '눈썹 두께', 0.6, 1.8, () => f.browThick, (x, v) => (x.face.browThick = v), { format: pct });
      s = section(P, '코와 입');
      sl(s, '코', 0, 1.5, () => f.nose, (x, v) => (x.face.nose = v), { ends: ['없음', '또렷하게'], format: pct });
      chips(s, O.MOUTHS, f.mouth, (v) => commit((x) => (x.face.mouth = v)));
      sl(s, '입 크기', 0.6, 1.5, () => f.mouthSize, (x, v) => (x.face.mouthSize = v), { format: pct });
      sl(s, '입 높이', -1, 1, () => f.mouthHeight, (x, v) => (x.face.mouthHeight = v), { ends: ['아래', '위'], format: (v) => v.toFixed(1) });
      s = section(P, '표정 미리보기', '게임에서도 쓸 수 있게 파일에 들어가요');
      chips(s, [['none', '기본'], ['happy', '웃음'], ['angry', '화남'], ['sad', '슬픔'], ['surprised', '놀람']] as [string, string][], preview.expression, (v) => preview.setExpression(v));
      s = section(P, '볼');
      toggle(s, '볼 홍조', f.blush, (on) => commit((x) => (x.face.blush = on)));
      break;
    }
    case 'body': {
      let s = section(P, '몸 비율', '바꾸면 머리 크기와 다리 길이가 같이 바뀌어요');
      sl(s, '등신', 2.5, 8, () => b.heads, (x, v) => (x.body.heads = v), { ends: ['꼬마', '늘씬'], format: (v) => `${v.toFixed(1)}등신`, step: 0.1 });
      sl(s, '키', 1.0, 1.95, () => b.height, (x, v) => (x.body.height = v), { format: (v) => `${Math.round(v * 100)}cm`, step: 0.01 });
      sl(s, '체형', 0, 1, () => b.masculine, (x, v) => (x.body.masculine = v), { ends: ['여성', '남성'], format: pct });
      sl(s, '다리 길이', 0.85, 1.15, () => b.legs, (x, v) => (x.body.legs = v), { format: pct });
      sl(s, '몸 굵기', 0.8, 1.25, () => b.build, (x, v) => (x.body.build = v), { ends: ['가늘게', '튼튼하게'], format: pct });
      if (b.masculine < 0.7) sl(s, '가슴', 0, 1, () => b.bust, (x, v) => (x.body.bust = v), { format: pct });
      s = section(P, '피부색');
      swatches(s, O.SKIN_COLORS, b.skin, (c) => commit((x) => (x.body.skin = c)));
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
    case 'color': {
      renderColors(P);
      break;
    }
    case 'acc': {
      if (spec.base) {
        if (baseInfo && !baseInfo.canModify) {
          P.append(el('p', 'ws-note', '이 캐릭터는 만든 사람이 수정을 막아 두어서 소품을 붙일 수 없어요. 보기와 게임에서 쓰기만 돼요.'));
          break;
        }
        renderCustomParts(section(P, '내 소품 넣기', '.glb 파일'));
        break;
      }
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

function renderColors(P: HTMLElement): void {
  const info = baseInfo;
  const s = section(P, '이 캐릭터', spec.base ? '다른 곳에서 만든 .vrm' : '');
  if (!info) {
    s.append(el('p', 'ws-note', '파일을 읽는 중이에요…'));
    return;
  }
  s.append(el('p', 'ws-note', `${info.title}${info.authors ? ` · 만든 사람: ${info.authors}` : ''} · VRM ${info.version === '1' ? '1.0' : '0.x'}\n이용 조건: ${info.license || '적혀 있지 않음'}`));
  s.append(el('p', 'ws-note', '이 파일은 몸·머리·옷을 공방 부품으로 바꿀 수는 없고, 재질마다 색을 덧입히거나 소품을 붙일 수 있어요. 다른 사람이 만든 캐릭터는 그 사람이 정한 이용 조건 안에서만 써 주세요.'));
  if (!info.canModify) {
    s.append(el('p', 'ws-note', '만든 사람이 수정을 막아 두어서 색은 바꿀 수 없어요.'));
    return;
  }
  const c = section(P, '재질 색 덧입히기', '흰색이면 원래 색');
  for (const m of info.materials) {
    const row = el('div', 'ws-matrow');
    row.append(el('span', 'ws-matrow__name', m.name));
    const inp = el('input', 'ws-sw ws-matrow__color');
    inp.type = 'color';
    inp.value = spec.base!.tints[m.index] ?? '#ffffff';
    inp.style.background = inp.value;
    inp.addEventListener('input', () => {
      inp.style.background = inp.value;
      live((x) => (x.base!.tints[m.index] = inp.value));
    });
    inp.addEventListener('change', () => commit((x) => (x.base!.tints[m.index] = inp.value)));
    const reset = el('button', 'ws-chip', '원래대로');
    reset.type = 'button';
    reset.addEventListener('click', () => commit((x) => delete x.base!.tints[m.index], true));
    row.append(inp, reset);
    c.append(row);
  }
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

  s = section(P, '내 캐릭터', '폰에 저장돼요');
  buttons(s, [
    {
      label: '+ 새 캐릭터',
      onClick: async () => {
        await saveNow(true);
        const sp = defaultSpec();
        sp.name = `캐릭터 ${slots.length + 1}`;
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
      label: '📂 .vrm 파일 열기',
      onClick: () => void openFile(),
    },
    {
      label: '처음 모습으로',
      onClick: () => commit((x) => {
        if (x.base) {
          x.base.tints = {};
          x.custom = [];
          return;
        }
        const d = defaultSpec();
        Object.assign(x, { ...d, name: x.name, custom: x.custom });
      }, true),
    },
  ]);
  s.append(el('p', 'ws-note', '"파일 열기": 공방에서 저장한 .vrm은 그대로 이어서 꾸밀 수 있어요. 다른 곳(VRoid 등)에서 만든 .vrm은 색 덧입히기와 소품 붙이기를 할 수 있어요.'));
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
  P.append(el('p', 'ws-note ws-ver', `캐릭터 공방 v${__APP_VERSION__} · 바꾼 내용은 저절로 저장돼요.`));
}

async function openFile(): Promise<void> {
  const file = await pickFile('.vrm,.glb,model/gltf-binary');
  if (!file) return;
  const busy = new LoadingOverlay(`${file.name} 여는 중…`);
  try {
    const r = await openVrmFile(file, async (id) => !!(await storeGet(`part:${id}`).catch(() => undefined)));
    await saveNow(true);
    const slot: Slot = { id: newId(), name: r.spec.name, spec: r.spec, updatedAt: Date.now() };
    slots.unshift(slot);
    await storeSet(SLOTS_KEY, slots);
    await switchTo(slot.id);
    if (r.kind === 'workshop') {
      toast(`공방에서 만든 ${r.spec.name}을(를) 열었어요. 이어서 꾸밀 수 있어요.${r.missingParts.length ? `\n이 폰에 없는 소품은 뺐어요: ${r.missingParts.join(', ')}` : ''}`, 5000);
    } else {
      toast(`${r.spec.name}을(를) 열었어요.\n${r.info.canModify ? '색 덧입히기와 소품 붙이기를 할 수 있어요.' : '만든 사람이 수정을 막아 두어서 보기와 게임에서 쓰기만 돼요.'}`, 5000);
    }
  } catch (e) {
    toast(`파일을 열지 못했어요.\n${e instanceof Error ? e.message : String(e)}`, 6000);
  } finally {
    busy.done();
  }
}

function fileName(): string {
  return `${(spec.name || 'character').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}.vrm`;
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
