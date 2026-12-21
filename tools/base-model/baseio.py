# 기본 모델 형식 읽기
# render base.json/bin, optional pose: python3 -I baseview.py base out.png [pose]
import json,numpy as np
def loadbase(p):
    m=json.load(open(p+'.json')); b=open(p+'.bin','rb').read()
    def get(r): return np.frombuffer(b,r['dtype'],count=int(np.prod(r['shape'])),offset=r['offset']).reshape(r['shape'])
    B={k:get(r) for k,r in m['buffers'].items()}
    M={k:(get(r['index']),get(r['delta'])) for k,r in m['morphs'].items()}
    return m,B,M
