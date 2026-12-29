"""A posed athlete, from the CC0 MakeHuman base mesh. Pose, muscles and light are all worked out here."""
import numpy as np,json,gzip,os
B=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','hum/a/anny/data/mpfb2/')
norm=lambda v:v/np.linalg.norm(v)
def rot(eixo,g):
    a=np.radians(g);x,y,z=norm(np.array(eixo,float));K=np.array([[0,-z,y],[z,0,-x],[-y,x,0]]);return np.eye(3)+np.sin(a)*K+(1-np.cos(a))*K@K
def quadro(d,n):
    d=norm(d);n=norm(n-d*np.dot(n,d));return np.stack([d,n,np.cross(d,n)],1)
class Corpo:
    def __init__(s,sexo='male',forca=1.):
        V=[];F=[];g='';G={}
        for l in open(B+'3dobjs/base.obj'):
            if l[0]=='v' and l[1]==' ':V.append([float(x) for x in l.split()[1:4]])
            elif l[0]=='g':g=l.split()[1]
            elif l[0]=='f':
                f=[int(x.split('/')[0])-1 for x in l.split()[1:]];G.setdefault(g,set()).update(f)
                if g=='body':F.append(f)
        V=np.array(V)
        def t(p,k):
            for l in gzip.open(B+'targets/'+p+'.target.gz','rt'):
                q=l.split()
                if len(q)==4 and q[0][0]!='#':V[int(q[0])]+=k*np.array([float(x) for x in q[1:]])
        for r in('caucasian','asian','african'):t(f'macrodetails/{r}-{sexo}-young',1/3)
        t(f'macrodetails/universal-{sexo}-young-maxmuscle-averageweight',forca);t(f'macrodetails/universal-{sexo}-young-averagemuscle-averageweight',1-forca)
        p=f'macrodetails/proportions/{sexo}-young-maxmuscle-averageweight-idealproportions'
        if os.path.exists(B+'targets/'+p+'.target.gz'):t(p,.8)
        s.V=np.stack([V[:,0],-V[:,2],V[:,1]],1);s.F=F;s.n=max(max(f) for f in F)+1     # front looks along -Y, units of 100 mm
        R=json.load(open(B+'rigs/standard/rig.default.json'));R=R.get('bones',R);W=json.load(open(B+'rigs/standard/weights.default.json'))['weights']
        J=lambda e:s.V[sorted(G[e['cube_name']])].mean(0) if e.get('cube_name') in G else (s.V[e['vertex_index']] if 'vertex_index' in e else np.array(e['default_position'])*10)
        s.h={b:J(R[b]['head']) for b in R};s.t={b:J(R[b]['tail']) for b in R};s.pai={b:R[b]['parent'] for b in R};s.W={}
        for b,l in W.items():
            for i,w in l:
                if i<s.n:s.W.setdefault(b,[]).append((i,w))
        chao=s.V[:s.n,2].min();s.V[:,2]-=chao
        for d in(s.h,s.t):
            for b in d:d[b]=d[b]-[0,0,chao]
        s.ord=[];r=[b for b in R if not R[b]['parent']]
        while r:b=r.pop(0);s.ord.append(b);r+=[c for c in R if R[c]['parent']==b]
        s.R={b:np.eye(3) for b in R};s.fix={}
    def peso(s,*nomes):
        w=np.zeros(s.n)
        for b,l in s.W.items():
            if any(b.startswith(n) for n in nomes):
                for i,x in l:w[i]+=x
        return np.clip(w,0,1)
    # pose: global rotation per bone; children keep their rest offset, turned by the parent
    def gira(s,b,R,filhos=True):
        for c in ([x for x in s.ord if s.desce(x,b)] if filhos else [b]):s.R[c]=R@s.R[c]
    def desce(s,x,b):
        while x:
            if x==b:return True
            x=s.pai[x]
        return False
    def fk(s):
        s.p={}
        for b in s.ord:
            a=s.pai[b]
            if b in s.fix:e,M=s.fix[b];s.p[b]=s.p[e]+M@(s.h[b]-s.h[e]);continue    # forearm twist turns around the elbow-wrist line
            s.p[b]=s.p[a]+s.R[a]@(s.h[b]-s.h[a]) if a else s.h[b]+s.raiz
        return s.p
    def ponta(s,b):return s.p[b]+s.R[b]@(s.t[b]-s.h[b])
    def membro(s,sup,inf,fim,alvo,polo):
        """two-bone reach: puts the joint `fim` at `alvo`, bending toward `polo`"""
        s.fk();a=s.p[sup[0]];l1=np.linalg.norm(s.h[inf[0]]-s.h[sup[0]]);l2=np.linalg.norm(s.h[fim]-s.h[inf[0]]);d=np.array(alvo,float)-a;L=np.linalg.norm(d);falta=L-(l1+l2)*.997
        if falta>0:print('   alcance falta',sup[0],round(falta*100),'mm')
        L=min(L,(l1+l2)*.997);d=norm(d);x=(l1*l1-l2*l2+L*L)/(2*L);h=np.sqrt(max(0,l1*l1-x*x));p=np.array(polo,float);p=norm(p-d*np.dot(p,d));cot=a+d*x+p*h;fi=a+d*L
        r1,r2=s.h[inf[0]]-s.h[sup[0]],s.h[fim]-s.h[inf[0]];n0=np.cross(r1,r2);n1=np.cross(cot-a,fi-cot)
        A=quadro(cot-a,n1)@quadro(r1,n0).T;C=quadro(fi-cot,n1)@quadro(r2,n0).T
        for b in sup:s.R[b]=A
        for b in inf:s.R[b]=C
        return cot
    def malha(s):
        s.fk();V=np.zeros((s.n,3));T=np.zeros(s.n)
        for b,l in s.W.items():
            i=np.array([q[0] for q in l]);w=np.array([q[1] for q in l]);V[i]+=w[:,None]*((s.V[i]-s.h[b])@s.R[b].T+s.p[b]);T[i]+=w
        return V/np.maximum(T,1e-6)[:,None]
    def normais(s,V):
        N=np.zeros_like(V)
        for f in s.F:
            n=np.cross(V[f[2]]-V[f[0]],V[f[-1]]-V[f[1]])
            N[f]+=n
        return N/np.maximum(np.linalg.norm(N,axis=1),1e-9)[:,None]
    def mao(s,l,barra,palma,abre=0):
        """hand closed on a bar: `barra` runs along the knuckles, the palm looks along `palma`"""
        L=l;w='wrist.'+L;pol=s.h['finger2-1.'+L]-s.h['finger5-1.'+L];ded=s.h['finger3-1.'+L]-s.h[w];n=np.cross(ded,pol)*(1 if L=='L' else -1)
        n=-n if n@np.array([0,0,1])>0 else n                                 # rest palm looks down
        R=quadro(np.array(barra,float),np.array(palma,float))@quadro(pol,n).T
        for b in s.ord:
            if s.desce(b,w):s.R[b]=R@np.eye(3)
        eixo=np.array(barra,float);s.dobra(L,eixo,abre)
    def dobra(s,L,eixo,abre=0):
        for d in(2,3,4,5):
            ac=0
            for k,g in((1,62-abre),(2,82-abre),(3,48-abre)):
                ac+=g
                b=f'finger{d}-{k}.{L}';s.R[b]=rot(eixo,ac*s.sinal[L])@s.R['wrist.'+L]
        for k,g in((1,18),(2,34),(3,40)):
            b=f'finger1-{k}.{L}';s.R[b]=rot(eixo,-g*s.sinal[L]*.8)@s.R['wrist.'+L]
    sinal={'L':1,'R':1};raiz=np.zeros(3)
