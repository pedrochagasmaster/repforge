"""The figure as a flat cut-out holding the real object. Same pose, same camera, two passes put together."""
import sys;sys.path[:0]=['figures','objects']
import cenas as C,numpy as np,bpy,os,math
from cenas import *
from PIL import Image,ImageFilter
QUADRO=dict(agacha=((.1,0,6.1),17.4,30),rosca=((.3,-.8,11.6),13.6,32),desenv=((0,-.2,14.1),11.6,24),flexora=((.1,.35,6.6),16.2,58))
def passe(nome,w,h,am,exr=False):
    s=bpy.context.scene;s.render.resolution_x=w;s.render.resolution_y=h;s.cycles.samples=am;s.render.image_settings.file_format='OPEN_EXR' if exr else 'PNG';s.render.image_settings.color_mode='RGBA'
    if exr:s.render.image_settings.color_depth='32'
    s.cycles.use_denoising=not exr;s.cycles.use_adaptive_sampling=not exr;p=os.path.abspath(f'figures/{nome}.'+('exr' if exr else 'png'));s.render.filepath=p;bpy.ops.render.render(write_still=True);return p
def faz(n,W,H,am,quadro_=None):
    C.start();luzes();C.chao=lambda:None;alvo,alto,yaw=getattr(C,n)();alvo,alto,yaw=quadro_ or QUADRO[n]
    C.camera('sil-tmp',alvo,alto,yaw,7,64,64,1);bpy.data.objects.remove(bpy.data.objects['short']);corpo=[bpy.data.objects['corpo']];resto=[o for o in bpy.data.objects if o not in corpo and o.type in('MESH','CURVE','FONT') and o.visible_camera]
    for o in corpo:o.is_holdout=True
    A=Image.open(passe(f'sil-{n}-a',W,H,am)).convert('RGBA')
    for o in corpo:o.is_holdout=False
    for o in resto:o.is_holdout=True
    m,q=new('dado');q.t.nodes.clear();k=q.add('Attribute',attribute_name='musc').outputs['Fac'];z=q.add('CameraData').outputs['View Distance'];c=q.add('CombineColor');q.link(k,c.inputs[0]);q.link(z,c.inputs[1]);c.inputs[2].default_value=1;e=q.add('Emission');q.link(c.outputs[0],e.inputs[0]);u=q.add('OutputMaterial');q.link(e.outputs[0],u.inputs[0])
    for o in corpo:o.data.materials.clear();o.data.materials.append(m)
    bpy.context.scene.view_settings.view_transform='Raw';K=2;p=passe(f'sil-{n}-b',W*K,H*K,1,True);i=bpy.data.images.load(p);i.colorspace_settings.name='Non-Color';D_=np.array(i.pixels[:],dtype=np.float32).reshape(H*K,W*K,4)[::-1]
    a=D_[...,3];mu=D_[...,0]/np.maximum(D_[...,2],1e-3);z=np.where(a>.5,D_[...,1]/np.maximum(D_[...,2],1e-3),np.nan)
    # cut line wherever one limb passes in front of another
    corte=np.zeros(a.shape,bool);t=max(1,round(W*K/900));zz=z*S*100 if False else z
    for dy,dx in((0,1),(1,0),(1,1),(1,-1)):
        d=np.roll(z,(dy*t*2,dx*t*2),(0,1))-z
        with np.errstate(invalid='ignore'):corte|=np.abs(d)>.42
    # paper-cut edges: drop specks, then one even line and a slightly rounded outline
    from collections import deque
    bl=np.array(Image.fromarray((corte*255).astype(np.uint8)).resize((W//2,H//2),Image.BOX))>40;vis=np.zeros(bl.shape,bool);fica=np.zeros(bl.shape,bool)
    for y,x in zip(*np.nonzero(bl)):
        if vis[y,x]:continue
        g=[(y,x)];vis[y,x]=True;q_=deque(g)
        while q_:
            a_,b_=q_.popleft()
            for u_ in(-2,-1,0,1,2):
                for v_ in(-2,-1,0,1,2):
                    c_,d_=a_+u_,b_+v_
                    if 0<=c_<bl.shape[0] and 0<=d_<bl.shape[1] and bl[c_,d_] and not vis[c_,d_]:vis[c_,d_]=True;q_.append((c_,d_));g.append((c_,d_))
        if max(max(k_[0] for k_ in g)-min(k_[0] for k_ in g),max(k_[1] for k_ in g)-min(k_[1] for k_ in g))>W/46:
            for k_ in g:fica[k_]=True
    corte&=np.array(Image.fromarray((fica*255).astype(np.uint8)).resize((W*K,H*K),Image.BILINEAR).filter(ImageFilter.MaxFilter(5)))>20
    def redondo(m,r_):return np.array(Image.fromarray((m*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r_)))/255.
    L=(redondo(corte,W/520)>.30)*255
    f=lambda x:Image.fromarray((np.clip(x,0,1)*255).astype(np.uint8)).resize((W,H),Image.LANCZOS)
    sem=1-np.array(L)/255.;corpo_=(redondo(a>.5,W/800)>.5) if W>800 else a>.5;mm=redondo(np.clip((mu-.30)*14+.5,0,1)>.5,W/200)>.5;forma=f(corpo_*sem);mus=f(corpo_*mm*sem);np.savez_compressed(f'figures/sil-{n}.npz',forma=np.array(forma),mus=np.array(mus));return A
def junta(n,tinta_,laranja,fundo=None):
    d=np.load(f'figures/sil-{n}.npz');A=Image.open(f'figures/sil-{n}-a.png').convert('RGBA');o=Image.new('RGBA',A.size,fundo or (0,0,0,0))
    for m,c in((d['forma'],tinta_),(d['mus'],laranja)):
        l=Image.new('RGBA',A.size,c);l.putalpha(Image.fromarray(m));o.alpha_composite(l)
    o.alpha_composite(A);return o
if __name__=='__main__':
    n=sys.argv[1];W=int(sys.argv[2]) if len(sys.argv)>2 else 640;faz(n,W,W,32 if W<900 else 140);print('ok',n)
