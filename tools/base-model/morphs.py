# 모프(모양 바꾸기) 목록. 이름은 sculpt.ts 키와 같게. 값 +1일 때 꼭짓점 이동량을 만든다.
import numpy as np
def sstep(a,b,x):
    t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
class Ctx:
    def __init__(s,P,N,J,W,bones,rest):
        s.P=P.astype(np.float64); s.N=N.astype(np.float64); s.J=J; s.W=W; s.bones=bones; s.rest=rest
        s.x,s.y,s.z=s.P[:,0],s.P[:,1],s.P[:,2]
    def bw(s,*names):
        w=np.zeros(len(s.P))
        for nm in names:
            b=s.bones.index(nm); w+=(s.W*(s.J==b)).sum(1)
        return w
    def ell(s,c,r,mirror=False):
        def one(c):
            d=((s.P-np.array(c,float))/np.array(r,float))**2; t=np.sqrt(d.sum(1))
            w=np.clip(1-t,0,1); return w*w*(3-2*w)
        if not mirror: return one(c)
        return np.maximum(one(c),one([-c[0],c[1],c[2]]))
    def radial(s,bone,k,along=None):
        h=np.array(s.rest[bone]['head']); t=np.array(s.rest[bone]['tail']); u=t-h; L=np.linalg.norm(u); u/=L
        a=np.clip((s.P-h)@u,0,L); proj=h+a[:,None]*u
        f=np.ones(len(s.P)) if along is None else along(a/L)
        return (s.P-proj)*(k*s.bw(bone)*f)[:,None]
