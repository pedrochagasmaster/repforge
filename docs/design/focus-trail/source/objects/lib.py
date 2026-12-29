import bpy,math,sys,json,os
from mathutils import Vector,Matrix
PSI,PITCH=math.radians(46),math.radians(9)   # camera yaw off the bar's end, and pitch
PPMM=2.0; S=.01                              # pixels per mm; 1 unit = 100 mm
D=Vector((math.sin(PSI)*math.cos(PITCH),-math.cos(PSI)*math.cos(PITCH),math.sin(PITCH)))
RIGHT=Vector((math.cos(PSI),math.sin(PSI),0)); UP=D.cross(RIGHT)
OUT='objects/out/'
lin=lambda h:tuple((lambda c:c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4)(int(h[i:i+2],16)/255) for i in(1,3,5))
class N:
    """small helper to write shader graphs"""
    def __init__(s,m): s.t=m.node_tree;s.p=s.t.nodes.get('Principled BSDF')
    def add(s,k,**kw):
        n=s.t.nodes.new('ShaderNode'+k)
        for a,b in kw.items(): setattr(n,a,b)
        return n
    def link(s,a,b): s.t.links.new(a,b)
    def put(s,sock,v):
        if hasattr(v,'is_output'): s.link(v,sock)
        else: sock.default_value=v
    def math(s,op,a,b=0,c=0,clamp=False):
        n=s.add('Math',operation=op,use_clamp=clamp)
        for i,v in enumerate((a,b,c)): s.put(n.inputs[i],v)
        return n.outputs[0]
    def noise(s,vec,scale,detail=3,rough=.5):
        n=s.add('TexNoise');s.link(vec,n.inputs['Vector']);n.inputs['Scale'].default_value=scale;n.inputs['Detail'].default_value=detail;n.inputs['Roughness'].default_value=rough;return n.outputs[0]
    def ramp(s,v,a,b): 
        n=s.add('MapRange',interpolation_type='SMOOTHSTEP');s.link(v,n.inputs[0]);n.inputs[1].default_value=a;n.inputs[2].default_value=b;return n.outputs[0]
    def mix(s,f,a,b):
        n=s.add('Mix',data_type='RGBA');s.put(n.inputs[0],f);s.put(n.inputs[6],(*a,1) if isinstance(a,tuple) else a);s.put(n.inputs[7],(*b,1) if isinstance(b,tuple) else b);return n.outputs[2]
    def fmix(s,f,a,b): return s.math('ADD',s.math('MULTIPLY',f,s.math('SUBTRACT',b,a)),a)
    def coord(s,off=(0,0,0),scl=(1,1,1)):
        c=s.add('TexCoord');m=s.add('Mapping');s.link(c.outputs['Object'],m.inputs[0]);m.inputs['Location'].default_value=off;m.inputs['Scale'].default_value=scl;return m.outputs[0]
    def bump(s,h,dist,strength=1,normal=None):
        b=s.add('Bump');b.inputs['Strength'].default_value=strength;b.inputs['Distance'].default_value=dist*S;s.link(h,b.inputs['Height'])
        if normal is not None: s.link(normal,b.inputs['Normal'])
        return b.outputs[0]
    def set(s,**k):
        M=dict(cor='Base Color',asp='Roughness',met='Metallic',nor='Normal',ani='Anisotropic',spec='Specular IOR Level',coat='Coat Weight',coatr='Coat Roughness',sheen='Sheen Weight')
        for a,v in k.items():
            i=s.p.inputs[M[a]]
            if a=='cor' and isinstance(v,tuple): v=(*v,1)
            s.put(i,v)
def new(name):
    m=bpy.data.materials.new(name);m.use_nodes=True;return m,N(m)
