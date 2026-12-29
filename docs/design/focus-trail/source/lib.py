import bpy,math,sys,json,os
from mathutils import Vector,Matrix
PSI,PITCH,PPMM=math.radians(46),math.radians(9),1.5   # yaw off the front, pitch, pixels per mm
S=.01 # 1 unit = 100 mm
FONT=None
def reset(samples=96):
    bpy.ops.wm.read_factory_settings(use_empty=True); s=bpy.context.scene
    s.render.engine='CYCLES'; s.cycles.samples=samples; s.cycles.use_denoising=True; s.cycles.device='CPU'
    s.render.film_transparent=True; s.view_settings.view_transform='AgX'
    try: s.view_settings.look='AgX - Punchy'
    except Exception as e: print(e)
    s.render.image_settings.file_format='PNG'; s.render.image_settings.color_mode='RGBA'
    w=bpy.data.worlds.new('w'); s.world=w; w.use_nodes=True; b=w.node_tree.nodes['Background']; b.inputs[0].default_value=(1,.96,.91,1); b.inputs[1].default_value=.16
    d=Vector((math.sin(PSI)*math.cos(PITCH),-math.cos(PSI)*math.cos(PITCH),math.sin(PITCH)))  # towards camera
    right=Vector((math.cos(PSI),math.sin(PSI),0)); up=d.cross(right)
    s['d']=d; 
    def soft(dirv,w_,h_,e,col=(1,1,1)):
        # far emissive card: the same reflection wherever a part sits on the axis
        v=(right*dirv[0]+up*dirv[1]+d*dirv[2]).normalized(); bpy.ops.mesh.primitive_plane_add(size=1); o=bpy.context.object; o.scale=(w_*100,h_*100,1); o.location=v*150
        o.rotation_mode='QUATERNION'; o.rotation_quaternion=v.to_track_quat('Z','Y'); o.visible_camera=False
        m=bpy.data.materials.new('e'); m.use_nodes=True; n=m.node_tree; n.nodes.clear(); q=n.nodes.new('ShaderNodeEmission'); q.inputs[0].default_value=(*col,1); q.inputs[1].default_value=e; z=n.nodes.new('ShaderNodeOutputMaterial'); n.links.new(q.outputs[0],z.inputs[0]); o.data.materials.append(m)
    soft((-.55,.95,.55),1.9,.9,7.5)            # key, above left
    soft((1.1,.25,.25),.35,2.2,6,(1,.93,.84))  # strip, right edge
    soft((-1.2,-.1,-.25),.5,2.2,7,(1,.95,.9))  # rim, behind left
    soft((.1,1,-.6),2.2,.4,6)                 # rim, behind above
    return s,d,right,up
def mat(name,col,rough=.5,metal=0,bump=0,coat=0,scale=60):
    m=bpy.data.materials.new(name); m.use_nodes=True; n=m.node_tree; p=n.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value=(*col,1); p.inputs['Roughness'].default_value=rough; p.inputs['Metallic'].default_value=metal; p.inputs['Coat Weight'].default_value=coat
    if bump:
        t=n.nodes.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=scale; t.inputs['Detail'].default_value=4
        c=n.nodes.new('ShaderNodeTexCoord'); n.links.new(c.outputs['Object'],t.inputs['Vector'])
        b=n.nodes.new('ShaderNodeBump'); b.inputs['Strength'].default_value=bump; b.inputs['Distance'].default_value=.01; n.links.new(t.outputs[0],b.inputs['Height']); n.links.new(b.outputs[0],p.inputs['Normal'])
    return m
lin=lambda h:tuple((lambda c:c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4)(int(h[i:i+2],16)/255) for i in(1,3,5))
def fillet(P,closed=True,n=6):
    out=[];N=len(P)
    for i,(x,y,r) in enumerate(P):
        a=Vector(P[i-1][:2]);b=Vector((x,y));c=Vector(P[(i+1)%N][:2])
        if r<=0 or(not closed and i in(0,N-1)): out.append((x,y));continue
        u=(a-b);v=(c-b);r=min(r,u.length*.49,v.length*.49);u.normalize();v.normalize();p0=b+u*r;p1=b+v*r
        for k in range(n+1):
            t=k/n;q=p0*(1-t)**2+b*2*t*(1-t)+p1*t*t;out.append((q.x,q.y))
    return out
def lathe(name,prof,m,seg=256,closed=True):
    """prof: (axial mm, radius mm, fillet mm), revolved around X"""
    P=fillet(prof,closed);V=[];F=[];n=len(P)
    for j in range(seg):
        a=2*math.pi*j/seg
        for x,r in P: V.append((x*S,r*S*math.cos(a),r*S*math.sin(a)))
    for j in range(seg):
        k=(j+1)%seg
        for i in range(n if closed else n-1):
            l=(i+1)%n; F.append((j*n+i,j*n+l,k*n+l,k*n+i))
    me=bpy.data.meshes.new(name);me.from_pydata(V,[],F);me.validate();me.update();o=bpy.data.objects.new(name,me);bpy.context.collection.objects.link(o);me.materials.append(m)
    import bmesh;b=bmesh.new();b.from_mesh(me);bmesh.ops.recalc_face_normals(b,faces=b.faces);b.to_mesh(me);b.free()
    me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(35)); return o
