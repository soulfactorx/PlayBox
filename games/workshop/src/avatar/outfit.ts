// 옷과 소품. 대부분 몸을 만들 때 쓴 고리(Ring)를 조금 부풀려 겹쳐 만든다.
// 그래서 몸과 같은 뼈 가중치를 갖고, 움직여도 몸을 뚫고 나오지 않는다.
import { boneIndex as bi, type Skeleton, type Vec3 } from './skeleton';
import { add, blend, clamp, cross, frames, latLong, lerp, MeshData, mul, norm, smooth, sweep, type Ring, type Weights } from './geom';
import { armRings, footRings, legRings, profile, torsoDims, torsoRings } from './body';
import { eyeLayout } from './face';
import type { AvatarSpec } from './spec';
import { darken, lighten, mix, type MaterialDef } from './materials';
import { normWeights } from './geom';
import type { Rig } from './rig';

export interface OutfitResult {
  meshes: MeshData[];
  materials: Record<string, MaterialDef>;
}

/** 옷 속에 가려져 안 보이는 몸 부분인지 (몸 삼각형을 빼서 옷 밖으로 뚫고 나오지 않게) */
export function outfitCover(sk: Skeleton, spec: AvatarSpec): (p: Vec3) => boolean {
  const o = spec.outfit;
  const d = sk.d;
  const ws = d.ws;
  const mg = 0.014 * ws;
  const knee = sk.pos.leftLowerLeg[1];
  const ankle = sk.pos.leftFoot[1];
  const hipJ = sk.pos.leftUpperLeg[1];
  const topBottomY = d.hipY + (d.waistY - d.hipY) * (o.top === 'dress' ? 0.6 : 0.25);
  const ua = Math.abs(sk.pos.leftUpperArm[0]);
  const la = Math.abs(sk.pos.leftLowerArm[0]);
  const hd = Math.abs(sk.pos.leftHand[0]);
  const sleeveEnd = o.top === 'tank' ? ua + 0.01 : o.top === 'tee' || o.top === 'dress' ? ua + (la - ua) * 0.45 : hd - 0.012;
  const torsoHalf = (y: number) => profile(torsoDims(sk).xs, y);
  const armBand = d.armR[0] * 2.2;
  const pantsTo = o.bottom === 'pants' ? ankle + 0.01 : o.bottom === 'shorts' ? hipJ - (hipJ - knee) * 0.45 : Infinity;
  const legTo: Record<string, number> = {
    none: -Infinity,
    socks: ankle + 0.09 * ws,
    knee: knee - 0.035 * ws,
    thigh: hipJ - (hipJ - knee) * 0.45,
    tights: hipJ + d.legR[0] * 0.55,
  };
  const shoeTop = o.shoes === 'sandals' ? -Infinity : o.shoes === 'boots' ? ankle + (knee - ankle) * 0.55 : o.shoes === 'long-boots' ? knee + 0.03 * ws : ankle + 0.02 * ws;
  const skirted = o.bottom !== 'shorts' && o.bottom !== 'pants';
  return (p) => {
    const ax = Math.abs(p[0]), y = p[1];
    const inArm = Math.abs(y - d.shoulderY) < armBand && ax > torsoHalf(y) + 0.01 * ws;
    if (inArm) return ax > ua - 0.02 && ax < sleeveEnd - mg;
    // 상의
    if (y > topBottomY + mg && y < d.neckY - 0.006 - mg && y > d.hipY - 0.05) return true;
    // 하의
    if (y < d.waistY + 0.02 * ws - mg && y > pantsTo + mg) return true;
    if (skirted && y > d.crotchY - 0.01 + mg && y < lerp(d.hipY, d.waistY, 0.35) - mg && (ax < torsoHalf(y) + 0.02 || y > hipJ - d.legR[0] * 0.5 + mg)) return true;
    // 양말·스타킹, 신발
    if (y < legTo[o.legwear] - mg && y > ankle - 0.03) return true;
    if (y < shoeTop - mg) return true;
    return false;
  };
}