def ferro(cor,semente=0,gasto=1.,brilho=0.):
    """enamel over cast iron: orange-peel skin, dust in the corners, paint worn to metal on the edges"""
    m,n=new('ferro');c=n.coord((semente*3.1,semente*1.7,semente*.9));w=n.add('Attribute',attribute_name='gasto').outputs['Fac']
    pele=n.noise(c,34,2,.55);grao=n.noise(c,95,2,.6);mancha=n.noise(c,1.9,4,.6);falha=n.noise(c,17,5,.68);risco=n.noise(n.coord((semente,2,5),(1,1.6,7)),7,4,.7)
    borda=n.math('ADD',n.math('MULTIPLY',w,.30*gasto),n.math('ADD',n.math('MULTIPLY',falha,.7),n.math('MULTIPLY',mancha,.3))); nua=n.ramp(borda,.79,.87)                        # bare metal
    lasca=n.math('MULTIPLY',n.ramp(falha,.735,.75),n.ramp(mancha,.5,.62)); nua=n.math('MAXIMUM',nua,lasca,clamp=True)
    po=n.math('MULTIPLY',n.ramp(mancha,.40,.72),.09); canto=n.math('MULTIPLY',n.math('MAXIMUM',n.math('MULTIPLY',w,-1),0),.22); po=n.math('ADD',po,canto,clamp=True)
    claro=tuple(min(1,x*.8+y*.2) for x,y in zip(cor,(.46,.40,.33)));tinta=n.mix(po,cor,claro)
    n.set(cor=n.mix(nua,tinta,lin('#8f8a82')),met=nua,asp=n.fmix(nua,n.math('ADD',n.math('ADD',.36-brilho,n.math('MULTIPLY',mancha,.22)),n.math('MULTIPLY',n.ramp(risco,.6,.72),-.07)),.38))
    h=n.math('ADD',n.math('MULTIPLY',pele,1),n.math('MULTIPLY',grao,.35));b=n.bump(h,.55,.75);b=n.bump(n.math('SUBTRACT',1,nua),.25,.8,b);n.set(nor=b);return m
def aco(cor='#cbc6be',asp=.2,torno=1.,riscos=1.):
    """turned steel: rings around X, light scuffs along it"""
    m,n=new('aco');a=n.noise(n.coord((0,0,0),(1,.02,.02)),220,2);l=n.noise(n.coord((3,1,2),(.12,1,1)),26,4,.7);g=n.noise(n.coord((1,4,2)),2.2,4,.6);r=n.ramp(l,.58,.70)
    n.set(cor=n.mix(n.math('MULTIPLY',n.ramp(g,.45,.75),.28),lin(cor),lin('#8b8378')),met=1.,asp=n.math('ADD',n.math('ADD',asp,n.math('MULTIPLY',g,.12)),n.math('MULTIPLY',r,.13*riscos)))
    n.set(nor=n.bump(r,.03,.3*riscos,n.bump(a,.05,.35*torno)));return m
def recartilha(cor='#a8a39a',passo=1.7,raio=14):
    """diamond knurl around X"""
    m,n=new('kn');c=n.add('TexCoord');x=n.add('SeparateXYZ');n.link(c.outputs['Object'],x.inputs[0]);ang=n.math('ARCTAN2',x.outputs[1],x.outputs[2]);N_=round(2*math.pi*raio/passo/1.4);f=2*math.pi/(passo*S)/1.4
    u=n.math('MULTIPLY',ang,N_);v=n.math('MULTIPLY',x.outputs[0],f);h=n.math('MULTIPLY',n.math('ABSOLUTE',n.math('SINE',n.math('MULTIPLY',n.math('ADD',u,v),.5))),n.math('ABSOLUTE',n.math('SINE',n.math('MULTIPLY',n.math('SUBTRACT',u,v),.5))))
    n.set(cor=n.mix(n.ramp(h,.0,.45),lin('#38342f'),lin(cor)),met=1.,asp=.34,nor=n.bump(h,.35,.8));return m
def borracha(cor='#17161a',semente=0):
    """moulded rubber: fine grain, chalk and hand marks"""
    m,n=new('bo');c=n.coord((semente*2.3,1,semente));g=n.noise(c,120,2,.6);p=n.noise(c,30,3,.6);mancha=n.noise(c,1.7,5,.62);w=n.add('Attribute',attribute_name='gasto').outputs['Fac']
    po=n.math('ADD',n.math('MULTIPLY',n.ramp(mancha,.46,.74),.10),n.math('MULTIPLY',n.math('MULTIPLY',n.math('MAXIMUM',w,0),n.ramp(p,.4,.7)),.10),clamp=True)
    n.set(cor=n.mix(po,lin(cor),lin('#8d857b')),asp=n.math('ADD',.54,n.math('MULTIPLY',mancha,.24)),spec=.42,nor=n.bump(n.math('ADD',g,n.math('MULTIPLY',p,.6)),.22,.7));return m
def tinta(cor='#fff4e2',fundo='#1a1816',semente=0):
    """hand-rolled paint on raised letters"""
    m,n=new('ti');c=n.coord((semente,0,3));f=n.noise(c,30,5,.7);g=n.noise(c,90,2);k=n.ramp(f,.66,.73);n.set(cor=n.mix(k,lin(cor),lin(fundo)),asp=.55,nor=n.bump(g,.25,.6));return m