def bacia(s,ponto,R):
    """pelvis: hip centre at `ponto`, whole trunk turned by R"""
    for b in s.ord:s.R[b]=R@np.eye(3)
    s.raiz=np.zeros(3);s.fk();c=(s.p['upperleg01.L']+s.p['upperleg01.R'])/2;s.raiz=np.array(ponto,float)-c;s.fk()
def coluna(s,g):
    """bends the spine by g degrees over its joints (positive: forward)"""
    for b in('spine04','spine03','spine02','spine01'):s.gira(b,rot((1,0,0),g/4))
def cabeca(s,g):
    for b in('neck01','neck02','neck03','head'):s.gira(b,rot((1,0,0),g/4))
def perna(s,l,tornozelo,abre,polo,flex=0):
    k=1 if l=='L' else -1;s.membro(['upperleg01.'+l,'upperleg02.'+l],['lowerleg01.'+l,'lowerleg02.'+l],'foot.'+l,tornozelo,polo)
    R=rot((0,0,1),k*abre)@rot((1,0,0),flex)
    for b in s.ord:
        if s.desce(b,'foot.'+l):s.R[b]=R
def segura(s,l,ponto,barra,palma,polo,raio=.14,fundo=.30,ao=.86):
    """closes the hand around a bar that passes through `ponto`"""
    k=1 if l=='L' else -1;w='wrist.'+l;pol=s.h['finger2-1.'+l]-s.h['finger5-1.'+l];ded=norm(s.h['finger3-1.'+l]-s.h[w]);n=np.cross(ded,pol)*k;n=n if n[2]<0 else -n
    Q=quadro(pol,n);R=quadro(np.array(barra,float),np.array(palma,float))@Q.T;d=R@ded;p=norm(np.array(palma,float))
    s.membro(['upperarm01.'+l,'upperarm02.'+l],['lowerarm01.'+l,'lowerarm02.'+l],w,np.array(ponto,float)-d*ao-p*fundo,polo)
    for b in s.ord:
        if s.desce(b,w):s.R[b]=R
    antebraco=s.R['lowerarm02.'+l].copy();s.fix.pop('lowerarm02.'+l,None);s.fix.pop(w,None)
    # share the twist of the hand with the forearm, as the radius does
    a=norm(antebraco@(s.h[w]-s.h['lowerarm01.'+l]));v=antebraco@Q[:,0];h=R@Q[:,0];v=v-a*(v@a);h=h-a*(h@a);g=np.degrees(np.arctan2(np.cross(v,h)@a,v@h))
    s.R['lowerarm02.'+l]=rot(a,g*.6)@antebraco;s.R['lowerarm01.'+l]=rot(a,g*.2)@s.R['lowerarm01.'+l];s.fix['lowerarm02.'+l]=('lowerarm01.'+l,rot(a,g*.6)@antebraco);s.fix[w]=('lowerarm01.'+l,antebraco)
    e=np.cross(d,p)                                                         # fingers roll from the hand's line toward the palm
    # each finger closes until it touches the bar, joint by joint: never through it, never short of it
    bx=norm(np.array(barra,float));B0=np.array(ponto,float)
    def dist(a,b_):
        m=1e9
        for t in np.linspace(.45,1,7):q=a+(b_-a)*t-B0;m=min(m,np.linalg.norm(q-bx*(q@bx)))
        return m
    for f in(2,3,4,5):
        ac=0;fino=.085
        for i in(1,2,3):
            b=f'finger{f}-{i}.{l}';lim={1:95,2:112,3:80}[i];g=-8;antes=9
            while g<lim:
                s.R[b]=rot(e,ac+g+3)@R;s.fk()
                a0=s.p[b];a1=s.ponta(b)
                q=dist(a0,a1)
                if q<raio+fino and q<antes-1e-4:break
                antes=q
                g+=3
            ac+=g;s.R[b]=rot(e,ac)@R
            for q in range(i+1,4):s.R[f'finger{f}-{q}.{l}']=rot(e,ac)@R
    s.polegar(l,bx,p,d);s.fk();q=s.p[w]+d*ao+p*fundo-B0;pele_=[round((dist(s.p[f'finger{f}-{i}.{l}'],s.ponta(f'finger{f}-{i}.{l}'))-raio-.085)*100) for f in(2,3,4,5) for i in(1,2,3)];print('   mao',l,'erro da pegada',round(np.linalg.norm(q)*100,1),'mm; folga das falanges (mm)',pele_)
