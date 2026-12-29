import sys;sys.path.insert(0,'r3d')
from lib import *
P={'25':(450,46),'20':(450,38),'15':(400,34),'10':(335,29),'5':(240,23),'2.5':(190,18),'1.25':(158,14)}
def plate(k,col):
    D,T=P[k];R=D/2;lip=max(9,R*.085);rec=T*.2;hub=min(52,R*.42);big=D>300
    iron=mat('iron',lin('#141210') if col=='preta' else lin('#e8430a'),.5 if col=='preta' else .46,0,.16,.03,34); paint=glow(mat('tinta',lin('#fff6ea'),.6)); steel=mat('aco',lin('#b9b4ac'),.28,1)
    if big: prof=[(0,26,1),(0,R-3,3),(T,R,0)]
    prof=[(0,25.8,.6),(0,R,4),(T,R,4),(T,R-lip,2.5),(T-rec,R-lip-rec*.9,3),(T-rec,hub+rec*.9,3),(T+1.5,hub,2.5),(T+1.5,25.8,1.2)]
    lathe('p',prof,iron)
    lathe('bucha',[(1,25.2,.3),(1,29,.3),(T+2.2,29,.8),(T+2.2,25.2,.8)],steel)
    f=T-rec+.6; mid=(R-lip+hub)/2; band=(R-lip-hub-2*rec)
    n=k.replace('.',',')
    if big:
        lathe('friso',[(T-rec-.5,R*.80,0),(T-rec+1.6,R*.80,.6),(T-rec+1.6,R*.80+2.4,.6),(T-rec-.5,R*.80+2.4,0)],iron)
        q=(hub+R*.80)/2+2; flat_text(n,f,q,band*.74,paint); flat_text('KG',f,-q,band*.44,paint,track=.06)
        arc_text('TAURIFER',f,q,band*.17,180,paint,spread=2.2); arc_text('TAURIFER',f,q,band*.17,0,paint,spread=2.2)
    else: flat_text(n,f,mid,band*(.82 if len(n)<4 else .7),paint); flat_text('KG',f,-mid,band*.52,paint,track=.06)
if __name__=='__main__':
    for a in sys.argv[1:]:
        k,col=a.split(':');v=reset();plate(k,col);print(a,shoot(f'r3d/p{k}-{col}.png',*v,820,820))
