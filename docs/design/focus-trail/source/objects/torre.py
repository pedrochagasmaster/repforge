import sys;sys.path.insert(0,'objects')
from lib import *
# the arm of a machine where the plates go: an upright of steel tube with a flange, standing on its foot. Origin: where the sleeve begins, like the bar
EIXO=620                                                  # height of the sleeve above the floor
def go():
    start(int(sys.argv[1]) if len(sys.argv)>1 else 96);pt=ferro(lin('#1b1816'),4,.35,.02);cr=aco(asp=.18);bo=borracha('#151312',3)
    X=-62;alto=132
    caixa(84,112,EIXO+alto-22,(X,0,(alto+22-EIXO)/2),pt,9)                                                        # upright
    caixa(76,104,10,(X,0,alto+3),bo,4)                                                                            # rubber cap
    caixa(150,430,22,(X,0,11-EIXO),pt,6)                                                                          # foot
    for s in(-1,1):
        g=caixa(12,120,150,(X,s*92,22+62-EIXO),pt,3);g.rotation_euler=(s*math.radians(38),0,0)                    # gussets
        lathe([(0,0,0),(0,15,1.5),(9,15,2.5),(9,0,0)],cr,closed=False,seg=6).matrix_world=Matrix.Translation(Vector((X,s*180,22-EIXO))*S)@Matrix.Rotation(-math.pi/2,4,'Y')
    lathe([(-21,0,0),(-21,58,2),(-9,58,2.5),(-9,0,0)],pt,closed=False)                                            # flange, its weld and its bolts
    lathe([(-10,0,0),(-10,36,2),(0,36,3),(0,0,0)],cr,closed=False)
    for i in range(4):
        a=math.radians(45+90*i);o=lathe([(-9,0,0),(-9,6.2,.6),(-4,6.2,1),(-4,0,0)],cr,closed=False,seg=6);o.location=(0,47*S*math.cos(a),47*S*math.sin(a))
    for z in(-150,-210,-270):
        lathe([(-20.2,0,0),(-20.2,9,0),(-19.4,9,0),(-19.4,0,0)],fosco('#060505',.9),closed=False,seg=48).location=(0,0,z*S)          # the holes of the upright
    foto('torre',900,1700,-80,470)
go()