Corpo.bacia=bacia
def polegar(s,l,b,p,d):
    """the thumb goes round the other way and lies along the index finger"""
    for i,v in((1,b*.42+d*.10+p*.80),(2,b*.10+d*.62+p*.62),(3,b*-.12+d*.95-p*.18)):
        n=f'finger1-{i}.{l}';a=norm(s.R['wrist.'+l]@(s.t[n]-s.h[n]));v=norm(v);c=np.cross(a,v);s.R[n]=rot(c,np.degrees(np.arctan2(np.linalg.norm(c),a@v)))@s.R['wrist.'+l]
def cabeca_lisa(s,k=1.):
    """a sculpted head: the skull's own outline, without a face"""
    from itertools import product
    w=s.peso('head','jaw','special','oculi','orbicularis','oris','risorius','temporalis','levator','eye','tongue');V=s.V[:s.n];i=np.where(w>.02)[0];c=np.array([0,V[i][w[i]>.9][:,1].mean()-.0,16.25]);q=V-c;R=np.linalg.norm(q,axis=1);u=q/R[:,None]
    N=s.normais(V);base=lambda u:np.stack([u[:,0]**a*u[:,1]**b_*u[:,2]**c_ for a,b_,c_ in product(range(0,7,2),range(7),range(7)) if a+b_+c_<=5],1);fora=[j for j in i if N[j]@u[j]>.45 and abs(u[j][0])<.86]
    A=base(u[fora]);co=np.linalg.lstsq(np.vstack([A,np.eye(A.shape[1])*.6]),np.concatenate([R[fora],np.zeros(A.shape[1])]),rcond=None)[0];alvo=c+u*(base(u)@co)[:,None]
    m=liso(w,.35,.95)*liso(V[:,2],15.15,15.55)*k;V[:]=V+(alvo-V)*m[:,None]