def build(c):
    P,x,y,z=c.P,c.x,c.y,c.z; n=len(P); Z=lambda: np.zeros((n,3))
    sg=np.sign(x)+(x==0)
    head=c.bw('head'); neckhead=head+0.5*c.bw('neck')
    out={}
    def put(name,D): out[name]=D
    # ---- face shape
    D=Z(); D[:,0]=0.07*x*head; put('headWidth',D)
    front=sstep(-0.09,-0.02,z)
    D=Z(); D[:,1]=-0.12*np.clip(1.395-y,0,None)*sstep(1.27,1.31,y)*head*front; put('faceLength',D)
    g=np.exp(-((y-1.335)/0.03)**2)
    D=Z(); D[:,0]=0.16*x*g*head*sstep(-0.11,-0.05,z); put('jaw',D)
    w=c.ell([0,1.31,0.0],[0.035,0.028,0.05]); D=Z(); D[:,0]=-0.3*x*w; D[:,1]=-0.007*w; D[:,2]=0.003*w; put('chin',D)
    w=c.ell([0.05,1.352,0.02],[0.032,0.026,0.04],True); D=c.N*(0.006*w)[:,None]; put('cheek',D)
    D=Z(); D[:,1]=0.1*np.clip(y-1.42,0,None)*head; put('foreheadHeight',D)
    w=c.ell([0,1.46,0.0],[0.1,0.05,0.09]); D=Z(); D[:,0]=0.12*x*w; put('foreheadWidth',D)
    w=c.ell([0,1.455,0.03],[0.06,0.04,0.05]); D=Z(); D[:,2]=0.008*w; put('foreheadRound',D)
    w=c.ell([0.072,1.425,-0.03],[0.03,0.032,0.04],True); D=Z(); D[:,0]=sg*0.006*w; put('templeWidth',D)
    w=c.ell([0.065,1.372,-0.01],[0.03,0.026,0.04],True); D=Z(); D[:,0]=sg*0.006*w; put('cheekboneWidth',D)
    D=Z(); D[:,1]=0.005*w; put('cheekboneHeight',D)
    w=c.ell([0.055,1.332,-0.045],[0.045,0.036,0.07],True); D=Z(); D[:,0]=sg*0.005*w; D[:,1]=-0.0015*w; put('jawAngle',D)
    w=c.ell([0.045,1.33,-0.02],[0.045,0.03,0.07],True); D=Z(); D[:,1]=0.006*w; put('jawHeight',D)
    w=c.ell([0,1.31,0.005],[0.032,0.022,0.04]); D=Z(); D[:,0]=0.3*x*w; put('chinWidth',D)
    w=c.ell([0,1.312,0.0],[0.035,0.026,0.05]); D=Z(); D[:,2]=0.007*w; put('chinForward',D)
    wf=sstep(-0.05,0.02,z)*sstep(1.29,1.33,y)*(1-sstep(1.40,1.50,y))*head
    D=Z(); D[:,2]=0.18*(z+0.05)*wf; put('faceDepth',D)
    # ---- nose
    w=c.ell([0,1.385,0.035],[0.013,0.025,0.03]); D=Z(); D[:,2]=0.006*w; put('nose',D)
    tip=np.array([0,1.371,0.05]); w=c.ell(tip,[0.013,0.011,0.016]); D=(P-tip)*(0.45*w)[:,None]; put('noseTip',D)
    w=c.ell([0,1.37,0.04],[0.022,0.02,0.03]); D=Z(); D[:,0]=0.4*x*w; put('noseWidth',D)
    w=c.ell([0,1.368,0.045],[0.016,0.016,0.02]); D=Z(); D[:,1]=-0.005*w; D[:,2]=0.003*w; put('noseLength',D)
    w=c.ell([0,1.372,0.04],[0.02,0.024,0.03]); D=Z(); D[:,1]=0.006*w; put('noseY',D)
    # ---- ears
    ear=sstep(0.072,0.08,np.abs(x))*c.ell([0.088,1.403,-0.075],[0.03,0.05,0.04],True)
    ear=np.clip(ear*1.6,0,1)
    root=np.stack([sg*0.079,np.full(n,1.40),np.full(n,-0.07)],1)
    D=(P-root)*(0.35*ear)[:,None]; put('earSize',D)
    D=Z(); D[:,1]=0.012*ear; put('earHeight',D)
    t=np.clip((y-1.395)/0.04,0,1)**2*ear; D=Z(); D[:,0]=sg*0.012*t; D[:,1]=0.035*t; D[:,2]=-0.012*t; put('earPointy',D)
    D=Z(); D[:,0]=sg*0.5*np.clip(-0.07-z,0,None)*ear; put('earAngle',D)
    # ---- body
    for sx in (1,-1):
        pass
    cb=np.array([0.05,1.125,0.015]); wb=c.ell([0.05,1.13,0.05],[0.07,0.065,0.06],True)*sstep(0.0,0.03,z)
    cc=np.stack([sg*0.05,np.full(n,1.125),np.full(n,0.015)],1)
    D=(P-cc)*(0.45*wb)[:,None]; put('bust',D)
    torso=c.bw('hips','spine','chest','upperChest')
    ax=np.stack([np.zeros(n),y,np.full(n,-0.03)],1)
    g=np.exp(-((y-0.99)/0.06)**2); D=(P-ax)*(0.14*g*torso)[:,None]; D[:,1]=0; put('waist',D)
    g=np.exp(-((y-0.86)/0.07)**2); D=Z(); D[:,0]=0.14*x*g; D[:,2]=0.10*(z+0.03)*g; put('hips',D)
    g=np.exp(-((y-1.13)/0.07)**2)*(1-c.bw('leftUpperArm','rightUpperArm','leftLowerArm','rightLowerArm','leftHand','rightHand')); D=Z(); D[:,0]=0.10*x*g; put('chestWidth',D)
    D=Z(); nk=c.bw('neck')*sstep(1.24,1.27,y); D[:,0]=0.25*x*nk; D[:,2]=0.25*(z+0.05)*nk; put('neckThick',D)
    put('upperArm',c.radial('leftUpperArm',0.22)+c.radial('rightUpperArm',0.22))
    put('forearm',c.radial('leftLowerArm',0.22)+c.radial('rightLowerArm',0.22))
    put('thigh',c.radial('leftUpperLeg',0.2)+c.radial('rightUpperLeg',0.2))
    put('calf',c.radial('leftLowerLeg',0.22,lambda a:np.exp(-((a-0.35)/0.25)**2))+c.radial('rightLowerLeg',0.22,lambda a:np.exp(-((a-0.35)/0.25)**2)))
    kn=lambda a:np.exp(-((a-1.0)/0.12)**2); kn2=lambda a:np.exp(-((a-0.0)/0.12)**2)
    put('knee',c.radial('leftUpperLeg',0.2,kn)+c.radial('rightUpperLeg',0.2,kn)+c.radial('leftLowerLeg',0.2,kn2)+c.radial('rightLowerLeg',0.2,kn2))
    an=lambda a:np.exp(-((a-0.95)/0.12)**2)
    put('ankle',c.radial('leftLowerLeg',0.25,an)+c.radial('rightLowerLeg',0.25,an))
    # whole-body thickness (build)
    D=Z()
    for b in ['spine','chest','upperChest','hips']:
        pass
    D+= (P-ax)*(0.12*torso)[:,None]*np.array([1,0,1])
    for s in ('left','right'):
        for b in ('UpperArm','LowerArm','UpperLeg','LowerLeg'): D+=c.radial(s+b,0.12)
    D[:,:]*= (1-head)[:,None]; put('build',D)
    return out