export function buildOutfit(sk: Skeleton, spec: AvatarSpec, rig: Rig | null = null): OutfitResult {
  const o = spec.outfit;
  const d = sk.d;
  const ws = d.ws;
  const meshes = new Map<string, MeshData>();
  const mats: Record<string, MaterialDef> = {};
  const M = (key: string, color: string, outline?: number): MeshData => {
    mats[key] = { color, outline };
    let m = meshes.get(key);
    if (!m) {
      m = new MeshData(`cloth_${key}`, key);
      meshes.set(key, m);
    }
    return m;
  };
  const legY = (side: 'left' | 'right') => sk.pos[`${side}UpperLeg`][1];

  // ---------- 상의 ----------
  const top = M('top', o.topColor);
  const topBottomY = d.hipY + (d.waistY - d.hipY) * (o.top === 'dress' ? 0.6 : 0.25);
  const loose = o.top === 'hoodie' ? 0.5 : o.top === 'dress' ? 0.15 : 0.1;
  const topInf = (o.top === 'hoodie' ? 0.011 : 0.006) * ws;
  sweep(top, torsoRings(sk, { y0: topBottomY, y1: d.neckY - 0.006, n: 18, loosen: loose }), { segs: 24, inflate: topInf, capEnd: false });
  // 소매
  const ua = Math.abs(sk.pos.leftUpperArm[0]);
  const la = Math.abs(sk.pos.leftLowerArm[0]);
  const hd = Math.abs(sk.pos.leftHand[0]);
  const sleeveEnd = o.top === 'tank' ? ua + 0.01 : o.top === 'tee' || o.top === 'dress' ? ua + (la - ua) * 0.45 : hd - 0.012;
  for (const side of [1, -1] as const) {
    const rings = armRings(sk, side, d.shoulderHalf * 0.45, sleeveEnd, 12);
    // 소매 끝을 살짝 넓게
    const n = rings.length;
    rings.forEach((r, i) => {
      const t = i / (n - 1);
      const flare = 1 + 0.18 * smooth(0.75, 1, t) * (o.top === 'tank' ? 0 : 1) + (o.top === 'hoodie' ? 0.12 : 0);
      r.r1 *= flare;
      r.r2 *= flare;
    });
    sweep(top, rings, { segs: 14, inflate: 0.005 * ws });
    if (o.top === 'long' || o.top === 'sailor' || o.top === 'hoodie') {
      // 소매 끝 단 (포인트 색)
      const cuff = M('accent', o.accentColor);
      const r2 = armRings(sk, side, sleeveEnd - 0.03, sleeveEnd - 0.005, 2);
      r2.forEach((r) => { r.r1 *= 1.2; r.r2 *= 1.2; });
      sweep(cuff, r2, { segs: 14, inflate: 0.007 * ws });
    }
  }
  if (o.top === 'sailor') {
    // 세일러 칼라: 어깨와 등만 보이고 앞쪽은 셔츠 안으로 숨겨서 V자처럼
    const collar = M('accent', o.accentColor);
    const rings = torsoRings(sk, { y0: d.shoulderY - 0.1 * ws, y1: d.neckY - 0.004, n: 8, bust: false });
    rings.forEach((r) => {
      r.shape = (th) => {
        const a = Math.abs(((th + Math.PI) % (Math.PI * 2)) - Math.PI);
        const depth = (r.c[1] - (d.shoulderY - 0.1 * ws)) / (0.1 * ws + d.neckY - d.shoulderY);
        const open = lerp(0.55, 0.25, depth); // 아래로 갈수록 앞이 넓게 열림 (V자)
        return a < open ? 0.85 : 1;
      };
    });
    sweep(collar, rings, { segs: 32, inflate: topInf + 0.005 * ws });
    // 가슴 리본
    const bow = M('bow', mix(o.accentColor === o.topColor ? '#d94a6a' : o.accentColor, '#d94a6a', 0.65));
    const by = d.shoulderY - 0.1 * ws;
    const bz = profile(torsoDims(sk).zs, by) + profile(torsoDims(sk).cz, by) + topInf + d.bust * ws * 0.045 + 0.012 * ws;
    ribbon(bow, [0, by, bz], [0, 0, 1], 0.05 * ws, [[bi('upperChest'), 1]]);
  }
  if (o.top === 'hoodie') {
    const hood = M('top', o.topColor);
    const c: Vec3 = [0, d.neckY + 0.01, -profile(torsoDims(sk).zs, d.neckY - 0.05) - 0.02 * ws];
    latLong(hood, (u, v) => {
      const ph = u * Math.PI * 2, th = -Math.PI / 2 + Math.PI * v;
      return [c[0] + 0.12 * ws * Math.cos(th) * Math.sin(ph), c[1] + 0.06 * ws * Math.sin(th), c[2] + 0.06 * ws * Math.cos(th) * Math.cos(ph)];
    }, 16, 8, () => [[bi('upperChest'), 1]]);
    // 끈
    const cord = M('accent', o.accentColor);
    for (const s of [1, -1]) {
      const y0 = d.neckY - 0.02, z0 = profile(torsoDims(sk).zs, y0) + topInf + 0.004;
      const pts: Vec3[] = [[s * 0.025 * ws, y0, z0], [s * 0.028 * ws, y0 - 0.1 * ws, z0 + d.bust * ws * 0.04 + 0.004]];
      const fr = frames(pts, [0, 0, 1]);
      sweep(cord, pts.map((p, i) => ({ c: p, a: fr[i].a, b: fr[i].b, r1: 0.003 * ws, r2: 0.003 * ws, w: [[bi('upperChest'), 1]] as Weights })), { segs: 6, capEnd: true });
    }
  }

  // ---------- 하의 ----------
  const legWeights = (p: Vec3, depthT: number): Weights => {
    // 치마: 아래로 갈수록, 옆으로 갈수록 그쪽 다리를 따라간다
    const side = p[0] >= 0 ? 'leftUpperLeg' : 'rightUpperLeg';
    const k = smooth(0, 1, depthT) * smooth(0.0, 0.6, Math.abs(p[0]) / (d.hipHalf + 1e-3)) * 0.85;
    return blend(bi('hips'), bi(side), k);
  };
  let skirtNo = 0;
  const skirt = (len: number, flare: number, pleats: number) => {
    const m = M('bottom', o.bottomColor);
    const y0 = d.waistY + 0.012 * ws;
    const y1 = y0 - len;
    const { xs, zs, cz } = torsoDims(sk);
    const n = 12;
    const rings: Ring[] = [];
    // 흔들리는 뼈 사슬: 치마 둘레에 8줄
    const NCH = 8;
    let chainW: ((t: number) => Weights)[] | null = null;
    if (rig && len > 0.12) {
      chainW = [];
      const sn = skirtNo++;
      for (let k = 0; k < NCH; k++) {
        const th = (k / NCH) * Math.PI * 2;
        const path: Vec3[] = [];
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          const y = lerp(y0, y1, t);
          const hip = smooth(0, 0.35, t);
          const bx = Math.max(profile(xs, Math.max(y, d.hipY)), lerp(d.waistHalf, d.hipHalf, hip)) + 0.01 * ws;
          const bz = Math.max(profile(zs, Math.max(y, d.hipY)), lerp(profile(zs, d.waistY), profile(zs, d.hipY), hip)) + 0.012 * ws;
          const fl = 1 + flare * smooth(0.15, 1, t) * t;
          path.push([Math.sin(th) * bx * fl * 0.92, y, profile(cz, Math.max(y, d.hipY)) + Math.cos(th) * bz * fl * 0.92]);
        }
        chainW.push(rig.chain(`skirt${sn}_${k}`, 'hips', path, { stiffness: 2.2, gravity: 0.15, drag: 0.6, hitRadius: 0.025, colliderGroups: ['legs', 'body'] }, [0.2, 0.45, 0.7, 1]));
      }
    }
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const y = lerp(y0, y1, t);
      const hip = smooth(0, 0.35, t);
      const bx = Math.max(profile(xs, Math.max(y, d.hipY)), lerp(d.waistHalf, d.hipHalf, hip)) + 0.01 * ws;
      const bz = Math.max(profile(zs, Math.max(y, d.hipY)), lerp(profile(zs, d.waistY), profile(zs, d.hipY), hip)) + 0.012 * ws;
      const fl = 1 + flare * smooth(0.15, 1, t) * t;
      rings.push({
        c: [0, y, profile(cz, Math.max(y, d.hipY))],
        a: [0, 0, 1], b: [1, 0, 0],
        r1: bz * fl, r2: bx * fl,
        w: [[bi('hips'), 1]],
        wAt: (p) => {
          const lw = legWeights(p, t);
          if (!chainW) return lw;
          let a = Math.atan2(p[0], p[2] - profile(cz, Math.max(y, d.hipY)));
          if (a < 0) a += Math.PI * 2;
          const f = (a / (Math.PI * 2)) * NCH;
          const k0 = Math.floor(f) % NCH, k1 = (k0 + 1) % NCH, u = f - Math.floor(f);
          const c = 0.7 * smooth(0.05, 0.5, t);
          const out: Weights = [];
          for (const [b, w] of lw) out.push([b, w * (1 - c)]);
          for (const [b, w] of chainW[k0](t)) out.push([b, w * c * (1 - u)]);
          for (const [b, w] of chainW[k1](t)) out.push([b, w * c * u]);
          return normWeights(out);
        },
        shape: pleats ? (th) => 1 + 0.045 * Math.abs(Math.sin(th * pleats)) * smooth(0.1, 0.6, t) : undefined,
      });
    }
    sweep(m, rings, { segs: pleats ? pleats * 4 : 28 });
    // 허리띠
    const band = M('bottom', o.bottomColor);
    sweep(band, torsoRings(sk, { y0: d.waistY - 0.006, y1: d.waistY + 0.022 * ws, n: 2, bust: false }), { segs: 24, inflate: 0.012 * ws, capStart: false });
  };
  const pants = (toY: number) => {
    const m = M('bottom', o.bottomColor);
    sweep(m, torsoRings(sk, { y0: d.crotchY - 0.01, y1: d.waistY + 0.02 * ws, n: 8, bust: false }), { segs: 24, inflate: 0.008 * ws, capStart: true });
    for (const side of [1, -1] as const) {
      const s = side === 1 ? 'left' : 'right';
      const rings = legRings(sk, side, legY(s) + d.legR[0] * 0.55, toY, 14);
      rings.forEach((r, i) => {
        const t = i / (rings.length - 1);
        const k = o.bottom === 'pants' ? 1 + 0.25 * t : 1 + 0.08 * t;
        r.r1 *= k; r.r2 *= k;
      });
      sweep(m, rings, { segs: 16, inflate: 0.008 * ws });
    }
  };
  const knee = sk.pos.leftLowerLeg[1];
  const ankle = sk.pos.leftFoot[1];
  const hipJ = legY('left');
  if (o.top !== 'dress' || o.bottom === 'shorts' || o.bottom === 'pants') {
    switch (o.bottom) {
      case 'mini': skirt((d.waistY - knee) * 0.5, 0.45, 0); break;
      case 'pleated': skirt((d.waistY - knee) * 0.62, 0.4, 12); break;
      case 'long-skirt': skirt((d.waistY - ankle) * 0.85, 0.6, 0); break;
      case 'shorts': pants(hipJ - (hipJ - knee) * 0.45); break;
      case 'pants': pants(ankle + 0.01); break;
    }
  }
  if (o.top === 'dress') {
    // 원피스: 상의 색으로 치마까지
    const keep = o.bottomColor;
    o.bottomColor = o.topColor;
    if (o.bottom !== 'shorts' && o.bottom !== 'pants') skirt((d.waistY - knee) * (o.bottom === 'long-skirt' ? 1.45 : o.bottom === 'mini' ? 0.55 : 0.8), 0.5, o.bottom === 'pleated' ? 12 : 0);
    o.bottomColor = keep;
  }

  // 치마 속 속바지 (기본 모델은 맨몸이라 늘 입힌다)
  const skirted = o.bottom !== 'shorts' && o.bottom !== 'pants';
  if (skirted) {
    const inner = M('inner', '#f3f0ec', 0.001);
    sweep(inner, torsoRings(sk, { y0: d.crotchY - 0.012, y1: lerp(d.hipY, d.waistY, 0.35), n: 6, bust: false }), { segs: 24, inflate: 0.004 * ws, capStart: true });
    for (const side of [1, -1] as const) {
      const s = side === 1 ? 'left' : 'right';
      sweep(inner, legRings(sk, side, legY(s) + d.legR[0] * 0.55, legY(s) - d.legR[0] * 0.5, 4), { segs: 16, inflate: 0.004 * ws });
    }
  }

  // ---------- 양말·스타킹 ----------
  const legwearTo: Record<string, number> = {
    socks: ankle + 0.09 * ws,
    knee: knee - 0.035 * ws,
    thigh: hipJ - (hipJ - knee) * 0.45,
    tights: hipJ + d.legR[0] * 0.55,
  };
  if (o.legwear !== 'none') {
    const lw = M('legwear', o.legwearColor, 0.0012);
    for (const side of [1, -1] as const) {
      sweep(lw, legRings(sk, side, legwearTo[o.legwear], ankle - 0.005, 14), { segs: 16, inflate: 0.0022 * ws });
      if (o.shoes === 'sandals') sweep(lw, footRings(sk, side), { segs: 14, inflate: 0.0022 * ws, capStart: true, capEnd: true, capBulge: 0.8 });
    }
    if (o.legwear === 'tights') sweep(lw, torsoRings(sk, { y0: d.crotchY - 0.005, y1: d.hipY, n: 4, bust: false }), { segs: 24, inflate: 0.003 * ws, capStart: true });
  }

  // ---------- 신발 ----------
  const shoe = M('shoes', o.shoesColor);
  const sole = M('sole', o.shoes === 'sneakers' ? '#f2f2f0' : darken(o.shoesColor, 0.55), 0.0012);
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'left' : 'right';
    const fr = footRings(sk, side, 10);
    if (o.shoes !== 'sandals') {
      sweep(shoe, fr, { segs: 14, inflate: (o.shoes === 'sneakers' ? 0.009 : 0.006) * ws, capStart: true, capEnd: true, capBulge: 0.7 });
      // 발목 둘레
      const top = o.shoes === 'boots' ? ankle + (knee - ankle) * 0.55 : o.shoes === 'long-boots' ? knee + 0.03 * ws : ankle + 0.025 * ws;
      const rings = legRings(sk, side, top, ankle - 0.012, o.shoes.includes('boots') ? 10 : 3);
      sweep(shoe, rings, { segs: 16, inflate: (o.shoes.includes('boots') ? 0.008 : 0.007) * ws, capStart: false });
    }
    // 밑창: 발 고리를 납작하게 바닥에
    const soleRings = fr.map((r) => ({ ...r, c: [r.c[0], 0.006 * ws, r.c[2]] as Vec3, r2: 0.006 * ws, r1: r.r1 + 0.008 * ws }));
    sweep(sole, soleRings, { segs: 12, capStart: true, capEnd: true, capBulge: 1 });
    if (o.shoes === 'sandals') {
      for (const z of [0.25, 0.55]) {
        const r = footRings(sk, side, 10)[Math.round(z * 10)];
        sweep(shoe, [{ ...r, c: [r.c[0], r.c[1], r.c[2] - 0.006] as Vec3 }, { ...r, c: [r.c[0], r.c[1], r.c[2] + 0.006] as Vec3 }], { segs: 12, inflate: 0.003 * ws });
      }
    }
    if (o.shoes === 'loafers') {
      // 앞 장식 띠
      const r = footRings(sk, side, 10)[5];
      sweep(sole, [{ ...r, c: [r.c[0], r.c[1] + 0.003, r.c[2] - 0.004] as Vec3 }, { ...r, c: [r.c[0], r.c[1] + 0.003, r.c[2] + 0.004] as Vec3 }], { segs: 12, inflate: 0.008 * ws });
    }
    void s;
  }

  buildAccessories(sk, spec, M);

  const list = [...meshes.values()].filter((m) => m.triCount > 0);
  for (const m of list) m.computeNormals();
  return { meshes: list, materials: mats };
}

