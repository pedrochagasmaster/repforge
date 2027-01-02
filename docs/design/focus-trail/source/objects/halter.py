"""One dumbbell seen with its axis in many directions (it is a solid of revolution, so the axis is all that matters)."""
import os,sys;sys.path[:0]=['objects'];import lib
from lib import *
from PIL import Image
lib.PPMM=.55;T=208;start(40)
G=62;R=88;L=104;ch=aco(asp=.13);bo=borracha(semente=3);P=[lathe([(-G,0,0),(-G,15,0),(G,15,0),(G,0,0)],recartilha(raio=16),closed=False,seg=96)]
for s in(-1,1):
    P.append(lathe([(s*G,0,0),(s*G,R-10,6),(s*(G+10),R,6),(s*(G+L-10),R,6),(s*(G+L),R-10,6),(s*(G+L),R*.74,2.5),(s*(G+L-4),R*.7,1.2),(s*(G+L-4),0,0)],bo,seg=128,closed=False));P.append(lathe([(s*(G+L-4.2),0,0),(s*(G+L-4.2),R*.69,0),(s*(G+L-1.6),R*.67,.8),(s*(G+L-1.6),0,0)],escovado(),seg=128,closed=False))
e=link(bpy.data.objects.new('e',None))
for o in P:o.parent=e
s=bpy.context.scene;c=bpy.data.cameras.new('c');c.type='ORTHO';o=link(bpy.data.objects.new('c',c));s.camera=o;c.ortho_scale=T/lib.PPMM*S;c.clip_end=600
o.matrix_world=Matrix.Translation(D*80)@Matrix((RIGHT,UP,D)).transposed().to_4x4();s.render.resolution_x=s.render.resolution_y=T
# azimuth in the ground plane every 15 deg, elevation every 15 deg: 12 x 7 covers every axis (a dumbbell has no front)
import os;at=Image.new('RGBA',(T*12,T*7))
for j in range(7):
    for i in range(12 if j<6 else 1):
        a=math.radians(i*15);b=math.radians(j*15) if j<6 else math.radians(90);v=Vector((math.cos(a)*math.cos(b),math.sin(a)*math.cos(b),math.sin(b)))
        e.rotation_mode='QUATERNION';e.rotation_quaternion=Vector((1,0,0)).rotation_difference(v)
        s.render.filepath=os.path.abspath('objects/out/h.png');bpy.ops.render.render(write_still=True);at.paste(Image.open(s.render.filepath),(i*T,j*T))
at.save('objects/out/halteres.png');print('pronto halteres')
