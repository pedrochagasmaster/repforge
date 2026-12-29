import sys;sys.path[:0]=['figures','objects']
from corpo import *
import lib
from lib import *
from anilhas import anilha,P as PLA
import bpy
def pele():
    m,n=new('pele');c=n.coord();M=n.ramp(n.add('Attribute',attribute_name='musc').outputs['Fac'],.18,.62);g=n.noise(c,14,4,.6);f=n.noise(c,90,2)
    n.set(cor=n.mix(M,lin('#1a1715'),lin('#d8420f')),asp=n.math('ADD',.36,n.math('MULTIPLY',g,.16)),spec=.5,nor=n.bump(f,.12,.35));return m
def objeto(s,mus,nome='corpo'):
    M=s.musculos(mus);s.cabeca_lisa();V=s.malha()
    N=s.normais(V);t=np.where(s.V[:s.n,0]>0,((s.V[:s.n]-s.h['upperleg01.L'])@(s.h['lowerleg01.L']-s.h['upperleg01.L']))/np.sum((s.h['lowerleg01.L']-s.h['upperleg01.L'])**2),((s.V[:s.n]-s.h['upperleg01.R'])@(s.h['lowerleg01.R']-s.h['upperleg01.R']))/np.sum((s.h['lowerleg01.R']-s.h['upperleg01.R'])**2))
    z=s.V[:s.n,2];br=s.peso('upperarm','lowerarm','wrist','finger','metacarpal','shoulder')
    dentro=(z<10.35)&(t<.47)&(br<.2)&(z>5.5)
    def faz(V,F,m,at=None,nome='c',esp=0):
        me=bpy.data.meshes.new(nome);me.from_pydata([tuple(v) for v in V],[],F)
        if at is not None:me.attributes.new('musc','FLOAT','POINT').data.foreach_set('value',list(at))
        o=link(bpy.data.objects.new(nome,me));me.materials.append(m);me.shade_smooth()
        if esp:q=o.modifiers.new('e','SOLIDIFY');q.thickness=esp;q.offset=1
        q=o.modifiers.new('s','SUBSURF');q.levels=q.render_levels=2;return o
    faz(V,s.F,pele(),M,nome)
    Fs=[f for f in s.F if all(dentro[i] for i in f)];U=sorted({i for f in Fs for i in f});ix={i:k for k,i in enumerate(U)}
    m,n=new('pano');c=n.coord();g=n.noise(c,150,2);M_=n.ramp(n.add('Attribute',attribute_name='musc').outputs['Fac'],.18,.62);n.set(cor=n.mix(M_,lin('#0b0a0a'),lin('#a8300a')),asp=.85,sheen=.25,nor=n.bump(g,.2,.6));Q=V.copy()
    for _ in range(2):Q=np.where(dentro[:,None],np.array([Q[v].mean(0) for v in s.viz]),Q)
    Q=Q+N*np.maximum(.05,.09-np.sum((Q-V)*N,1))[:,None]
    faz(Q[U],[[ix[i] for i in f] for f in Fs],m,M[U],'short',.05)
def barra(centro,placas,w=False,eixo=0):
    """the same bar as on the Focus stage, both sides"""
    antes=set(bpy.data.objects);cr=aco(asp=.16);kn=recartilha();M=655 if not w else 395
    lathe([(0,0,0),(0,25,0),(412,25,2.5),(415,22,1.2),(415,0,0)],cr,closed=False);lathe([(-36,0,0),(-36,20,2),(-32,27,2.5),(-14,27,2),(-12,38,3),(0,38,2.5),(0,0,0)],cr,closed=False)
    d=0
    for k,c in placas:
        a=set(bpy.data.objects);anilha(k,c,False)
        for o in set(bpy.data.objects)-a:o.matrix_world=Matrix.Translation(Vector((d*S,0,0)))@o.matrix_world
        d+=PLA[k][1]
    novos=[o for o in bpy.data.objects if o not in antes];e=link(bpy.data.objects.new('L',None));bpy.context.view_layer.update()
    for o in novos:o.parent=e
    e2=link(bpy.data.objects.new('R',None))
    for o in novos:q=link(o.copy());q.parent=e2;q.matrix_local=o.matrix_local
    raiz_=link(bpy.data.objects.new('B',None));e.location.x=M*S;e2.location.x=-M*S;e2.rotation_euler.z=math.pi;e.parent=e2.parent=raiz_
    if w:
        C=-395;h=[(-30,0),(-78,0),(-150,38),(-262,-34),(-338,12),(C,12)];P=fillet([(x+395,z,34) for x,z in h+[(2*C-x,z) for x,z in h[-2::-1]]],closed=False,n=16);t=tubo([(x,0,z) for x,z,_ in P],14,cr)
    else:t=lathe([(-625,0,0),(-625,14,0),(625,14,0),(625,0,0)],kn,closed=False,seg=96)
    t.parent=raiz_;raiz_.location=Vector(centro);raiz_.rotation_euler.x=eixo;return raiz_
