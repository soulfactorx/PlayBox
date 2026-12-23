# 4단계: 얼굴과 다리 자세를 애니 게임 캐릭터답게 다듬는다. python3 -I refine.py <post.py 결과> <출력>
#  - 입: 벌어진 입술과 입 안쪽 주머니를 떼어 내고, 은은한 입술 굴곡이 있는 매끈한 면으로 메운다 (입 모양은 공방이 그린다)
#  - 얼굴: 코를 작게, 볼을 조금 넓게, 턱을 부드럽게, 머리통을 둥글게
#  - 다리: 벌리고 선 다리를 곧게 모으고 뼈 자리도 같이 옮긴다
import os, sys, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import baseio, morphs
src, dst = sys.argv[1], sys.argv[2]
m, B, _ = baseio.loadbase(src)
P = B['position'].astype(np.float64).copy(); I = B['index'].reshape(-1, 3).astype(np.int64)
J = B['joints'].copy(); W = B['weights'].copy()
HEAD = m['bones'].index('head')
sstep = morphs.sstep

def normals(P, I):
    F = P[I]; fn = np.cross(F[:, 1]-F[:, 0], F[:, 2]-F[:, 0]); N = np.zeros_like(P)
    for k in range(3): np.add.at(N, I[:, k], fn)
    return N/(np.linalg.norm(N, axis=1, keepdims=True)+1e-12)

# ---------- 입 메우기 ----------
C = np.array([0, 1.3435]); R = np.array([0.029, 0.0185])
rad = np.hypot((P[:, 0]-C[0])/R[0], (P[:, 1]-C[1])/R[1])
cut = (rad < 1) & (P[:, 2] > -0.02)
keep = ~cut[I].any(1)
K = I[keep]
# 가장 큰 덩어리만 남긴다 (입 안쪽 주머니 조각 버리기)
par = np.arange(len(P))
def find(a):
    while par[a] != a: par[a] = par[par[a]]; a = par[a]
    return a
for t in K:
    a = find(t[0])
    for v in t[1:]:
        b = find(v)
        if a != b: par[b] = a
root = np.array([find(t[0]) for t in K]); u, c = np.unique(root, return_counts=True)
K = K[root == u[c.argmax()]]
# 가장자리 고리
E = np.concatenate([K[:, [0, 1]], K[:, [1, 2]], K[:, [2, 0]]]); S = {(a, b) for a, b in E}
nxt = {b: a for a, b in S if (b, a) not in S}     # 구멍을 채울 면의 방향
loop = [next(iter(nxt))]
while nxt[loop[-1]] != loop[0]: loop.append(nxt[loop[-1]])
assert len(loop) == len(nxt), '구멍이 하나가 아니에요'
loop = np.array(loop)
# 둘레 면을 얇은 판으로 이어서 가운데 높이를 구한다
near = np.unique(K); near = near[(np.hypot((P[near, 0])/(R[0]*1.5), (P[near, 1]-C[1])/(R[1]*1.45)) < 1) & (P[near, 2] > 0)]
def tps(d2): return np.where(d2 > 0, d2*np.log(d2+1e-300), 0)
Q = P[near][:, :2]*50; n = len(Q); A = np.zeros((n+3, n+3))
A[:n, :n] = tps(((Q[:, None]-Q[None])**2).sum(-1)) + 0.02*np.eye(n); A[:n, n] = 1; A[:n, n+1:] = Q; A[n:, :n] = A[:n, n:].T
co = np.linalg.solve(A, np.r_[P[near, 2], 0, 0, 0])
def height(xy):
    q = xy*50; return tps(((q[:, None]-Q[None])**2).sum(-1))@co[:n] + co[n] + q@co[n+1:]
rings = 9; L = len(loop); newP = []; ids = [loop]
base = len(P)
for r in range(1, rings):
    k = 1-r/rings; xy = C+(P[loop][:, :2]-C)*k; ids.append(np.arange(base+len(newP), base+len(newP)+L)); newP += [[*q, z] for q, z in zip(xy, height(xy))]
ci = base+len(newP); newP.append([*C, height(C[None])[0]])
T = []
for a, b in zip(ids[:-1], ids[1:]):
    for i in range(L):
        j = (i+1) % L; T += [[a[i], a[j], b[j]], [a[i], b[j], b[i]]]
