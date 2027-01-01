import fs from 'fs';
const src=fs.readFileSync(process.argv[2],'utf8'),a=src.indexOf('const Cena = (() => {'),b=src.indexOf('\n})();',a)+6,Cena=new Function(src.slice(a,b)+';return Cena')();
let bad=0;const ok=(n,c,x='')=>{if(!c)bad++;console.log(c?'ok   ':'FALHA',n,x)};let sem=7;const rnd=()=>(sem=(sem*16807)%2147483647)/2147483647;
const L=[25,20,15,10,5,2.5,1.25],soma=(kg)=>{let r=(kg-20)/2;const p=[];L.forEach(x=>{while(r>=x-.001){p.push(x);r-=x}});return p},dt=1/240;
// bar: 400 random changes, many of them interrupting the one before
{const c=new Cena.Barra({base:soma(102.5)});c.fixa(soma(102.5));let kg=102.5,atrav=0,salto=0,surge=0,treme=0,max=0,tempo=[],passos=0,cor=0,colar=0;
 for(let n=0;n<400;n++){kg=Math.max(20,Math.min(260,kg+(rnd()<.8?2.5*(rnd()<.5?-1:1):20*Math.round(rnd()*8-4))));c.quer(soma(kg));const lim=rnd()<.4?Math.floor(rnd()*120):1e5;let t=0;
  while(!c.parada()&&t<lim){const v=c.tem.map(p=>[p,p.x,p.nova]);c.passo(dt);t++;passos++;
   v.forEach(([p,x,k])=>{if(!c.tem.includes(p)&&x<c.entrada+Cena.RAIO[p.kg]-60)surge++;if(Math.abs(p.x-x)>2300*dt*2.2)salto++;if(p.nova!==k)cor++});
   c.tem.forEach((p,i)=>{if(!v.some(q=>q[0]===p)&&p.x<c.entrada+Cena.RAIO[p.kg]-60)surge++;if(p.x<-1e-9)colar++;const q=c.tem[i+1];if(q&&p.x+Cena.ESP[p.kg]>q.x+1e-6)atrav++})}
  if(lim===1e5){tempo.push(t*dt);ok.x=t;if(!c.parada())bad++}max=Math.max(max,c.tem.reduce((s,p)=>s+Cena.ESP[p.kg],0))}
 ok('anilhas nunca se atravessam',!atrav&&!colar,`${passos} quadros`);ok('nenhuma anilha aparece ou some em cena',!surge);ok('nenhum salto de posicao',!salto);ok('nenhuma anilha muda de cor',!cor);ok('cabe na manga',max<=Cena.MANGA,max+' mm');tempo.sort((a,b)=>a-b);console.log('      troca: mediana',tempo[tempo.length>>1].toFixed(2),'s, maior',tempo.at(-1).toFixed(2),'s')
 c.fixa(soma(102.5));c.quer(soma(105));let dir=[],t=0;const h=[];while(!c.parada()){c.passo(dt);t+=dt;h.push(c.tem.map(p=>p.x))}const y=c.tem.at(-1);for(let i=0;i<120;i++){c.passo(dt);if(y.x!==80||c.tem.length!==3)treme++}ok('encostou, parou: sem quique nem oscilacao',!treme);console.log('      102,5 -> 105 em',t.toFixed(2),'s')
 for(const kg of[1.25,5,25]){const d=new Cena.Barra({base:[]});d.fixa([]);d.quer([kg]);let s=0,vm=0,ult=0;while(!d.parada()){d.passo(dt);s+=dt;const v=d.tem[0]?.v||0;if(v)ult=v;vm=Math.max(vm,-v)}console.log(`      ${kg} kg: ${s.toFixed(2)} s, pico ${(vm/1000).toFixed(2)} m/s, contato ${(-ult/1000).toFixed(2)} m/s`)}}
{const c=new Cena.Pilha();c.fixa(45);let corta=0,salto=0,volta=0;for(let n=0;n<300;n++){c.quer(5+Math.round(rnd()*23)*2.5);const lim=rnd()<.4?Math.floor(rnd()*100):1e5;let t=0;while(!c.parada()&&t++<lim){const y=c.y.x,f=c.fora.x,e=c.extra.x;c.passo(dt);if(Math.abs(c.y.x-y)>1e-9&&Math.min(f,c.fora.x)<78)corta++;if(Math.abs(c.y.x-y)>5||Math.abs(c.fora.x-f)>5||Math.abs(c.extra.x-e)>5)salto++;if(c.fora.x<0||c.extra.x<0||c.extra.x>Cena.GAVETA)volta++}}
 ok('o pino so anda com a haste fora do furo',!corta);ok('pino e peso extra sem salto nem passagem do limite',!salto&&!volta);c.fixa(45);c.quer(50);let t=0;while(!c.parada()){c.passo(dt);t+=dt}console.log('      45 -> 50 em',t.toFixed(2),'s')}
{const c=new Cena.Rack();c.fixa(22);let alem=0;for(const [a,b] of[[22,24],[24,16],[16,30]]){c.fixa(a);c.quer(b);let t=0,m=Math.sign(c.q-c.c.x),u=c.c.x;while(!c.parada()){c.passo(dt);t+=dt;if((c.c.x-u)*m<-1e-9||(c.c.x-c.q)*m>1e-9)alem++;u=c.c.x}console.log('      rack',a,'->',b,t.toFixed(2),'s')}ok('o rack para sem passar do ponto',!alem)}
// the same in pounds
{const LL=Object.keys(Cena.LB.ESP).map(Number).sort((a,b)=>b-a),somaLb=(kg)=>{let r=(kg-45)/2;const p=[];LL.forEach(x=>{while(r>=x-.001){p.push(x);r-=x}});return p},c=new Cena.Barra({lb:true,base:somaLb(225)});c.fixa(somaLb(225));let kg=225,atrav=0,max=0,nome=0;
 for(let n=0;n<300;n++){kg=Math.max(45,Math.min(705,kg+(rnd()<.8?5*(rnd()<.5?-1:1):90*Math.round(rnd()*4-2))));c.quer(somaLb(kg));const lim=rnd()<.4?Math.floor(rnd()*120):1e5;let t=0;
  while(!c.parada()&&t++<lim){c.passo(dt);c.tem.forEach((p,i)=>{const q=c.tem[i+1];if(p.x<-1e-9||q&&p.x+Cena.LB.ESP[p.kg]>q.x+1e-6)atrav++;if(!/^p[\d.]+lb-/.test(c.nome(p)))nome++})}if(lim===1e5&&!c.parada())bad++;max=Math.max(max,c.tem.reduce((s,p)=>s+Cena.LB.ESP[p.kg],0))}
 ok('libras: anilhas nunca se atravessam',!atrav);ok('libras: cabe na manga ate 705',max<=Cena.MANGA,max+' mm');ok('libras: so anilhas em libras',!nome);
 const d=new Cena.Pilha(true);let corta=0;d.fixa(100);for(let n=0;n<150;n++){d.quer(10+Math.round(rnd()*23)*5);let t=0;while(!d.parada()&&t++<1e5){const y=d.y.x,f=d.fora.x;d.passo(dt);if(Math.abs(d.y.x-y)>1e-9&&Math.min(f,d.fora.x)<78)corta++}}ok('libras: o pino so anda fora do furo',!corta);
 const r=new Cena.Rack(5,true);r.fixa(50);r.quer(75);let t=0;while(!r.parada()&&t++<1e5)r.passo(dt);ok('libras: o rack chega ao ultimo par',r.parada()&&Math.abs(r.c.x-r.q)<1e-6)}
process.exit(bad?1:0);