def flexora():
    s=Corpo();s.bacia((0,1.6,6.2),rot((1,0,0),-22));s.coluna(6);s.cabeca(18);J=6.35;KY=-2.55
    for l,k in(('L',1),('R',-1)):
        s.perna(l,(k*1.15,-3.9,2.55),8,(k*.1,-1,.6),18)
    s.fk();joelho=(s.p['lowerleg01.L']+s.p['lowerleg01.R'])/2;torn=(s.p['foot.L']+s.p['foot.R'])/2
    for l,k in(('L',1),('R',-1)):s.segura(l,(k*2.75,-.35,6.75),(0,-1,0),(-k,0,-.15),(k*.7,1,-.3),raio=.15)
    objeto(s,['posterior']);es=borracha('#141212',9);fe=ferro(lin('#131110'),71,.5);cr=aco(asp=.14)
    def cx(a,b,c,loc,m,rx=0,ch=16):o=caixa(a,b,c,(0,0,0),m,ch);o.location=Vector(loc);o.rotation_euler.x=math.radians(rx);return o
    def rolo(p,r,L,m):o=lathe([(-L/2,0,0),(-L/2,r,14),(L/2,r,14),(L/2,0,0)],m,closed=False);o.location=Vector(p);return o
    cx(440,400,90,(0,.45,4.72),es,4,26);cx(420,100,760,(0,3.05,8.55),es,-20,30)                       # seat and back
    q=joelho+np.array([0,1.05,1.30]);rolo(q,62,430,es);v=norm(torn-joelho);z=torn+np.cross((1,0,0),v)*.98-v*.42;rolo(z,58,400,es)   # thigh pad, ankle pad behind the heel
    P=joelho+np.array([0,0,-.1])
    for x in(2.55,):
        tubo([(x*100,P[1]*100,P[2]*100),(x*100,z[1]*100,z[2]*100)],20,fe);tubo([(x*100,z[1]*100,z[2]*100),(0,z[1]*100,z[2]*100)],14,cr);o=lathe([(-30,0,0),(-30,62,4),(24,62,6),(24,0,0)],fe,closed=False);o.location=Vector((x+.35,P[1],P[2]))
        tubo([(x*100+30,P[1]*100,P[2]*100),(x*100+30,60,440),(x*100+30,250,400)],24,fe);tubo([(x*100+20,q[1]*100,q[2]*100),(0,q[1]*100,q[2]*100)],12,cr);tubo([(x*100+20,q[1]*100,q[2]*100),(x*100+30,30,470)],16,fe)
    for k in(1,-1):tubo([(k*275,-95,675),(k*275,35,675)],15,es);tubo([(k*275,30,675),(k*275,60,650),(k*275,70,430)],13,cr)
    cx(520,90,60,(0,.6,4.05),fe,0,8);cx(70,90,400,(0,.6,2.1),fe,0,8);cx(80,560,60,(0,1.2,.3),fe,0,10);cx(620,80,60,(0,-1.2,.3),fe,0,10);cx(760,80,60,(0,3.9,.3),fe,0,10);cx(70,70,560,(0,3.6,3.1),fe,-6,8)
    chao();return (0,.35,5.9),13.4,58