/** 옷 재질 하나를 정하고 메시를 돌려주는 함수 */
export type ClothMesh = (key: string, color: string, outline?: number) => MeshData;

/** 머리·목 소품 */
export function buildAccessories(sk: Skeleton, spec: AvatarSpec, M: ClothMesh): void {
  const o = spec.outfit;
  const d = sk.d;
  const ws = d.ws;
  // ---------- 머리 소품 ----------
  const head = d.headC;
  const [rx, ry, rz] = d.headR;
  const hairK = 1.05 + 0.05 * clamp(spec.hair.volume, 0, 1) + 0.075;
  const onHead = (az: number, el: number, k = hairK): Vec3 => [
    head[0] + rx * k * Math.cos(el) * Math.sin(az),
    head[1] + ry * k * Math.sin(el),
    head[2] + rz * k * 1.03 * Math.cos(el) * Math.cos(az),
  ];
  const HW: Weights = [[bi('head'), 1]];
  const acc = () => M('headAcc', o.headColor);
  switch (o.head) {
    case 'ribbon': {
      const p = onHead(1.0, 0.95);
      ribbon(acc(), p, norm([Math.sin(1.0) * 0.6, 0.5, Math.cos(1.0) * 0.6]), 0.07 * (rx / 0.1), HW);
      break;
    }
    case 'headband': {
      const m = acc();
      const path: Vec3[] = [];
      for (let i = 0; i <= 16; i++) {
        const az = lerp(-1.75, 1.75, i / 16);
        path.push(onHead(az, lerp(0.4, 1.12, Math.sin((Math.PI * i) / 16)), hairK + 0.012));
      }
      const fr = frames(path, [0, 1, 0.3]);
      sweep(m, path.map((c, i) => ({ c, a: fr[i].a, b: fr[i].b, r1: rx * 0.07, r2: rx * 0.025, w: HW })), { segs: 8, capStart: true, capEnd: true });
      break;
    }
    case 'cat-ears': {
      const m = acc();
      const inner = M('earIn', lighten(mix(o.headColor, '#ffb6c1', 0.5), 0.2), 0);
      for (const s of [1, -1]) {
        const base = onHead(s * 0.62, 0.95, hairK - 0.07);
        const up = norm([s * 0.35, 1, -0.05]);
        const pts: Vec3[] = [];
        for (let i = 0; i <= 6; i++) pts.push(add(base, mul(up, (i / 6) * rx * 0.55)));
        const fr = frames(pts, [0, 0, 1]);
        sweep(m, pts.map((c, i) => ({ c, a: fr[i].a, b: fr[i].b, r1: rx * 0.22 * (1 - (i / 6) * 0.95), r2: rx * 0.08 * (1 - (i / 6) * 0.8), w: HW })), { segs: 8, capStart: true, capEnd: true });
        // 귀 안쪽 (앞면)
        sweep(inner, pts.slice(0, 5).map((c, i) => ({ c: add(c, mul(fr[i].b, rx * 0.06 * (1 - i / 5))), a: fr[i].a, b: fr[i].b, r1: rx * 0.13 * (1 - (i / 4) * 0.9), r2: rx * 0.03, w: HW })), { segs: 8, capStart: true, capEnd: true });
      }
      break;
    }
    case 'hairpin': {
      const m = acc();
      for (const off of [0, 0.12]) {
        const a = onHead(0.95 + off, 0.55 + off * 0.5);
        const b = onHead(0.75 + off, 0.85 + off * 0.5);
        const pts = [a, b];
        const fr = frames(pts, norm(sub3(a, head)));
        sweep(m, pts.map((c, i) => ({ c, a: fr[i].a, b: fr[i].b, r1: rx * 0.025, r2: rx * 0.012, w: HW })), { segs: 6, capStart: true, capEnd: true });
      }
      break;
    }
    case 'glasses': {
      const m = M('glasses', o.headColor === '#ffffff' ? '#333333' : darken(o.headColor, 0.3), 0);
      const { W, ex, ey } = eyeLayout(sk, spec.face);
      const zf = head[2] + rz * 1.02;
      for (const s of [1, -1]) {
        const path: Vec3[] = [];
        for (let i = 0; i <= 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          path.push([s * ex + Math.cos(a) * W * 1.45, ey - W * 0.1 + Math.sin(a) * W * 1.15, zf - Math.abs(Math.cos(a)) * 0.004 + (s * Math.cos(a) > 0 ? -0.004 : 0)]);
        }
        const fr = frames(path, [0, 0, 1]);
        sweep(m, path.map((c, i) => ({ c, a: fr[i].a, b: fr[i].b, r1: W * 0.08, r2: W * 0.08, w: HW })), { segs: 6 });
        // 다리 (귀까지)
        const arm: Vec3[] = [[s * (ex + W * 1.4), ey, zf - 0.006], [s * rx * 1.02, ey + 0.003, head[2] - rz * 0.05]];
        const fa = frames(arm, [0, 1, 0]);
        sweep(m, arm.map((c, i) => ({ c, a: fa[i].a, b: fa[i].b, r1: W * 0.06, r2: W * 0.06, w: HW })), { segs: 6, capEnd: true });
      }
      const br: Vec3[] = [[ex - W * 1.45, ey + W * 0.2, zf], [0, ey + W * 0.35, zf + 0.004], [-ex + W * 1.45, ey + W * 0.2, zf]];
      const fb = frames(br, [0, 1, 0]);
      sweep(m, br.map((c, i) => ({ c, a: fb[i].a, b: fb[i].b, r1: W * 0.07, r2: W * 0.07, w: HW })), { segs: 6 });
      break;
    }
    case 'beret': {
      const m = acc();
      // 옆으로 살짝 기울여 눌러쓴 모양: 띠 → 볼록하게 넘친 천 → 납작한 정수리
      const tz = -0.2, tx = -0.16;
      const place = (az: number, el: number, k: number): Vec3 => {
        let x = k * Math.cos(el) * Math.sin(az), y = k * Math.sin(el), z = k * 1.03 * Math.cos(el) * Math.cos(az);
        [x, y] = [x * Math.cos(tz) - y * Math.sin(tz), x * Math.sin(tz) + y * Math.cos(tz)];
        [y, z] = [y * Math.cos(tx) - z * Math.sin(tx), y * Math.sin(tx) + z * Math.cos(tx)];
        return [head[0] + rx * x, head[1] + ry * y, head[2] + rz * z];
      };
      // [위도, 거리]: 거리는 머리카락 겉에서 더 띄우는 정도
      const prof: [number, number][] = [[0.62, -0.05], [0.63, 0.035], [0.7, 0.045], [0.72, 0.07], [0.7, 0.17], [0.76, 0.24], [0.88, 0.255], [1.04, 0.22], [1.22, 0.175], [1.4, 0.15], [Math.PI / 2, 0.145]];
      const nu = 40;
      const st = m.count, t0 = m.triCount;
      for (const [el, k] of prof) for (let i = 0; i < nu; i++) {
        const az = (i / nu) * Math.PI * 2;
        // 오른쪽 뒤로 더 늘어진다
        const sag = Math.max(0, k - 0.045) * 0.55 * Math.cos(az - 1.9);
        const fold = Math.max(0, k - 0.05) * 0.06 * Math.sin(az * 9);
        m.vert(place(az, el - Math.max(0, sag) * 0.6, hairK + k + sag + fold), HW);
      }
      for (let r = 0; r + 1 < prof.length; r++) for (let i = 0; i < nu; i++) {
        const p = st + r * nu + i, q = st + r * nu + ((i + 1) % nu);
        m.tri(p, q, q + nu);
        m.tri(p, q + nu, p + nu);
      }
      m.orientOutward(t0, m.triCount, head);
      const top = place(0, Math.PI / 2, hairK + 0.13), tip = place(0.6, Math.PI / 2 - 0.05, hairK + 0.3);
      const fr = frames([top, tip], [0, 0, 1]);
      sweep(m, [top, tip].map((c, i) => ({ c, a: fr[i].a, b: fr[i].b, r1: rx * 0.035, r2: rx * 0.035, w: HW })), { segs: 8, capEnd: true });
      break;
    }
  }

  // ---------- 목 소품 ----------
  if (o.neck !== 'none') {
    const m = o.neck === 'choker' ? M('neckAcc', '#1d1a22', 0.001) : M('neckAcc', o.headColor);
    const y = o.neck === 'choker' ? d.neckY + (d.chinY - d.neckY) * 0.35 : d.neckY + 0.005;
    const r = d.neckR * (o.neck === 'choker' ? 1.08 : 1.7);
    const path: Vec3[] = [];
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      path.push([Math.sin(a) * r, y, Math.cos(a) * r * 0.95 - 0.008]);
    }
    const fr = frames(path, [0, 1, 0]);
    const thick = o.neck === 'choker' ? [0.004, 0.0035] : [0.02 * ws, 0.012 * ws];
    sweep(m, path.map((c, i) => ({ c, a: fr[i].a, b: fr[i].b, r1: thick[0], r2: thick[1], w: blend(bi('neck'), bi('upperChest'), o.neck === 'choker' ? 0 : 0.6) })), { segs: 8 });
    if (o.neck === 'scarf') {
      const z = profile(torsoDims(sk).zs, y - 0.12) + 0.02 * ws + d.bust * ws * 0.03;
      const tail: Vec3[] = [[r * 0.4, y - 0.01, r], [r * 0.6, y - 0.08 * ws, z], [r * 0.7, y - 0.18 * ws, z + d.bust * ws * 0.03]];
      const ft = frames(tail, [0, 0, 1]);
      sweep(m, tail.map((c, i) => ({ c, a: ft[i].a, b: ft[i].b, r1: 0.03 * ws, r2: 0.007 * ws, w: [[bi('upperChest'), 1]] as Weights })), { segs: 8, capStart: true, capEnd: true });
    }
  }
}

