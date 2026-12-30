"""Gym furniture for the figures: same camera, light and materials as the loads. Person faces -y (front) and the bar runs along x. Origin on the floor."""
import sys;sys.path.insert(0,'objects')
from lib import *
import lib
lib.PPMM=.9
def mats():
    g=globals();g['CO']=borracha('#1a1716',9);g['FE']=ferro(lin('#171412'),71,.5);g['CR']=aco(asp=.16)
def cx(a,b,c,p,m,rx=0,ch=12):
    o=caixa(a,b,c,(0,0,0),m,ch);o.location=Vector(p)*S;o.rotation_euler.x=math.radians(rx);return o
def rolo(p,r,L,m):o=lathe([(-L/2,0,0),(-L/2,r,14),(L/2,r,14),(L/2,0,0)],m,closed=False);o.location=Vector(p)*S;return o
def banco():      # flat bench, lying along y; pad top at 430
    cx(290,1200,80,(0,0,390),CO,0,24);cx(70,1050,50,(0,0,325),FE,0,8)
    for y in(-430,430):cx(60,60,310,(0,y,160),FE,0,6);cx(460,70,46,(0,y,23),FE,0,8)
def inclinado():  # seat and a back at 35 degrees from the floor
    cx(320,360,80,(0,-300,405),CO,-8,24);a=math.radians(38);cx(300,860,80,(0,-130+430*math.cos(a),440+430*math.sin(a)),CO,38,24)
    cx(70,900,56,(0,80,250),FE,20,8);cx(64,64,560,(0,430,360),FE,-12,6);cx(60,60,260,(0,-330,190),FE,0,6)
    for y in(-330,480):cx(520,70,46,(0,y,23),FE,0,8)
    cx(64,820,46,(0,75,40),FE,0,8)
def torre():      # cable column behind the arms' path: pulley over the origin at 2150
    cx(110,110,2230,(0,560,1115),FE,0,10);cx(90,680,90,(0,250,2200),FE,0,10);cx(700,90,60,(0,560,30),FE,0,10);cx(90,700,60,(0,300,30),FE,0,10)
    o=lathe([(-14,0,0),(-14,52,4),(-6,44,3),(6,44,3),(14,52,4),(14,0,0)],CR,closed=False);o.location=Vector((0,-20,2130))*S;cx(46,30,120,(0,-20,2150),FE,0,5)
def puxada():     # the same column with a seat and a thigh roller
    torre();cx(340,360,80,(0,-60,440),CO,0,24);cx(70,70,400,(0,-60,200),FE,0,8)
    rolo((0,260,640),58,470,CO);tubo([(0,260,640),(0,500,640)],18,CR);cx(620,80,50,(0,-170,28),FE,0,8);cx(80,760,50,(0,180,28),FE,0,8)
def cadeira():    # leg curl and leg extension share the frame; the knee axis is at y=-120, z=500 (front view)
    cx(420,470,90,(0,130,455),CO,3,26);cx(400,96,760,(0,455,860),CO,-16,28)
    cx(80,80,410,(0,130,215),FE,0,8);cx(70,70,560,(0,470,300),FE,-6,8);cx(80,760,56,(0,190,28),FE,0,8);cx(600,80,56,(0,-150,28),FE,0,8);cx(640,80,56,(0,520,28),FE,0,8)
    for k in(1,-1):tubo([(k*258,40,600),(k*258,190,600)],16,CO);tubo([(k*258,185,600),(k*262,215,560),(k*250,230,430)],13,CR)
    tubo([(285,-120,500),(285,40,420),(285,200,400),(60,220,400)],22,FE);o=lathe([(-26,0,0),(-26,60,4),(26,60,6),(26,0,0)],FE,closed=False);o.location=Vector((285,-120,500))*S
def fixa():       # pull-up station: only the frame; the bar itself is at 2250 over the origin
    for k in(1,-1):cx(90,90,2300,(k*640,0,1150),FE,0,10);cx(90,760,60,(k*640,0,30),FE,0,10)
    tubo([(-640,0,2250),(640,0,2250)],17,CR);tubo([(-640,300,60),(640,300,60)],24,FE)
if __name__=='__main__':
    for n in sys.argv[1:]:
        start(56);mats()
        globals()[n]()
        foto('sala-'+n,2200,2500,200,-950)