def camera(nome,alvo,alto,yaw,pitch,w,h,amostras):
    s=bpy.context.scene;a,p=math.radians(yaw),math.radians(pitch);d=Vector((math.sin(a)*math.cos(p),-math.cos(a)*math.cos(p),math.sin(p)));r=Vector((math.cos(a),math.sin(a),0));u=d.cross(r)
    c=bpy.data.cameras.new('c');o=link(bpy.data.objects.new('c',c));c.lens=85;c.clip_end=900;c.sensor_fit='VERTICAL';c.sensor_height=24;dist=alto*85/24;o.matrix_world=Matrix.Translation(Vector(alvo)+d*dist)@Matrix((r,u,d)).transposed().to_4x4();s.camera=o
    s.render.resolution_x=w;s.render.resolution_y=h;s.cycles.samples=amostras;s.render.filepath=os.path.abspath(f'figures/{nome}.png');bpy.ops.render.render(write_still=True)
def chao():
    bpy.ops.mesh.primitive_plane_add(size=400);o=bpy.context.object;o.is_shadow_catcher=True
def luzes():
    """a harder key and less fill than the objects get, so the muscles read"""
    s=bpy.context.scene;s.world.node_tree.nodes['Background'].inputs[1].default_value=.10
def agacha():
    s=Corpo();s.bacia((0,2.15,4.75),rot((1,0,0),39));s.coluna(-4);s.cabeca(-30)
    for l,k in(('L',1),('R',-1)):s.perna(l,(k*2.0,.35,.74),16,(k*.42,-1,.1))
    s.fk();b=(s.p['spine01']+s.R['spine01']@(s.t['spine01']-s.h['spine01']));T=s.R['spine01'];b=b+T@np.array([0,.95,-.15]);b[0]=0;print('barra',b.round(2))
    for l,k in(('L',1),('R',-1)):s.segura(l,(k*3.7,b[1],b[2]),(-k,0,0),(0,-.75,.65),(k*.35,.75,-1))
    objeto(s,['quadriceps','gluteo']);barra(b,[('20','preta'),('10','preta')]);chao();return (0,0,5.6),13.2,32
def rosca():
    s=Corpo();s.bacia((0,.1,9.3),rot((1,0,0),-2));s.cabeca(4)
    for l,k in(('L',1),('R',-1)):s.perna(l,(k*1.35,.1,.74),12,(k*.15,-1,0))
    b=np.array([0,-3.35,11.75])
    for l,k in(('L',1),('R',-1)):s.segura(l,(k*1.89,b[1],b[2]+.02),(k,0,.64),np.cross((1,0,k*.64),(0,1,-.3)),(k*.12,.5,-1))
    objeto(s,['biceps']);barra(b-[0,0,.0],[('10','preta'),('2.5','preta')],True);chao();return (0,-.6,9.2),19.5,34
def desenv():
    s=Corpo();s.bacia((0,.1,9.3),rot((1,0,0),-3));s.cabeca(2)
    for l,k in(('L',1),('R',-1)):s.perna(l,(k*1.5,.1,.74),12,(k*.15,-1,0))
    import rack
    for l,k in(('L',1),('R',-1)):
        p=np.array([k*3.75,-.45,16.4]);s.segura(l,p,(-k,0,0),(0,-1,.12),(k*1,-.2,-.6),raio=.162);a=set(bpy.data.objects);rack.haltere(22,0,0,None,1);e=[o for o in set(bpy.data.objects)-a if o.type=='EMPTY'][0];e.location=Vector(p);e.rotation_euler=(0,0,0)
    objeto(s,['deltoide']);chao();return (0,0,9.6),21.5,34
if __name__=='__main__':
    n=sys.argv[1];q=len(sys.argv)>2 and sys.argv[2]=='final';start();luzes();a,h,y=globals()[n]()
    if len(sys.argv)>2 and not q:
        z=[float(v) for v in sys.argv[2].split(',')];camera(n+'-z',z[:3],z[3],z[4] if len(z)>4 else y,7,640,640,24);sys.exit()
    import silhueta as _s;(a,h,y)=_s.QUADRO[n] if q else (a,h,y);camera(n if q else n+'-t',a,h,y,7,*((900,900,120) if q else (560,560,24)));print('feito',n)
