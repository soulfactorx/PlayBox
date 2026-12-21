# 1단계: 원본 GLB를 매끄럽게(면 4배) 만들고 VRM 뼈대를 넣어 자동으로 몸에 붙인다. (bpy로 실행)
import sys,os
HERE=os.path.dirname(os.path.abspath(__file__))
SRC=os.path.join(HERE,'src','alexzart-anime-girl-base.glb'); JOINTS=os.path.join(HERE,'joints.json'); OUT_BLEND=sys.argv[sys.argv.index('--')+1] if '--' in sys.argv else '/tmp/pb-base-rigged.blend'
import bpy,bmesh,json,sys
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
body=[o for o in bpy.data.objects if o.type=='MESH' and o.name.startswith('Body')][0]
for o in list(bpy.data.objects):
    if o.type=='MESH' and o!=body: bpy.data.objects.remove(o)
# bake transform, drop parents
mw=body.matrix_world.copy(); body.parent=None; body.data.transform(mw); body.matrix_world.identity()
for o in list(bpy.data.objects):
    if o!=body: bpy.data.objects.remove(o)
bpy.context.view_layer.objects.active=body; body.select_set(True)
bm=bmesh.new(); bm.from_mesh(body.data)
bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-5)
bmesh.ops.join_triangles(bm,faces=bm.faces,angle_face_threshold=0.7,angle_shape_threshold=0.7)
bm.to_mesh(body.data); bm.free()
q=sum(1 for p in body.data.polygons if len(p.vertices)==4); print('quads',q,'polys',len(body.data.polygons))
SC=100.0
body.data.transform(__import__('mathutils').Matrix.Scale(SC,4))
J=json.load(open(JOINTS))
arm=bpy.data.armatures.new('Armature'); ao=bpy.data.objects.new('Armature',arm); bpy.context.collection.objects.link(ao)
bpy.context.view_layer.objects.active=ao; bpy.ops.object.mode_set(mode='EDIT')
eb={}
for name,(head,tail,parent) in J.items():
    b=arm.edit_bones.new(name); b.head=Vector((head[0],-head[2],head[1]))*SC; b.tail=Vector((tail[0],-tail[2],tail[1]))*SC; eb[name]=(b,parent)
for name,(b,p) in eb.items():
    if p: b.parent=eb[p][0]; 
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); ao.select_set(True); bpy.context.view_layer.objects.active=ao
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
empty=[v.index for v in body.data.vertices if not v.groups]
print('verts without weights',len(empty))
bpy.ops.object.select_all(action='DESELECT')
body.data.transform(__import__('mathutils').Matrix.Scale(1/SC,4))
ao.data  # scale armature back
bpy.context.view_layer.objects.active=ao; ao.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for b in ao.data.edit_bones: b.head/=SC; b.tail/=SC
bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.view_layer.objects.active=body; body.select_set(True)
m=body.modifiers.new('sub','SUBSURF'); m.levels=1; m.render_levels=1
bpy.ops.object.modifier_move_to_index(modifier='sub',index=0)
bpy.ops.object.modifier_apply(modifier='sub')
bpy.ops.object.shade_smooth()
print('verts after subsurf',len(body.data.vertices), 'unweighted', sum(1 for v in body.data.vertices if not v.groups))
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
