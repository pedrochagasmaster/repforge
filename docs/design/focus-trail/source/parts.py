import sys;sys.path.insert(0,'r3d')
from lib import *
def M(): return dict(aco=mat('aco',lin('#c9c5be'),.24,1),escovado=mat('esc',lin('#a9a59e'),.36,1,0,.05,8),knurl=mat('kn',lin('#8d8982'),.5,1,0,.6,190),preto=mat('pr',lin('#141210'),.5,0,.16,.03,34),borracha=mat('bo',lin('#100f0e'),.62,0,.05,.05,40),laranja=mat('la',lin('#e8430a'),.42,0,.2),tinta=glow(mat('ti',lin('#fff6ea'),.6)))
def sleeve(m,L=415):
    lathe('manga',[(0,0,0),(0,25,0),(L-14,25,.6),(L-13,24,.6),(L-10,24,.6),(L-9,25,.6),(L-3,25,2),(L,22.5,1),(L,17,.8),(L-2.5,16,.8),(L-2.5,0,0)],m['aco'],closed=False)
    for i in range(0): lathe('r',[(L-14-i*9,24.9,0),(L-14-i*9,25.25,.1),(L-17-i*9,25.25,.1),(L-17-i*9,24.9,0)],m['escovado'],seg=128)
def collar(m): lathe('gola',[(-34,0,0),(-34,22,2),(-30,27,2),(-15,27,2),(-13,38,2.5),(0,38,2.5),(0,0,0)],m['aco'],closed=False)
def fil(P,r=34,n=14): return fillet([(x,z,r) for x,z in P],closed=False,n=n)
def go(n):
    v=reset();m=M();w,h,cx,cy=1000,800,0,0
    if n=='manga': sleeve(m);cx=150
    if n=='reta':
        collar(m)
        for a,b,k in((-34,-90,'aco'),(-90,-470,'knurl'),(-470,-474,'aco'),(-474,-900,'knurl')): lathe('e',[(b,0,0),(b,14,.4),(a,14,.4),(a,0,0)],m[k],closed=False,seg=96)
        cx=-300
    if n=='w':
        collar(m);C=-395 # bar centre
        half=[(-30,0),(-78,0),(-150,38),(-262,-34),(-338,12),(C,12)]
        P=fil(half+[(2*C-x,z) for x,z in half[-2::-1]])
        P=[(x,z) for x,z in P if x>-1000]
        seg=[];cur=[P[0]];kn=lambda x:(-250<x<-92) or (-372<x<-280) or (2*C+92<x<2*C+250) or(2*C+280<x<2*C+372)
        # densify, then split where the grip changes
        D=[]
        for a,b in zip(P,P[1:]):
            q=max(1,int(math.dist(a,b)/3));D+=[(a[0]+(b[0]-a[0])*i/q,a[1]+(b[1]-a[1])*i/q) for i in range(q)]
        D.append(P[-1]);k=kn(D[0][0]);run=[D[0]]
        for p in D[1:]:
            run.append(p)
            if kn(p[0])!=k: tube([(x,0,z) for x,z in run],14 if not k else 14.15,m['knurl' if k else 'aco']);run=[p];k=kn(p[0])
        tube([(x,0,z) for x,z in run],14,m['aco']);cx=-300
    if n=='braco':
        lathe('g',[(-30,0,0),(-30,46,2),(-22,50,2),(-3,50,2.5),(0,47,2),(0,0,0)],m['preto'],closed=False)
        pts=fil([(-20,0),(-240,0),(-520,240),(-800,480)],120,24)
        c=tube([(x,0,z) for x,z in pts],1,m['preto']);c.data.bevel_mode='OBJECT'
        s=bpy.data.curves.new('sq','CURVE');s.dimensions='2D';q=s.splines.new('POLY')
        R=fillet([(-38,-38,9),(38,-38,9),(38,38,9),(-38,38,9)],True,5);q.points.add(len(R)-1);q.use_cyclic_u=True
        for a,b in zip(q.points,R):a.co=(b[0]*S,b[1]*S,0,1)
        so=bpy.data.objects.new('sq',s);bpy.context.collection.objects.link(so);c.data.bevel_object=so;c.data.splines[0].use_smooth=False;cx=-300;cy=-100
    if n.startswith('halter'):
        kg=float(n[6:]);D=(kg/2*1000/.0055*8/math.pi)**(1/3);L=D*.52;g=68
        lathe('cabo',[(-g,0,0),(-g,15,0),(-30,16.2,8),(30,16.2,8),(g,15,0),(g,0,0)],m['knurl'],closed=False,seg=128)
        for s_ in(-1,1):
            lathe('anel',[(s_*(g-7),14,.5),(s_*(g-7),24,2),(s_*(g+1),24,2),(s_*(g+1),14,.5)],m['aco'])
            lathe('cab',[(s_*g,0,0),(s_*g,D/2-9,5),(s_*(g+9),D/2,5),(s_*(g+L-9),D/2,5),(s_*(g+L),D/2-9,5),(s_*(g+L),D*.36,2),(s_*(g+L-2.5),D*.35,1),(s_*(g+L-2.5),0,0)],m['borracha'],closed=False)
        lathe('disco',[(g+L-2.6,0,0),(g+L-2.6,D*.335,0),(g+L-1,D*.33,.6),(g+L-1,0,0)],m['escovado'],closed=False)
        t=n[6:].replace('.',',');flat_text(t,g+L-.6,D*.05,D*.36,m['preto'],1);flat_text('KG',g+L-.6,-D*.2,D*.12,m['preto'],1,track=.08);w=h=800
    if n.startswith('kettle'):
        kg=float(n[6:]);R=(kg*1000/.0072*3/4/math.pi)**(1/3)*1.03
        import bmesh
        P=[(R*1.0*math.sin(a),R*math.cos(a)) for a in [math.pi*(i/60) for i in range(61)]]
        b=lathe('corpo',[(-R*.9,0,0),(-R*.9,R*.5,3)]+[(-R*math.cos(math.radians(t)),R*math.sin(math.radians(t)),0) for t in range(34,181,3)],m['preto'],closed=False);b.rotation_euler=(0,-math.pi/2,0)
        H=R*1.02;A=fillet([(-R*.62,R*.62,0),(-R*.86,R*1.42,R*.34),(-R*.55,R*1.86,R*.34),(R*.55,R*1.86,R*.34),(R*.86,R*1.42,R*.34),(R*.62,R*.62,0)],closed=False,n=14)
        ang=math.radians(-90+46+66);h_=tube([(0,x,z) for x,z in A],17.5,m['preto']);h_.rotation_euler=(0,0,ang-math.pi/2+.0)
        a2=math.radians(-90+46+4)
        e=bpy.data.objects.new('e',None);bpy.context.collection.objects.link(e)
        pl=lathe('placa',[(R*.80,0,0),(R*.80,R*.52,0),(R*1.0,R*.50,2),(R*1.0,0,0)],m['laranja'],closed=False);t=[flat_text(n[6:],R*1.0+.4,R*.07,R*.5,m['tinta'],1.4),flat_text('KG',R*1.0+.4,-R*.27,R*.17,m['tinta'],1.4,track=.08)]
        for o in[pl]+t:o.parent=e
        e.rotation_euler=(0,0,a2);h_.rotation_euler=(0,0,a2);w=h=800;cy=-60
    if n=='extra':
        o=box(60,84,15,(0,0,0),m['laranja'],4);o.rotation_euler=(0,0,math.radians(-90+46+22))
    if n in('placa','pino','hastes'):
        W,Dp,Hh=230,92,27;rot=math.radians(-90+46+22)
        e=bpy.data.objects.new('e',None);bpy.context.collection.objects.link(e);K=[]
        if n=='placa':
            K.append(box(Dp,W,Hh-2,(0,0,0),m['preto'],3.5));K.append(lathe('furo',[(Dp/2-1,0,0),(Dp/2-1,6.5,0),(Dp/2+.3,6.5,.2),(Dp/2+.3,9,.4),(Dp/2-1,9,0)],m['aco'],closed=False))
            for y in(-70,70):
                o=lathe('b',[(0,0,0),(0,14,0),(1.2,14,.5),(1.2,0,0)],m['escovado'],closed=False);o.rotation_euler=(0,-math.pi/2,0);o.location=(0,y*S,(Hh/2-1)*S);K.append(o)
        if n=='pino': K+= [lathe('p',[(Dp/2-2,0,0),(Dp/2-2,5,0),(Dp/2+16,5,0),(Dp/2+16,0,0)],m['aco'],closed=False),lathe('c',[(Dp/2+15,0,0),(Dp/2+15,9,3),(Dp/2+26,10,3),(Dp/2+30,19,4),(Dp/2+44,19,4),(Dp/2+46,14,3),(Dp/2+46,0,0)],m['laranja'],closed=False)]
        if n=='hastes':
            for y in(-70,70):K.append(tube([(0,y,-420),(0,y,420)],9,m['aco']))
            K.append(tube([(0,0,-420),(0,0,420)],13,m['escovado']));h=1500
        for o in K:o.parent=e
        e.rotation_euler=(0,0,rot)
    print(n,shoot(f'r3d/{n}.png',*v,w,h,cx,cy),flush=True)
for n in sys.argv[1:]:
    try: go(n)
    except Exception as e:
        import traceback;traceback.print_exc()
