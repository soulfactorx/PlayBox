// 세밀 조정 슬라이더 목록. 얼굴·몸의 각 부위를 숫자 하나씩으로 바꾼다.
// 값은 spec.face.sculpt / spec.body.sculpt 에 { 키: 값 } 으로 저장하고, 없으면 기본값(def)을 쓴다.
// 새 슬라이더를 넣을 때는 여기에 한 줄 더하고 모양 코드에서 sv()로 읽으면 된다.

export type SculptGroup = 'shape' | 'eyes' | 'brows' | 'nose' | 'mouth' | 'ears' | 'head' | 'torso' | 'arms' | 'legs';

export interface SculptDef {
  key: string;
  label: string;
  group: SculptGroup;
  min: number;
  max: number;
  def: number;
  ends?: [string, string];
  /** 표시 방식: 'pct'(%), 'num'(소수), 'deg' */
  show?: 'pct' | 'num';
}

const S = (key: string, label: string, group: SculptGroup, ends?: [string, string], min = -1, max = 1, def = 0, show: 'pct' | 'num' = 'num'): SculptDef => ({ key, label, group, min, max, def, ends, show });

export const FACE_SCULPT: SculptDef[] = [
  // 얼굴형
  S('headWidth', '머리 너비', 'shape', ['좁게', '넓게']),
  S('foreheadHeight', '이마 높이', 'shape', ['낮게', '높게']),
  S('foreheadWidth', '이마 너비', 'shape', ['좁게', '넓게']),
  S('foreheadRound', '이마 볼록', 'shape', ['납작', '볼록']),
  S('templeWidth', '관자놀이', 'shape', ['들어가게', '나오게']),
  S('cheekboneWidth', '광대 너비', 'shape', ['좁게', '넓게']),
  S('cheekboneHeight', '광대 높이', 'shape', ['아래', '위']),
  S('jawAngle', '턱 각', 'shape', ['부드럽게', '각지게']),
  S('jawHeight', '턱선 높이', 'shape', ['아래', '위']),
  S('chinWidth', '턱 끝 너비', 'shape', ['좁게', '넓게']),
  S('chinForward', '턱 앞뒤', 'shape', ['들어가게', '나오게']),
  S('faceDepth', '얼굴 입체감', 'shape', ['평평', '입체']),
  // 눈
  S('eyeWidth', '눈 가로', 'eyes', ['좁게', '넓게']),
  S('upperArch', '윗눈꺼풀 곡선', 'eyes', ['일자', '둥글게']),
  S('lowerArch', '아랫눈꺼풀 곡선', 'eyes', ['일자', '둥글게']),
  S('innerCorner', '눈머리 높이', 'eyes', ['아래', '위']),
  S('outerCorner', '눈꼬리 끝', 'eyes', ['아래', '위']),
  S('irisX', '시선 좌우', 'eyes', ['안쪽', '바깥쪽']),
  S('irisY', '시선 위아래', 'eyes', ['아래', '위']),
  S('pupilSize', '동공 크기', 'eyes', ['작게', '크게']),
  S('highlight', '눈 반짝임', 'eyes', ['작게', '크게']),
  S('lashFlick', '눈꼬리 속눈썹', 'eyes', ['짧게', '길게']),
  S('lowerLash', '아래 속눈썹', 'eyes', ['없음', '진하게'], 0, 1, 0.5, 'pct'),
  // 눈썹
  S('browLength', '눈썹 길이', 'brows', ['짧게', '길게']),
  S('browAngle', '눈썹 기울기', 'brows', ['안쪽 내려감', '안쪽 올라감']),
  S('browArch', '눈썹 휨', 'brows', ['일자', '아치']),
  S('browGap', '눈썹 사이', 'brows', ['가깝게', '멀게']),
  // 코
  S('noseY', '코 높이(위치)', 'nose', ['아래', '위']),
  S('noseTip', '코끝 크기', 'nose', ['작게', '크게']),
  S('noseWidth', '코 너비', 'nose', ['좁게', '넓게']),
  S('noseLength', '콧날 길이', 'nose', ['짧게', '길게']),
  // 입
  S('mouthCorner', '입꼬리', 'mouth', ['내려감', '올라감']),
  S('mouthThick', '입술 선 두께', 'mouth', ['가늘게', '두껍게']),
  S('mouthOpen', '입 벌림', 'mouth', ['작게', '크게']),
  S('mouthX', '입 좌우 기울기', 'mouth', ['왼쪽', '오른쪽']),
  S('blushSize', '홍조 크기', 'mouth', ['작게', '크게']),
  // 귀
  S('earSize', '귀 크기', 'ears', ['작게', '크게']),
  S('earHeight', '귀 높이', 'ears', ['아래', '위']),
  S('earPointy', '뾰족 귀(엘프)', 'ears', ['보통', '뾰족'], 0, 1, 0, 'pct'),
  S('earAngle', '귀 벌어짐', 'ears', ['붙게', '벌어지게']),
];

export const BODY_SCULPT: SculptDef[] = [
  S('headSize', '머리 크기', 'head', ['작게', '크게']),
  S('neckLength', '목 길이', 'head', ['짧게', '길게']),
  S('neckThick', '목 굵기', 'head', ['가늘게', '굵게']),
  S('shoulderWidth', '어깨 너비', 'torso', ['좁게', '넓게']),
  S('shoulderSlope', '어깨 처짐', 'torso', ['일자', '처지게']),
  S('chestWidth', '가슴통', 'torso', ['좁게', '넓게']),
  S('waist', '허리', 'torso', ['잘록하게', '굵게']),
  S('hips', '골반', 'torso', ['좁게', '넓게']),
  S('torsoLength', '몸통 길이', 'torso', ['짧게', '길게']),
  S('armLength', '팔 길이', 'arms', ['짧게', '길게']),
  S('upperArm', '위팔 굵기', 'arms', ['가늘게', '굵게']),
  S('forearm', '아래팔 굵기', 'arms', ['가늘게', '굵게']),
  S('handSize', '손 크기', 'arms', ['작게', '크게']),
  S('thigh', '허벅지', 'legs', ['가늘게', '굵게']),
  S('calf', '종아리', 'legs', ['가늘게', '굵게']),
  S('knee', '무릎', 'legs', ['가늘게', '굵게']),
  S('ankle', '발목', 'legs', ['가늘게', '굵게']),
  S('footSize', '발 크기', 'legs', ['작게', '크게']),
];

const DEF = new Map([...FACE_SCULPT, ...BODY_SCULPT].map((d) => [d.key, d]));

/** 저장된 값(없으면 기본값)을 범위 안으로 */
export function sv(values: Record<string, number> | undefined, key: string): number {
  const d = DEF.get(key);
  const v = values?.[key];
  if (!d) return v ?? 0;
  const x = typeof v === 'number' && Number.isFinite(v) ? v : d.def;
  return Math.min(d.max, Math.max(d.min, x));
}
