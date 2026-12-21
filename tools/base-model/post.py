# 3단계: 눈 자리·가슴·가랑이 세부를 매끄럽게 메우고 모프를 만들어 넣는다. python3 post.py <입력> <출력> [메우기 반복]
import sys,json,numpy as np
import os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); import baseio as baseview
src,dst=sys.argv[1],sys.argv[2]
m,B,_=baseview.loadbase(src)
P=B['position'].astype(np.float64).copy(); I=B['index'].reshape(-1,3).astype(np.int64)
n=len(P)
# adjacency (sparse via edge list)
E=np.concatenate([I[:,[0,1]],I[:,[1,2]],I[:,[2,0]]]); E=np.unique(np.sort(E,1),axis=0)
deg=np.bincount(E.ravel(),minlength=n).astype(float)
def lap(X):
    S=np.zeros_like(X); np.add.at(S,E[:,0],X[E[:,1]]); np.add.at(S,E[:,1],X[E[:,0]])
    return S/deg[:,None]-X
def smooth(X,w,it,lam=0.5):
    X=X.copy()
    for _ in range(it): X+=lam*w[:,None]*lap(X)
    return X
def ell(c,r,front=None):
    d=((P-np.array(c))/np.array(r))**2; t=np.sqrt(d.sum(1))
    w=np.clip(1-t,0,1); w=w*w*(3-2*w)
    if front is not None: w*= (P[:,2]>front)
    return w
w=np.zeros(n)
for sx in (1,-1):
    w=np.maximum(w,ell([sx*0.046,1.395,0.01],[0.055,0.042,0.07],front=-0.04))   # eye socket fill
    w=np.maximum(w,ell([sx*0.047,1.14,0.066],[0.02,0.02,0.03]))                  # chest detail
w=np.maximum(w,ell([0,0.86,0.03],[0.05,0.06,0.05]))
w=np.maximum(w,ell([0,1.346,0.04],[0.03,0.014,0.04])*0.8)                               # crotch detail
# 1) core regions: harmonic fill (bilaplacian-ish smooth surface), 2) blend edges
core=w>0.35
for _ in range(int(sys.argv[3]) if len(sys.argv)>3 else 3000):
    L=lap(P); P[core]+=0.9*L[core]
P=smooth(P,np.clip(w*1.5,0,1),40)
B['position']=P.astype(np.float32)
# recompute normals
F=P[I]; fn=np.cross(F[:,1]-F[:,0],F[:,2]-F[:,0]); Nn=np.zeros_like(P)
for k in range(3): np.add.at(Nn,I[:,k],fn)
Nn/=np.linalg.norm(Nn,axis=1,keepdims=True)+1e-12; B['normal']=Nn.astype(np.float32)
import morphs
ctx=morphs.Ctx(P,Nn,B['joints'],B['weights'],m['bones'],m['boneRest'])
MS=morphs.build(ctx)
m['buffers']={}; m['morphs']={}; blob=bytearray()
def put(name,arr,dst):
    off=len(blob); b=arr.tobytes(); blob.extend(b)
    while len(blob)%4: blob.append(0)
    dst[name]={'offset':off,'length':len(b),'dtype':str(arr.dtype),'shape':list(arr.shape)}
for k in ('position','normal','index','joints','weights'): put(k,np.ascontiguousarray(B[k]),m['buffers'])
for k,D in MS.items():
    idx=np.nonzero(np.abs(D).max(1)>2e-5)[0].astype(np.uint32)
    m['morphs'][k]={}; put('index',idx,m['morphs'][k]); put('delta',D[idx].astype(np.float32),m['morphs'][k])
m['credit']={'title':'Anime girl model T-pose base FREE','author':'ALexz.art','license':'CC-BY-4.0','licenseUrl':'http://creativecommons.org/licenses/by/4.0/','source':'https://sketchfab.com/3d-models/anime-girl-model-t-pose-base-free-5a1ef64055c748fd94447adbfa5a88a2','changes':'PlayBox: smoothed (subdivided), eye/chest/crotch areas filled, VRM skeleton and weights, morph targets added'}
# 기준점 (원본 측정값, m)
m['landmarks']={'top':float(P[:,1].max()),'chin':[0,1.306,0.010],'eye':[0.046,1.395,0.012],'noseTip':[0,1.371,0.050],'mouth':[0,1.346,0.036],'earRoot':[0.079,1.40,-0.07],'bust':[0.047,1.14,0.068],'crotch':0.79}
json.dump(m,open(dst+'.json','w')); open(dst+'.bin','wb').write(blob)
print('morphs',len(MS),'bytes',len(blob),{k:len(np.nonzero(np.abs(D).max(1)>2e-5)[0]) for k,D in MS.items()})