const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** 나비 리본: 매듭 + 양쪽 고리 + 늘어진 끈 */
export function ribbon(m: MeshData, c: Vec3, facing: Vec3, size: number, w: Weights): void {
  const f = norm(facing);
  const side = norm(Math.abs(f[1]) < 0.9 ? cross([0, 1, 0], f) : cross([1, 0, 0], f));
  const up = cross(f, side);
  const blob = (p: Vec3, r: Vec3, ax: Vec3, ay: Vec3, az: Vec3) =>
    latLong(m, (u, v) => {
      const ph = u * Math.PI * 2, th = -Math.PI / 2 + Math.PI * v;
      return add(p, add(mul(ax, r[0] * Math.cos(th) * Math.sin(ph)), add(mul(ay, r[1] * Math.sin(th)), mul(az, r[2] * Math.cos(th) * Math.cos(ph)))));
    }, 10, 6, () => w);
  blob(c, [size * 0.18, size * 0.2, size * 0.14], side, up, f);
  for (const s of [1, -1]) {
    const lobe = add(c, add(mul(side, s * size * 0.45), mul(up, size * 0.08)));
    blob(lobe, [size * 0.42, size * 0.3, size * 0.1], side, up, f);
    const t0 = add(c, mul(side, s * size * 0.1));
    const pts: Vec3[] = [t0, add(t0, add(mul(side, s * size * 0.25), mul(up, -size * 0.45))), add(t0, add(mul(side, s * size * 0.38), mul(up, -size * 0.85)))];
    const fr = frames(pts, f);
    sweep(m, pts.map((p, i) => ({ c: p, a: fr[i].a, b: fr[i].b, r1: size * 0.12, r2: size * 0.03, w })), { segs: 6, capStart: true, capEnd: true });
  }
}