for i in range(L): T.append([ids[-1][i], ids[-1][(i+1) % L], ci])
P = np.concatenate([P, np.array(newP)]); I = np.concatenate([K, np.array(T)])
J = np.concatenate([J, np.tile(np.array([[HEAD, 0, 0, 0]], np.uint8), (len(newP), 1))]); W = np.concatenate([W, np.tile(np.array([[1, 0, 0, 0]], np.float32), (len(newP), 1))])
used = np.unique(I); re = np.full(len(P), -1); re[used] = np.arange(len(used)); P, J, W, I = P[used], J[used], W[used], re[I]
# 턱은 목을 따라 움직이지 않게 머리뼈에만 붙인다
solid = sstep(1.292, 1.312, P[:, 1]+np.clip(P[:, 2]-0.0, -0.06, 0)*0.55)*sstep(-0.075, -0.02, P[:, 2])
for i in np.nonzero(solid > 0)[0]:
    w = W[i]*(1-solid[i]); h = np.nonzero(J[i] == HEAD)[0]
    if len(h): w[h[0]] += solid[i]
    else: k = w.argmin(); w[k] = solid[i]; J[i, k] = HEAD
    W[i] = w/w.sum()
hw = (W*(J == HEAD)).sum(1)

def g(p, c, r):  # 부드러운 언덕
    d = ((p-np.array(c))/np.array(r))**2; return np.exp(-d.sum(1))
def gm(p, c, r): return g(p, c, r)+g(p, [-c[0], c[1], c[2]], r)

# ---------- 얼굴 ----------
MY = 1.3435
x, y, z = P.T
# 이어 붙인 자리 고르기
def relax(sel, it, lam=0.5):
    E = np.unique(np.sort(np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]), 1), axis=0); deg = np.bincount(E.ravel(), minlength=len(P))
    for _ in range(it):
        S = np.zeros_like(P); np.add.at(S, E[:, 0], P[E[:, 1]]); np.add.at(S, E[:, 1], P[E[:, 0]]); P[:] += (lam*sel)[:, None]*(S/deg[:, None]-P)
rr = np.hypot(P[:, 0]/0.036, (P[:, 1]-MY)/0.024); relax(np.where(P[:, 2] > 0, np.clip(1.25-rr, 0, 1), 0)*1.0, 30)
relax(np.clip(gm(P, [0.045, 1.395, 0.01], [0.03, 0.022, 0.03])*1.3, 0, 1), 60)
x, y, z = P.T
# 은은한 입술: 가운데 홈, 아랫입술 볼록, 그 아래 오목
wz = (z > 0)
P[:, 2] += wz*(0.0010*np.exp(-(x/0.0095)**2-((y-(MY-0.0036))/0.0030)**2) + 0.0006*np.exp(-(x/0.0100)**2-((y-(MY+0.0032))/0.0026)**2)
               - 0.0009*np.exp(-(x/0.0120)**2-((y-MY)/0.0016)**2) - 0.0009*np.exp(-(x/0.0110)**2-((y-(MY-0.0092))/0.0036)**2))
# 코: 앞으로 나온 양을 줄이고 살짝 들린 코끝
face = 0.0345
wn = np.exp(-(x/0.015)**2-((y-1.373)/0.017)**2)*wz
P[:, 2] -= np.clip(P[:, 2]-face, 0, None)*0.30*np.clip(wn*1.25, 0, 1)
P[:, 1] += 0.0025*np.exp(-(x/0.010)**2-((y-1.369)/0.009)**2)*wz
P[:, 0] *= 1-0.22*np.exp(-(x/0.012)**2-((y-1.370)/0.010)**2)*wz
# 미간·이마: 옆모습의 움푹한 곳을 메운다
P[:, 2] += 0.0034*np.exp(-(x/0.032)**2-((y-1.402)/0.017)**2)*wz*hw
P[:, 2] += 0.0022*np.exp(-(x/0.05)**2-((y-1.425)/0.02)**2)*wz*hw
# 볼을 조금 넓게, 턱 옆은 부드럽게, 턱 끝은 살짝 좁게
x, y, z = P.T
side = sstep(-0.10, -0.03, z)
P[:, 0] *= 1+hw*(0.055*np.exp(-((y-1.372)/0.030)**2)*side + 0.05*sstep(1.40, 1.46, y))
P[:, 0] *= 1-hw*0.10*np.exp(-((y-1.316)/0.012)**2)*sstep(-0.03, 0.0, z)
P[:, 1] += hw*0.0035*np.exp(-(x/0.03)**2-((y-1.307)/0.012)**2)*sstep(-0.03, 0.0, z)
P[:, 1] = np.where(y > 1.44, 1.44+(P[:, 1]-1.44)*0.985, P[:, 1])