def arc_text(txt,x,r,size,center,m,depth=1.4,spread=1.08,flip=False):
    """letters on a face that looks along +X, centred at angle `center` (90 = top)"""
    global FONT
    FONT=bpy.data.fonts.load(os.path.join(os.path.dirname(__file__),'..','plex700.ttf'),check_existing=True)
    W=[]
    for ch in txt:
        c=bpy.data.curves.new('t','FONT');c.font=FONT;c.body=ch;c.size=size*S;c.align_x='CENTER';c.align_y='CENTER';c.extrude=depth*S/2;c.bevel_depth=.35*S;c.bevel_resolution=2
        o=bpy.data.objects.new('t',c);bpy.context.collection.objects.link(o);bpy.context.view_layer.update();W.append((o,max(o.dimensions.x/S,size*.24)))
    gap=size*.09*spread;tot=sum(w for _,w in W)+gap*(len(W)-1);pos=-tot/2
    for o,w in W:
        s=(pos+w/2)/r;pos+=w+gap
        a=math.radians(center)+(s if flip else -s)
        # on +X face seen from +X: image right = +Y, up = +Z
        rad=Vector((0,math.cos(a),math.sin(a)));upv=-rad if flip else rad;rt=upv.cross(Vector((1,0,0)))
        o.matrix_world=Matrix.Translation(Vector((x*S,0,0))+rad*r*S)@Matrix((rt,upv,Vector((1,0,0)))).transposed().to_4x4();o.data.materials.append(m)
def shoot(path,s,d,right,up,w,h,cx=0,cy=0):
    """orthographic; image centre sits at (cx,cy) px from the origin's projection. Saves a trimmed webp-ready png and its anchor"""
    c=bpy.data.cameras.new('c');c.type='ORTHO';o=bpy.data.objects.new('c',c);bpy.context.collection.objects.link(o);s.camera=o
    u=1/(PPMM/S); c.ortho_scale=max(w,h)*u; o.matrix_world=Matrix.Translation(d*60+right*cx*u-up*cy*u)@Matrix((right,up,d)).transposed().to_4x4(); c.clip_end=400
    s.render.resolution_x=w;s.render.resolution_y=h;s.render.filepath=path;bpy.ops.render.render(write_still=True)
    from PIL import Image
    im=Image.open(path);bb=im.getchannel('A').point(lambda v:255 if v>3 else 0).getbbox();im=im.crop(bb);im.save(path)
    a=dict(w=im.width,h=im.height,ax=round(w/2-cx-bb[0],2),ay=round(h/2-cy-bb[1],2));json.dump(a,open(path[:-4]+'.json','w'));return a

def flat_text(txt,x,z,size,m,depth=1.6,y=0,track=0):
    f=bpy.data.fonts.load(os.path.join(os.path.dirname(__file__),'..','plex700.ttf'),check_existing=True)
    c=bpy.data.curves.new('t','FONT');c.font=f;c.body=txt;c.size=size*S;c.align_x='CENTER';c.align_y='CENTER';c.extrude=depth*S/2;c.bevel_depth=.4*S;c.bevel_resolution=2;c.space_character=1+track
    o=bpy.data.objects.new('t',c);bpy.context.collection.objects.link(o);o.matrix_world=Matrix.Translation(Vector((x*S,y*S,z*S)))@Matrix((Vector((0,1,0)),Vector((0,0,1)),Vector((1,0,0)))).transposed().to_4x4();c.materials.append(m);return o
def tube(pts,r,m,res=24):
    c=bpy.data.curves.new('c','CURVE');c.dimensions='3D';c.bevel_depth=r*S;c.bevel_resolution=res;c.use_fill_caps=True;q=c.splines.new('POLY');q.points.add(len(pts)-1)
    for a,b in zip(q.points,pts):a.co=(b[0]*S,b[1]*S,b[2]*S,1)
    q.use_smooth=True;o=bpy.data.objects.new('c',c);bpy.context.collection.objects.link(o);c.materials.append(m);return o
def box(sx,sy,sz,loc,m,bev=3):
    bpy.ops.mesh.primitive_cube_add(size=1,location=[v*S for v in loc]);o=bpy.context.object;o.scale=(sx*S,sy*S,sz*S);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    b=o.modifiers.new('b','BEVEL');b.width=bev*S;b.segments=5;o.data.materials.append(m);o.data.shade_smooth();b.harden_normals=True;return o

def glow(m):
    p=m.node_tree.nodes['Principled BSDF'];p.inputs['Emission Color'].default_value=(1,.9,.78,1);p.inputs['Emission Strength'].default_value=.38;return m
