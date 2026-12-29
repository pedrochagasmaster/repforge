import sys;sys.path.insert(0,'objects')
from lib import *
def go(q):
    start();cr=aco(asp=.16);
    if q=='manga': lathe([(0,0,0),(0,25,0),(400,25,.8),(401,24,.6),(404,24,.6),(405,25,.8),(412,25,2.5),(415,22,1.2),(415,17.5,.8),(412.5,16.8,.8),(412.5,0,0)],cr,closed=False);lathe([(412,0,0),(412,9,0),(414,9,.8),(414,5.2,.5),(411,5,0),(411,0,0)],fosco('#2a2724',.4),closed=False,seg=6);foto('manga',1000,500,300,50);return
    lathe([(-36,0,0),(-36,20,2),(-32,27,2.5),(-14,27,2),(-12,38,3),(0,38,2.5),(0,0,0)],cr,closed=False);kn=recartilha()
    if q=='reta':
        for a,b,m in((-34,-88,cr),(-88,-470,kn),(-470,-474,cr),(-474,-900,kn)): lathe([(b,0,0),(b,14,.3),(a,14,.3),(a,0,0)],m,closed=False,seg=192)
    if q=='w':
        C=-395;h=[(-30,0),(-78,0),(-150,38),(-262,-34),(-338,12),(C,12)];P=fillet([(x,z,34) for x,z in h+[(2*C-x,z) for x,z in h[-2::-1]]],closed=False,n=22)
        k=lambda x:(-250<x<-92) or(-372<x<-280) or(2*C+92<x<2*C+250) or(2*C+280<x<2*C+372);D_=[]
        for a,b in zip(P,P[1:]):
            n=max(1,int(math.dist(a[:2],b[:2])/2));D_+=[(a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n) for i in range(n)]
        run=[D_[0]];g=k(run[0][0]);kw=recartilha(passo=2)
        for p in D_[1:]:
            run.append(p)
            if k(p[0])!=g:tubo([(x,0,z) for x,z in run],14.2 if g else 14,kw if g else cr);run=[p];g=k(p[0])
        tubo([(x,0,z) for x,z in run],14,cr)
    foto(q,1500,700,-620,-60)
if __name__=='__main__':
    for q in sys.argv[1:]:go(q)