def escovado(cor='#c3beb5'):
    """disc with circular brushing around X"""
    m,n=new('es');c=n.add('TexCoord');x=n.add('SeparateXYZ');n.link(c.outputs['Object'],x.inputs[0]);r=n.math('SQRT',n.math('ADD',n.math('MULTIPLY',x.outputs[1],x.outputs[1]),n.math('MULTIPLY',x.outputs[2],x.outputs[2])))
    q=n.add('TexNoise',noise_dimensions='1D');n.link(r,q.inputs['W']);q.inputs['Scale'].default_value=190;q.inputs['Detail'].default_value=3;g=n.noise(n.coord(),2.6,4)
    n.set(cor=lin(cor),met=1.,asp=n.math('ADD',.30,n.math('MULTIPLY',g,.16)),nor=n.bump(q.outputs[0],.05,.5));return m
def fosco(cor='#1b1917',asp=.5): m,n=new('f');n.set(cor=lin(cor),asp=asp);return m

def start(amostras=96):
    bpy.ops.wm.read_factory_settings(use_empty=True);s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.samples=amostras;s.cycles.use_denoising=True;s.cycles.device='CPU';s.cycles.max_bounces=6;s.cycles.use_adaptive_sampling=True;s.cycles.adaptive_threshold=.025
    try:s.cycles.denoising_prefilter='ACCURATE'
    except Exception:pass
    s.render.film_transparent=True;s.view_settings.view_transform='AgX';s.view_settings.look='AgX - Punchy';s.view_settings.exposure=.05
    s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGBA'
    w=bpy.data.worlds.new('w');s.world=w;w.use_nodes=True;b=w.node_tree.nodes['Background'];b.inputs[0].default_value=(1,.96,.91,1);b.inputs[1].default_value=.22
    def luz(d,a,h,e,cor=(1,1,1),suave=.55):
        """far card whose edge fades out: a gym window or lamp, never a hard rectangle on the metal"""
        v=(RIGHT*d[0]+UP*d[1]+D*d[2]).normalized();bpy.ops.mesh.primitive_plane_add(size=1);o=bpy.context.object;o.scale=(a*100,h*100,1);o.location=v*150;o.rotation_mode='QUATERNION';o.rotation_quaternion=v.to_track_quat('Z','Y');o.visible_camera=False
        m,n=new('luz');n.t.nodes.clear();c=n.add('TexCoord');x=n.add('SeparateXYZ');n.link(c.outputs['UV'],x.inputs[0]);f=1
        for i in(0,1):
            t=n.math('SUBTRACT',.5,n.math('ABSOLUTE',n.math('SUBTRACT',x.outputs[i],.5)));f=n.math('MULTIPLY',f,n.ramp(t,0,.5*suave))
        q=n.add('Emission');q.inputs[0].default_value=(*cor,1);n.put(q.inputs[1],n.math('MULTIPLY',f,e));z=n.add('OutputMaterial');n.link(q.outputs[0],z.inputs[0]);o.data.materials.append(m)
    luz((-.35,1.05,.55),2.3,1.1,11)                  # key, above
    luz((.75,.62,.62),1.1,1.5,8.5,(1,.95,.88))       # rakes the faces from the upper right
    luz((1.15,-.05,.1),.4,2.4,7,(1,.93,.84))         # strip, right edge
    luz((-1.2,.05,-.2),.55,2.4,10,(1,.96,.92))       # rim, behind left
    luz((.1,1,-.7),2.4,.5,8)                         # rim, behind above
    return s
def fillet(P,closed=True,n=7):
    """rounds the corners; third value of each point: 1 on an outer edge, -1 in an inner corner, 0 on the flat"""
    out=[];K=len(P);area=sum(P[i-1][0]*P[i][1]-P[i][0]*P[i-1][1] for i in range(K))
    for i,(x,y,r) in enumerate(P):
        a=Vector(P[i-1][:2]);b=Vector((x,y));c=Vector(P[(i+1)%K][:2])
        if r<=0 or(not closed and i in(0,K-1)): out.append((x,y,0));continue
        u=a-b;v=c-b;z=(b-a).cross(c-b)*area;r=min(r,u.length*.49,v.length*.49);u.normalize();v.normalize();p0=b+u*r;p1=b+v*r;fim=abs(u.dot(v))<.97
        for k in range(n+1):
            t=k/n;q=p0*(1-t)**2+b*2*t*(1-t)+p1*t*t;out.append((q.x,q.y,(1 if z>0 else -1)*math.sin(math.pi*t) if fim else 0))
    return out
