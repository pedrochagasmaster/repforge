import sys;sys.path.insert(0,'objects')
from lib import *
import lib
PES=[1,2,3,4,5,6,7,8,9,10,12,14,16,18,20,22,24,26,28,30,32];LBS=list(range(5,80,5));UN='KG';PASSO,PAR=620,214;G=68   # distance between pairs, between the two of a pair, half the handle
diam=lambda kg:(kg*(.4536 if UN=='LB' else 1)/2*1000/.0055*8/math.pi)**(1/3)
def haltere(kg,y,z,K,sem):
    D_=diam(kg);L=D_*.52;g=G;ch=aco(asp=.13);bo=borracha(semente=sem);P=[lathe([(-g,0,0),(-g,15,0),(-34,16.4,9),(34,16.4,9),(g,15,0),(g,0,0)],recartilha(raio=16),closed=False,seg=160)]
    for s in(-1,1):
        P.append(lathe([(s*(g-9),14,.5),(s*(g-9),23,2),(s*(g+1),25,1),(s*(g+1),14,.5)],ch))
        P.append(lathe([(s*g,0,0),(s*g,D_/2-10,6),(s*(g+10),D_/2,6),(s*(g+L-10),D_/2,6),(s*(g+L),D_/2-10,6),(s*(g+L),D_*.37,2.5),(s*(g+L-4),D_*.355,1.2),(s*(g+L-4),0,0)],bo,closed=False))
    P.append(lathe([(g+L-4.2,0,0),(g+L-4.2,D_*.345,0),(g+L-1.6,D_*.338,.8),(g+L-1.6,0,0)],escovado(),closed=False));ti=fosco('#12100f',.45);P+=[texto(str(kg),g+L-1.4,0,D_*.05,D_*.37,ti,.8,-.02,.2),texto(UN,g+L-1.4,0,-D_*.2,D_*.115,ti,.8,.08,.2)]
    e=link(bpy.data.objects.new('e',None))
    for o in P:o.parent=e
    e.location=(0,y*S,z*S);e.rotation_euler=(math.radians([-3,2,1,-2,3,-1][sem%6]),0,0)
def monta(pes,y0):
    fr=ferro(lin('#131110'),60,.6);bl=borracha('#1b1a1c',5)
    C=G+45
    for x in(-C,C):caixa(56,PASSO*(len(pes)+2),42,(x,PASSO*(len(pes)-1)/2+y0,-21),fr,5)
    for i,kg in enumerate(pes):
        for j,s in enumerate((-1,1)):
            y=y0+i*PASSO+s*PAR/2;R=diam(kg)/2;z=R+14;haltere(kg,y,z,None,i*2+j)
            for x in(-C,C):     # cradle cut to the head it holds
                o=caixa(48,R*1.42,46,(x,y,23),bl,4);bpy.ops.mesh.primitive_cylinder_add(radius=(R+.2)*S,depth=1,vertices=256,location=(x*S,y*S,z*S),rotation=(0,math.pi/2,0));c=bpy.context.object;c.hide_render=True;c.hide_viewport=False;m=o.modifiers.new('f','BOOLEAN');m.object=c;m.operation='DIFFERENCE'
if __name__=='__main__':
    # rack.py 3 4 5: one picture per pair, by index. lb before the indices: the rack in pounds.
    # fim a b: the same pair a, wider, on a rack that starts at a and ends at b, for the two ends of the rack.
    A=sys.argv[1:];N=PES;pre='halter-'
    if A[0]=='lb':A=A[1:];UN='LB';N=LBS;pre='lb-'
    lib.PPMM=1.7;start(90);lamps=[(o,o.location.y) for o in list(bpy.context.scene.objects)]      # the lamps walk along with the camera, so the slices join with no seam
    if A[0]=='fim':
        a,de,ate=map(int,A[1:4]);monta(N[de:ate+1],de*PASSO);L=[(a,1360,'fim-')]
    else:monta(N,0);L=[(a,1020,'') for a in map(int,A)]
    for a,w,f in L:
        for o,y in lamps:o.location.y=y+a*PASSO*S
        q=proj((0,a*PASSO,0));foto(f+pre+str(N[a]),w,1100,round(q[0]),round(q[1])-90,False)
