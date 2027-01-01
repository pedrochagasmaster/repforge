import sys;sys.path.insert(0,'objects')
from lib import *
ROT=math.radians(-22);H=27;T=12;LARG,PROF=230,92     # plate pitch, plates, plate size
BASE=0                                                # underside of the lowest plate
LB=False                                              # the stack in pounds: 10 a plate, and the small one on top is 5
def giro(K):
    e=link(bpy.data.objects.new('e',None))
    for o in K:o.parent=e
    e.rotation_euler=(0,0,ROT)
def cena(q):
    start();cr=aco(asp=.10);K=[]
    if q=='pilha':
        for i in range(T):
            z=(i+.5)*H;fe=ferro(lin('#131110'),20+i,.75);K.append(caixa(PROF,LARG,H-.8,(0,0,z),fe,2.6))
            K.append(lathe([(PROF/2-1.5,0,0),(PROF/2-1.5,5.8,0),(PROF/2+.4,5.8,.3),(PROF/2+.4,8.6,.5),(PROF/2-1.5,8.6,0)],cr,closed=False,seg=96));K[-1].location.z=z*S
            f=fosco('#050505',.9);K.append(lathe([(PROF/2-1.4,0,0),(PROF/2-1.4,5.8,0),(PROF/2-1.6,5.8,0),(PROF/2-1.6,0,0)],f,closed=False,seg=48));K[-1].location.z=z*S
            K.append(texto(str((T-i)*(10 if LB else 5)),PROF/2-.2,-72,z,17,tinta(fundo='#24201d',semente=i),.7,.02,.15))
        topo=T*H;st=lambda a,b,r_,m,y=0:tubo([(0,y,a),(0,y,b)],r_,m)
        for y in(-78,78):
            K.append(st(-34,topo+124,9,cr,y));o=lathe([(0,9.4,.3),(0,17,.6),(5,17,1.4),(5,9.4,.5)],fosco('#0d0c0b',.35));o.rotation_euler=(0,-math.pi/2,0);o.location=(0,y*S,topo*S);K.append(o)
            o=lathe([(-26,9.2,1),(-26,21,3),(0,21,3),(0,9.2,1)],borracha());o.rotation_euler=(0,-math.pi/2,0);o.location=(0,y*S,0);K.append(o)
        K.append(st(topo-2,topo+124,12,cr));o=lathe([(0,12.2,.3),(0,20,.8),(7,20,1.6),(7,12.2,.5)],cr);o.rotation_euler=(0,-math.pi/2,0);o.location=(0,0,topo*S);K.append(o)
        fr=ferro(lin('#131110'),44,.6);K.append(caixa(74,300,34,(0,0,topo+124+17),fr,5));K.append(caixa(84,300,24,(0,0,-26-12),fr,5))
        for y in(-122,122):
            for z in(topo+141,):
                o=lathe([(37,0,0),(37,8,0),(42,7.4,1.5),(42,0,0)],cr,closed=False,seg=6);o.location=(0,y*S,z*S);K.append(o)
        giro(K);foto('pilha'+('-lb' if LB else ''),900,1300,0,-330);return
    if q=='pino':   # origin: the hole's mouth; the shaft runs back into the plate
        K=[lathe([(-78,0,0),(-78,4.2,1.5),(-72,5.2,1),(6,5.2,.5),(6,0,0)],cr,closed=False,seg=96),lathe([(5,0,0),(5,9,1),(9,10.5,2),(9,17,3),(13,20,4),(29,20,5),(33,15,3),(33,0,0)],ferro(lin('#e2430c'),7,.35,.08),closed=False)]
        giro(K);foto('pino',500,400,0,0);return
    if q=='extra':  # origin: centre of its underside; open at the back so it slips over the stem
        fe=ferro(lin('#131110'),51,1.);o=caixa(66,86,20,(0,0,10.2),fe,3.2)
        for l,(a,b) in(((0,0,0),(13.5,60)),):
            bpy.ops.mesh.primitive_cylinder_add(radius=13.5*S,depth=60*S,vertices=96,location=(0,0,.1));c=bpy.context.object;c.hide_render=True;m=o.modifiers.new('f','BOOLEAN');m.object=c;m.operation='DIFFERENCE';K.append(c)
        K+=[o,texto('5' if LB else '2,5',33.1,0,10.5,15,tinta(fundo='#24201d',semente=3),.7,.02,.15)];giro(K);foto('extra'+('-lb' if LB else ''),400,300,0,0)
for q in sys.argv[1:]:
    if q=='lb':LB=True
    else:cena(q)