# ---------- 다리 모으기 ----------
rest = {k: {'head': np.array(v['head']), 'tail': np.array(v['tail'])} for k, v in m['boneRest'].items()}
def rot_from(a, b):
    a = a/np.linalg.norm(a); b = b/np.linalg.norm(b); v = np.cross(a, b); c = a@b; X = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); return np.eye(3)+X+X@X/(1+c)
bones = m['bones']; Rb = np.tile(np.eye(3), (len(bones), 1, 1)); O = np.array([rest[b]['head'] for b in bones]); Nw = O.copy()
for s, sx in (('left', 1), ('right', -1)):
    hip, knee, ank, toe = [rest[s+b]['head'] for b in ('UpperLeg', 'LowerLeg', 'Foot', 'Toes')]
    k2 = np.array([sx*0.0835, knee[1], -0.056]); k2 = hip+(k2-hip)/np.linalg.norm(k2-hip)*np.linalg.norm(knee-hip)
    a2 = np.array([sx*0.0815, 0, -0.078]); a2[1] = k2[1]-np.sqrt(((ank-knee)**2).sum()-((a2-k2)[[0, 2]]**2).sum())
    R1 = rot_from(knee-hip, k2-hip); R2 = rot_from(ank-knee, a2-k2)
    f = toe-ank; ang = np.arctan2(f[0], f[2])-sx*np.radians(5); ca, sa = np.cos(-ang), np.sin(-ang); R3 = np.array([[ca, 0, sa], [0, 1, 0], [-sa, 0, ca]])
    for b, R, h in (('UpperLeg', R1, hip), ('LowerLeg', R2, k2), ('Foot', R3, a2), ('Toes', R3, a2+R3@(toe-ank))): i = bones.index(s+b); Rb[i] = R; Nw[i] = h
Q = np.zeros_like(P)
for k in range(4): j = J[:, k]; Q += W[:, k:k+1]*(np.einsum('nij,nj->ni', Rb[j], P-O[j])+Nw[j])
low = Q[:, 1].min(); 
P = Q; P[:, 1] -= low*0  # 바닥 맞춤은 공방(shape.ts)이 한다
for i, b in enumerate(bones):
    t = rest[b]['tail']; rest[b] = {'head': Nw[i].tolist(), 'tail': (Nw[i]+Rb[i]@(t-O[i])).tolist()}
m['boneRest'] = rest
# 가랑이 안쪽 겹침 고르기
relax(np.clip(g(P, [0, 0.79, -0.03], [0.05, 0.035, 0.09])*1.2, 0, 0.9), 25)

N = normals(P, I)
ctx = morphs.Ctx(P, N, J, W, bones, rest); MS = morphs.build(ctx)
m['buffers'] = {}; m['morphs'] = {}; blob = bytearray()
def put(name, arr, d):
    off = len(blob); b = np.ascontiguousarray(arr).tobytes(); blob.extend(b)
    while len(blob) % 4: blob.append(0)
    d[name] = {'offset': off, 'length': len(b), 'dtype': str(arr.dtype), 'shape': list(arr.shape)}
put('position', P.astype(np.float32), m['buffers']); put('normal', N.astype(np.float32), m['buffers']); put('index', I.ravel().astype(np.uint32), m['buffers']); put('joints', J, m['buffers']); put('weights', W.astype(np.float32), m['buffers'])
for k, D in MS.items():
    idx = np.nonzero(np.abs(D).max(1) > 2e-5)[0].astype(np.uint32); m['morphs'][k] = {}; put('index', idx, m['morphs'][k]); put('delta', D[idx].astype(np.float32), m['morphs'][k])
m['vertexCount'] = len(P); m['indexCount'] = I.size
front = lambda px, py, r=0.004: float(P[(np.hypot(P[:, 0]-px, P[:, 1]-py) < r) & (P[:, 2] > 0), 2].max())
L = m['landmarks']; L['top'] = float(P[:, 1].max()); L['mouth'] = [0, MY, front(0, MY)]; L['noseTip'] = [0, 1.3725, front(0, 1.3725)]; L['chin'] = [0, 1.3085, 0.010]
if '얼굴' not in m['credit']['changes']: m['credit']['changes'] = 'PlayBox: smoothed (subdivided), eye/chest/crotch areas filled, mouth closed, face and legs reshaped, VRM skeleton and weights, morph targets added'
json.dump(m, open(dst+'.json', 'w')); open(dst+'.bin', 'wb').write(blob)
print('꼭짓점', len(P), '삼각형', len(I), '바이트', len(blob), '바닥', P[:, 1].min())