Corpo.polegar=polegar;Corpo.cabeca_lisa=cabeca_lisa;Corpo.coluna=coluna;Corpo.cabeca=cabeca;Corpo.perna=perna;Corpo.segura=segura
liso=lambda v,a,b:(lambda t:t*t*(3-2*t))(np.clip((v-a)/(b-a),0,1))
def musculos(s,quais):
    """soft masks on the rest shape: which bone moves the skin, which way it faces, how far along the limb"""
    N=s.normais(s.V[:s.n]);V=s.V[:s.n];z=V[:,2];x=np.abs(V[:,0]);y=V[:,1];M=np.zeros(s.n)
    def ao(b,c):a=s.h[b];d=s.h[c]-a;return ((V*[1,1,1]-a*[1,1,1])@d)/(d@d)
    lado=lambda b,c:np.where(V[:,0]>0,ao(b+'.L',c+'.L'),ao(b+'.R',c+'.R'))
    for q in quais:
        if q=='quadriceps':t=lado('upperleg01','lowerleg01');m=s.peso('upperleg')*liso(-N[:,1],-.35,.25)*liso(t,.16,.30)*(1-liso(t,.90,1.0))
        if q=='gluteo':m=liso(N[:,1],.05,.5)*liso(z,8.0,8.6)*(1-liso(z,10.0,10.6))*np.clip(s.peso('upperleg','pelvis','root','spine05'),0,1)
        if q=='posterior':t=lado('upperleg01','lowerleg01');m=s.peso('upperleg')*liso(N[:,1],-.05,.4)*liso(t,.30,.42)*(1-liso(t,.92,1.0))
        if q=='biceps':t=lado('upperarm01','lowerarm01');m=s.peso('upperarm')*liso(-N[:,1]+.25*N[:,2],.0,.5)*liso(t,.36,.5)*(1-liso(t,.93,1.02))
        if q=='triceps':t=lado('upperarm01','lowerarm01');m=s.peso('upperarm')*liso(N[:,1],-.1,.35)*liso(t,.3,.45)*(1-liso(t,.9,1.))
        if q=='deltoide':t=lado('upperarm01','lowerarm01');m=np.clip(s.peso('upperarm','shoulder01'),0,1)*(1-liso(t,.38,.50))*liso(x,1.55,1.9)*liso(N[:,2]+.9*np.abs(N[:,0]),-1.2,-.95)*liso(z,12.4,12.9)
        M=np.maximum(M,m)
    # smooth over the surface so the edge reads as a muscle, not as a cut
    viz=[set() for _ in range(s.n)]
    for f in s.F:
        for a,b in zip(f,f[1:]+f[:1]):viz[a].add(b);viz[b].add(a)
    viz=[list(v) or [i] for i,v in enumerate(viz)]
    for _ in range(3):M=.5*M+.5*np.array([M[v].mean() for v in viz])
    s.viz=viz;return M
Corpo.musculos=musculos
