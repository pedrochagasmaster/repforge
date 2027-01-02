import sys;sys.path.insert(0,'objects')
from lib import *
P={'25':(450,46),'20':(450,38),'15':(400,34),'10':(335,29),'5':(240,23),'2.5':(190,18),'1.25':(158,14),
   '45lb':(450,40),'35lb':(375,36),'25lb':(300,31),'10lb':(228,25),'5lb':(190,19),'2.5lb':(160,15)}  # diameter, thickness: the exact distance between two seated plates
def anilha(k,cor,manga=True):
    lb=k.endswith('lb');UN='LB' if lb else 'KG';DI,T=P[k];R=DI/2;lip=max(9,R*.085);rec=T*.22;hub=min(52,R*.42);big=DI>=300;i=list(P).index(k);f0=T-.3
    ferr=ferro(lin('#131110') if cor=='preta' else lin('#e2430c'),i+1,1. if cor=='preta' else .85,0 if cor=='preta' else .05);ti=tinta(fundo='#24201d' if cor=='preta' else '#8c2c0a',semente=i);st=aco(asp=.24)
    lathe([(0,26.4,1),(0,hub,2),(1.6,hub+3,2),(1.6,R-lip-2,3),(0,R-lip,2),(0,R,4),(f0,R,4.5),(f0,R-lip,3),(T-rec,R-lip-rec*.9,4),(T-rec,hub+rec*.9,4),(f0,hub,3),(f0,26.4,1.4)],ferr)
    lathe([(.6,25.3,.4),(.6,28.6,.4),(f0-.2,28.6,1),(f0-.2,25.3,1)],st)
    f=T-rec+.6;mid=(R-lip+hub)/2;band=R-lip-hub-2*rec;n=k[:-2] if lb else k.replace('.',',')
    if big:
        lathe([(T-rec-.5,R*.80,0),(T-rec+1.6,R*.80,.6),(T-rec+1.6,R*.80+2.6,.6),(T-rec-.5,R*.80+2.6,0)],ferr)
        q=(hub+R*.80)/2+2;texto(n,f,0,q,band*.74,ti,2.4,chanfro=.7);texto(UN,f,0,-q,band*.42,ti,2.2,.06,.6)
        for c in(180,0):arco('TAURIFER',f,q,band*.17,c,ti)
    else:texto(n,f,0,mid,band*(.82 if len(n)<4 else .7),ti,1.8);texto(UN,f,0,-mid,band*.5,ti,1.8,.06)
    if manga:   # the sleeve is not in the picture, but it shades the face it comes out of
        o=lathe([(T+1,0,0),(T+1,25,0),(T+170,25,0),(T+170,0,0)],st,seg=64,closed=False);o.visible_camera=False
if __name__=='__main__':
    for a in sys.argv[1:]:
        k,c=a.split(':');start();anilha(k,c);t=round((P[k][0]*2+120)/20)*20;foto(f'p{k}-{c}',t,t)
