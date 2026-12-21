# 2단계: 뼈대 붙은 .blend → 공방 기본 모델 형식(.json + .bin). 좌표는 glTF(위 +Y, 앞 +Z)로 바꾼다.
# rigged.blend -> base.json + base.bin (our own simple format)
import bpy,bmesh,json,struct,sys,numpy as np
BONES=['hips','spine','chest','upperChest','neck','head','leftShoulder','leftUpperArm','leftLowerArm','leftHand','rightShoulder','rightUpperArm','rightLowerArm','rightHand','leftUpperLeg','leftLowerLeg','leftFoot','leftToes','rightUpperLeg','rightLowerLeg','rightFoot','rightToes']
out=sys.argv[sys.argv.index('--')+1]
body=bpy.data.objects['Body_Mat_0'] if 'Body_Mat_0' in bpy.data.objects else [o for o in bpy.data.objects if o.type=='MESH'][0]
ao=[o for o in bpy.data.objects if o.type=='ARMATURE'][0]
me=body.data
me.calc_loop_triangles()
def G(a): a=np.asarray(a,np.float32); return np.stack([a[...,0],a[...,2],-a[...,1]],-1)
n=len(me.vertices)
P=G([v.co[:] for v in me.vertices])
N=G([v.normal[:] for v in me.vertices])
I=np.array([t.vertices[:] for t in me.loop_triangles],np.uint32).ravel()
gname={g.index:g.name for g in body.vertex_groups}
J=np.zeros((n,4),np.uint8); W=np.zeros((n,4),np.float32)
for v in me.vertices:
    gs=sorted([(g.weight,BONES.index(gname[g.group])) for g in v.groups if gname[g.group] in BONES and g.weight>1e-4],reverse=True)[:4]
    s=sum(w for w,_ in gs) or 1
    for k,(w,b) in enumerate(gs): J[v.index,k]=b; W[v.index,k]=w/s
morphs={}
if me.shape_keys:
    basis=me.shape_keys.reference_key
    for kb in me.shape_keys.key_blocks:
        if kb==basis: continue
        D=G([d.co[:] for d in kb.data])-P
        idx=np.nonzero(np.abs(D).max(1)>1e-6)[0].astype(np.uint32)
        morphs[kb.name]=(idx,D[idx])
bones={b.name:{'head':G(b.head_local[:]).tolist(),'tail':G(b.tail_local[:]).tolist()} for b in ao.data.bones}
meta={'format':'playbox-base','version':1,'vertexCount':n,'indexCount':len(I),'bones':BONES,'boneRest':bones,'buffers':{}, 'morphs':{}, 'extras': json.loads(body.get('pb_extras','{}'))}
blob=bytearray()
def put(name,arr,dst=None):
    off=len(blob); b=arr.tobytes(); blob.extend(b)
    while len(blob)%4: blob.append(0)
    rec={'offset':off,'length':len(b),'dtype':str(arr.dtype),'shape':list(arr.shape)}
    (dst if dst is not None else meta['buffers'])[name]=rec
put('position',P); put('normal',N); put('index',I); put('joints',J); put('weights',W)
for k,(idx,D) in morphs.items():
    meta['morphs'][k]={}; put('index',idx,meta['morphs'][k]); put('delta',D.astype(np.float32),meta['morphs'][k])
open(out+'.bin','wb').write(blob); json.dump(meta,open(out+'.json','w'))
print('exported',n,'verts',len(I)//3,'tris',len(morphs),'morphs',len(blob),'bytes')