def link(o): bpy.context.collection.objects.link(o);return o
def lathe(prof,m,seg=320,closed=True):
    P=fillet(prof,closed);V=[];F=[];W=[];n=len(P)
    for j in range(seg):
        a=2*math.pi*j/seg
        for x,r,w in P: V.append((x*S,r*S*math.cos(a),r*S*math.sin(a)));W.append(w)
    for j in range(seg):
        k=(j+1)%seg
        for i in range(n if closed else n-1):
            l=(i+1)%n;F.append((j*n+i,j*n+l,k*n+l,k*n+i))
    me=bpy.data.meshes.new('l');me.from_pydata(V,[],F);at=me.attributes.new('gasto','FLOAT','POINT');at.data.foreach_set('value',W);o=link(bpy.data.objects.new('l',me));me.materials.append(m)
    import bmesh;b=bmesh.new();b.from_mesh(me);bmesh.ops.remove_doubles(b,verts=b.verts,dist=1e-6);bmesh.ops.recalc_face_normals(b,faces=b.faces);b.to_mesh(me);b.free()
    me.shade_smooth();me.set_sharp_from_angle(angle=math.radians(35));return o
def fonte(): return bpy.data.fonts.load(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','plex700.ttf'),check_existing=True)
def curva(txt,size,m,alto,track=0,chanfro=.4):
    c=bpy.data.curves.new('t','FONT');c.font=fonte();c.body=txt;c.size=size*S;c.align_x='CENTER';c.align_y='CENTER';c.extrude=alto*S/2;c.bevel_depth=chanfro*S;c.bevel_resolution=3;c.space_character=1+track;c.materials.append(m);return link(bpy.data.objects.new('t',c))
def texto(txt,x,y,z,size,m,alto=1.6,track=0,chanfro=.4):
    """on a face that looks along +X"""
    o=curva(txt,size,m,alto,track,chanfro);o.matrix_world=Matrix.Translation(Vector((x,y,z))*S)@Matrix((Vector((0,1,0)),Vector((0,0,1)),Vector((1,0,0)))).transposed().to_4x4();return o
def arco(txt,x,r,size,centro,m,alto=1.4,espaco=2.2):
    W=[]
    for ch in txt:
        o=curva(ch,size,m,alto);bpy.context.view_layer.update();W.append((o,max(o.dimensions.x/S,size*.24)))
    gap=size*.09*espaco;tot=sum(w for _,w in W)+gap*(len(W)-1);pos=-tot/2
    for o,w in W:
        a=math.radians(centro)-(pos+w/2)/r;pos+=w+gap;up=Vector((0,math.cos(a),math.sin(a)));rt=up.cross(Vector((1,0,0)));o.matrix_world=Matrix.Translation(Vector((x*S,0,0))+up*r*S)@Matrix((rt,up,Vector((1,0,0)))).transposed().to_4x4()
def tubo(pts,r,m,res=24):
    c=bpy.data.curves.new('c','CURVE');c.dimensions='3D';c.bevel_depth=r*S;c.bevel_resolution=res;c.use_fill_caps=True;q=c.splines.new('POLY');q.points.add(len(pts)-1)
    for a,b in zip(q.points,pts):a.co=(b[0]*S,b[1]*S,b[2]*S,1)
    q.use_smooth=True;o=link(bpy.data.objects.new('c',c));c.materials.append(m);return o
def caixa(sx,sy,sz,loc,m,chanfro=3):
    bpy.ops.mesh.primitive_cube_add(size=1,location=[v*S for v in loc]);o=bpy.context.object;o.scale=(sx*S,sy*S,sz*S);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    b=o.modifiers.new('b','BEVEL');b.width=chanfro*S;b.segments=5;b.harden_normals=True;o.data.materials.append(m);o.data.shade_smooth();return o
def proj(p): v=Vector(p);return v.dot(RIGHT)*PPMM,-v.dot(UP)*PPMM   # mm -> px from the origin
def foto(nome,w,h,cx=0,cy=0,corta=True):
    """orthographic; image centre at (cx,cy) px from the origin's projection. Saves a trimmed picture and where the origin falls in it"""
    s=bpy.context.scene;c=bpy.data.cameras.new('c');c.type='ORTHO';o=link(bpy.data.objects.new('c',c));s.camera=o;u=S/PPMM;c.ortho_scale=max(w,h)*u;c.clip_end=600
    o.matrix_world=Matrix.Translation(D*80+RIGHT*cx*u-UP*cy*u)@Matrix((RIGHT,UP,D)).transposed().to_4x4()
    p=OUT+nome+'.png';s.render.resolution_x=w;s.render.resolution_y=h;s.render.filepath=os.path.abspath(p);bpy.ops.render.render(write_still=True)
    from PIL import Image
    im=Image.open(p);bb=im.getchannel('A').point(lambda v:255 if v>3 else 0).getbbox() if corta else (0,0,w,h);im=im.crop(bb);im.save(p);a=dict(w=im.width,h=im.height,ax=round(w/2-cx-bb[0],2),ay=round(h/2-cy-bb[1],2),r=PPMM);json.dump(a,open(OUT+nome+'.json','w'));print(nome,a,flush=True)
