// Réplica headless da física do build 8. Sem canvas, sem DOM.
const GROUND=500, START_X=150, ALTURA_ESPINHO=46;
let OBSTACULOS=[{tipo:'vao',x0:900,x1:1060,fundo:GROUND+150,espinhos:true}];
function setObstaculos(o){OBSTACULOS=o;}
const ZONES={beirada:{x0:800,x1:900}, chegada:{x0:1580,x1:1700,aberta:true}};
const K1=1.0, K2=0;
const AIR_MIN=+(process.env.AIR||0.06), LIFT=+(process.env.LIFT||16);
const VEL_ESPERADA={correr:220,andar:85,rastejar:45,parar:1,agachar:1};
const A1=3, A2=3, A3=0.08;
const GRAV=.44, DAMP=.994, ITER=7, MAXV=18, MAXCORR=6, TAU=Math.PI*2, TIMEOUT=8, DT=1/60;

const IMPULSIVOS=new Set(['pular','cambalhota']);
const EQUIL=['descuidado','normal','firme'];
const TETO={fraco:'firme',normal:'firme',forte:'normal',maximo:'descuidado'};
const MULT_INT={fraco:.55,normal:.85,forte:1.15,maximo:1.6};
const GANHO_EQ={descuidado:.028,normal:.095,firme:.205};
const IMPULSO_V={fraco:8.7,normal:12.0,forte:14.8,maximo:17.6};
const GAIT={
  correr:{legLen:32,stride:21,lift:LIFT,ang:.20,armSw:15,cad:2.6},
  andar:{legLen:34,stride:22,lift:17,ang:.07,armSw:9,cad:1.3},
  parar:{legLen:34,stride:0,lift:0,ang:0,armSw:3,cad:0},
  agachar:{legLen:19,stride:0,lift:0,ang:.16,armSw:3,cad:0},
  rastejar:{legLen:30,stride:11,lift:3,ang:1.32,armSw:16,cad:1.2},
  pular:{legLen:36,stride:0,lift:0,ang:.10,armSw:4,cad:0},
  cambalhota:{legLen:16,stride:0,lift:0,ang:.10,armSw:2,cad:0},
};
const PESO={footL:1.8,footR:1.8,kneeL:1.5,kneeR:1.5,neck:1.2,head:.9,handL:.5,handR:.5,elbowL:.6,elbowR:.6};
const NOMES=['head','neck','pelvis','elbowL','handL','elbowR','handR','kneeL','footL','kneeR','footR'];
const OSSOS=[['head','neck',15],['neck','pelvis',30],['neck','elbowL',16],['elbowL','handL',16],
  ['neck','elbowR',16],['elbowR','handR',16],['pelvis','kneeL',18],['kneeL','footL',18],
  ['pelvis','kneeR',18],['kneeR','footR',18]];
const PES=['footL','footR'], MAOS=['handL','handR'];

function aplicarTeto(i,e){const t=TETO[i]||'firme';return EQUIL.indexOf(e)>EQUIL.indexOf(t)?t:e;}
function acao(verbo,intensidade='normal',equilibrio='normal',ate_tipo='sempre',ate_quantidade=null,ate_alvo=null){
  if(IMPULSIVOS.has(verbo)){ate_tipo='imediato';ate_quantidade=null;ate_alvo=null;}
  return {verbo,intensidade,equilibrio:aplicarTeto(intensidade,equilibrio),ate_tipo,ate_quantidade,ate_alvo};
}

function run(plano, opts={}){
  const semprePodeEstourar = !!opts.semprePodeEstourar;
  let P={}, C=[];
  const base={pelvis:[0,-36],neck:[0,-66],head:[0,-81],elbowL:[-11,-54],handL:[-16,-42],
    elbowR:[11,-54],handR:[16,-42],kneeL:[-4,-18],footL:[-4,0],kneeR:[4,-18],footR:[4,0]};
  for(const n of NOMES){const[dx,dy]=base[n];
    P[n]={x:START_X+dx,y:GROUND+dy,px:START_X+dx,py:GROUND+dy,ground:false,wasGround:false,air:0};}
  for(const[a,b,l]of OSSOS)C.push({a:P[a],b:P[b],len:l});

  const semVao=!!opts.semVao;
  const vaoEm=x=>{ if(semVao)return null;
    for(const o of OBSTACULOS) if(o.tipo==='vao'&&x>o.x0&&x<o.x1) return o; return null; };
  const tetoEm=(x,y)=>{ if(semVao)return null;
    for(const o of OBSTACULOS)
      if(o.tipo==='teto'&&x>o.x0&&x<o.x1&&y<GROUND-o.vao) return o;
    return null; };
  const inZone=n=>{const z=ZONES[n]; if(!z)return false;
    return z.aberta ? P.pelvis.x>=z.x0 : (P.pelvis.x>=z.x0&&P.pelvis.x<=z.x1);};
  const ctrl={verbo:'parar',intensidade:'normal',equilibrio:'normal',phase:0};
  const swing={footL:0,footR:0,handL:0,handR:0}, swingPrev={footL:0,footR:0,handL:0,handR:0};
  const LIFT_MAO=9;
  const ev={passo:0,bracada:0,pouso:false};
  let stepLock=0, morto=false, morteT=0, elapsed=0, verdict='', decolagem=null, pouso=null;
  let troncoMax=0, quedas=0, totalPassos=0;

  function poseFor(verbo,phase,captura){
    const t={}, G0=GAIT[verbo]||GAIT.parar;
    const{legLen,stride,lift,armSw}=G0;
    t.neck=[0,-30]; t.head=[0,-45];
    let ondaPernas=0;
    if(verbo==='rastejar'){const w=Math.sin(TAU*phase);
      t.neck=[0,-30-A1*w]; t.head=[0,-45-A1*1.6*w]; ondaPernas=-A2*w;}
    const fase=[phase,(phase+.5)%1];
    ['L','R'].forEach((s,i)=>{
      const f=fase[i], sw=-Math.sin(TAU*f);
      const fx=stride*Math.cos(TAU*f)+(sw>0?captura:0);
      const fy=legLen-(sw>0?lift*sw:0);
      t['foot'+s]=[fx,fy+ondaPernas*(i?-1:1)]; t['knee'+s]=[fx*.5+5,fy*.5+ondaPernas*.5*(i?-1:1)];
      const hx=-armSw*Math.cos(TAU*f)*1.2;
      t['hand'+s]=[hx,verbo==='rastejar'?-8:-6];
      t['elbow'+s]=[hx*.5,-20];
    });
    return{t,legLen};
  }
  function applyPose(verbo,phase,poseGain,useAng,fullGain,captura){
    const{t,legLen}=poseFor(verbo,phase,captura||0), pel=P.pelvis;
    const liftAtual=(GAIT[verbo]||GAIT.parar).lift;
    const cs=Math.cos(useAng), sn=Math.sin(useAng);
    for(const n in t){
      const[lx,ly]=t[n];
      const wx=pel.x+lx*cs-ly*sn; let wy=pel.y+lx*sn+ly*cs;
      if(verbo==='rastejar'&&(n==='handL'||n==='handR')&&swing[n]>0)
        wy=Math.min(wy,GROUND-LIFT_MAO*swing[n]);
      const p=P[n], w=PESO[n]||1;
      p.x+=(wx-p.x)*poseGain*w; p.y+=(wy-p.y)*poseGain*w;
    }
    if((P.footL.ground||P.footR.ground)&&verbo!=='rastejar'){
      const alvoY=GROUND-legLen;
      if(pel.y>alvoY)pel.y+=(alvoY-pel.y)*fullGain*.5;
    }
  }
  function fireImpulse(a){
    const m=IMPULSO_V[a.intensidade]||8.6;
    const grounded=PES.some(f=>P[f].ground)||P.pelvis.y>GROUND-40;
    if(!grounded)return;
    if(a.verbo==='pular'){for(const n of NOMES){P[n].py=P[n].y+m;P[n].px-=m*.10;}}
    else{
      let cx=0,cy=0; for(const n of NOMES){cx+=P[n].x;cy+=P[n].y;}
      cx/=NOMES.length; cy/=NOMES.length;
      const w=m*.019;
      for(const n of NOMES){const rx=P[n].x-cx,ry=P[n].y-cy;
        P[n].px-=(-ry)*w; P[n].py=P[n].y+m*.30-(rx)*w;}
    }
  }
  function setAction(a){ctrl.verbo=a.verbo;ctrl.intensidade=a.intensidade;ctrl.equilibrio=a.equilibrio;
    ctrl.ancora=null;
    if(IMPULSIVOS.has(a.verbo))fireImpulse(a);}
  function drive(dt){
    const mult=MULT_INT[ctrl.intensidade]||.85, gain=GANHO_EQ[ctrl.equilibrio]||.095;
    const G0=GAIT[ctrl.verbo]||GAIT.parar, cad=G0.cad*mult;
    ctrl.phase=(ctrl.phase+cad*dt)%1; ctrl.cad=cad;
    swingPrev.footL=swing.footL; swingPrev.footR=swing.footR;
    swingPrev.handL=swing.handL; swingPrev.handR=swing.handR;
    swing.footL=-Math.sin(TAU*ctrl.phase);
    swing.footR=-Math.sin(TAU*((ctrl.phase+.5)%1));
    swing.handL=swing.footR; swing.handR=swing.footL;
    const real=Math.atan2(P.neck.x-P.pelvis.x,P.pelvis.y-P.neck.y);
    const apoio=PES.some(f=>P[f].ground)||(ctrl.verbo==='rastejar'&&MAOS.some(h=>P[h].ground));
    const noAr=!PES.some(f=>P[f].ground)&&!MAOS.some(h=>P[h].ground);
    const caido=Math.abs(real)>1.0 && !noAr;
    const gainEf=caido?Math.max(gain,0.08):gain;
    let useAng,autoridade;
    if(noAr){useAng=real;autoridade=.18;}
    else{const lim=ctrl.verbo==='rastejar'?[.6,1.8]:[-.9,.9];
      const alvoAng=G0.ang+(ctrl.verbo==='rastejar'?A3*Math.sin(TAU*ctrl.phase):0);
      useAng=real+(alvoAng-real)*Math.min(1,gainEf*6);
      useAng=Math.max(lim[0],Math.min(lim[1],useAng)); autoridade=1;}
    const G1=GAIT[ctrl.verbo]||GAIT.parar;
    const vxc=P.pelvis.x-P.pelvis.px;
    const captura=Math.max(-60,Math.min(60,K1*real*G1.legLen+K2*vxc));
    for(let k=0;k<ITER;k++){applyPose(ctrl.verbo,ctrl.phase,gainEf*1.6/ITER*autoridade,useAng,gainEf,captura);solveBones();}
    const alvoV=4*G0.stride*cad/60*(ctrl.verbo==='rastejar'?.7:1);
    const util=ctrl.verbo==='rastejar'?true:Math.abs(real)<1.0;
    const freia=(ctrl.verbo==='parar'||ctrl.verbo==='agachar');
    const apoioAmplo=NOMES.some(n=>P[n].ground);
    if(freia){ if(apoioAmplo){
      if(ctrl.ancora==null)ctrl.ancora=P.pelvis.x;
      const core=P.pelvis,vx=core.x-core.px; core.px=core.x-(vx+(0-vx)*0.30);
      for(const n of NOMES){const v=P[n].x-P[n].px;P[n].px+=v*0.30;} } }
    else if(alvoV>0&&apoio&&util){const core=P.pelvis,vx=core.x-core.px;
      core.px=core.x-(vx+(alvoV-vx)*0.09);}
    if(freia&&apoioAmplo&&ctrl.ancora!=null){
      const err=ctrl.ancora-P.pelvis.x;
      if(Math.abs(err)>2)for(const n of NOMES){P[n].x+=err*0.08;P[n].px+=err*0.08;}
    }
    if(alvoV>0&&apoio&&!freia){
      let vm=0; for(const n of NOMES)vm+=P[n].x-P[n].px; vm/=NOMES.length;
      if(vm<0)for(const n of NOMES)P[n].px+=vm*0.30;
    }
  }
  function integrate(){for(const n of NOMES){const p=P[n];
    let vx=(p.x-p.px)*DAMP, vy=(p.y-p.py)*DAMP;
    const v=Math.hypot(vx,vy); if(v>MAXV){vx=vx/v*MAXV;vy=vy/v*MAXV;}
    p.px=p.x;p.py=p.y;p.x+=vx;p.y+=vy+GRAV;}}
  function solveBones(){for(const c of C){
    const dx=c.b.x-c.a.x, dy=c.b.y-c.a.y, d=Math.hypot(dx,dy)||1e-6;
    let corr=(d-c.len)*.5; if(corr>MAXCORR)corr=MAXCORR; if(corr<-MAXCORR)corr=-MAXCORR;
    const k=corr/d; c.a.x+=dx*k;c.a.y+=dy*k;c.b.x-=dx*k;c.b.y-=dy*k;}}
  function collide(){for(const n of NOMES){const p=P[n];p.ground=false;
    if(p.x<20)p.x=20;
    const tt=tetoEm(p.x,p.y);
    if(tt){
      const penY=(GROUND-tt.vao)-p.y, penL=p.x-tt.x0, penR=tt.x1-p.x;
      if(penL<penY&&penL<penR){p.x=tt.x0;p.px=p.x;}
      else if(penR<penY){p.x=tt.x1;p.px=p.x;}
      else {p.y=GROUND-tt.vao; if(p.py<p.y)p.py=p.y;}
    }
    if(p.y<=GROUND)continue;
    const o=vaoEm(p.x);
    if(o){
      if(p.x<o.x0+3){p.x=o.x0+3;p.px=p.x;}
      if(p.x>o.x1-3){p.x=o.x1-3;p.px=p.x;}
      if(p.y>o.fundo){p.y=o.fundo;p.ground=true;}
    }else{p.y=GROUND;
      const pe=(n==='footL'||n==='footR');
      const mao=(n==='handL'||n==='handR')&&ctrl.verbo==='rastejar';
      const fr=(pe||mao)?(swing[n]>0?.08:.62):.35;
      p.px+=(p.x-p.px)*fr;p.ground=true;}}}
  function detect(dt){
    stepLock=Math.max(0,stepLock-dt);
    for(const n of NOMES){const p=P[n]; if(p.ground){p.airPrev=p.air;p.air=0;} else p.air+=dt;}
    const tronco=Math.abs(Math.atan2(P.neck.x-P.pelvis.x,P.pelvis.y-P.neck.y));
    const loco=ctrl.verbo==='correr'||ctrl.verbo==='andar';
    // passada = a perna completar o balanco e plantar no ciclo, com o corpo de pe
    // e com apoio no chao. E o que o jogador ve; contato bruto depende de ruido.
    const voando=PES.every(f=>(P[f].air||0)>.35);
    if(loco&&tronco<1.0&&!voando){for(const f of PES){
      if(swingPrev[f]>0&&swing[f]<=0){ev.passo++;totalPassos++;break;}}}
    if(ctrl.verbo==='rastejar'&&stepLock<=0){for(const h of MAOS){
      if(P[h].ground&&!P[h].wasGround){ev.bracada++;stepLock=.20;break;}}}
    ev.pouso=PES.some(f=>P[f].ground);
  }

  // executor
  let i=-1, t=0, airLock=0;
  const status=plano.map(()=>'pendente'), dur=plano.map(()=>null);
  const xIni=plano.map(()=>null), xFim=plano.map(()=>null);
  let done=false;
  function next(){ i=(i<0?0:i+1); t=0; ev.passo=0; ev.bracada=0; airLock=0;
    if(i>=plano.length){done=true;return;} xIni[i]=Math.round(P.pelvis.x); setAction(plano[i]); }
  function finish(k){ if(i<status.length){status[i]=k;dur[i]=t;xFim[i]=Math.round(P.pelvis.x);} next(); }
  next();

  for(let frame=0; frame<60*25; frame++){
    elapsed+=DT;
    for(const n of NOMES)P[n].wasGround=P[n].ground;
    integrate();
    if(!morto)drive(DT);
    for(let k=0;k<3;k++){solveBones();collide();}
    detect(DT);
    {const tr=Math.abs(Math.atan2(P.neck.x-P.pelvis.x,P.pelvis.y-P.neck.y));
     if(tr>troncoMax)troncoMax=tr; if(tr>1.0)quedas++;}

    // registra decolagem e pouso do primeiro voo balístico
    const noChao=PES.some(f=>P[f].ground);
    if(decolagem===null && !noChao && elapsed>0.3) decolagem=P.pelvis.x;
    else if(decolagem!==null && pouso===null && noChao && P.pelvis.y<GROUND) pouso=P.pelvis.x;

    if(!morto && !done){
      const a=plano[i]; t+=DT;
      if(!ev.pouso)airLock+=DT;
      let ok=false;
      switch(a.ate_tipo){
        case 'passos':ok=ev.passo>=(a.ate_quantidade||1);break;
        case 'bracadas':ok=ev.bracada>=(a.ate_quantidade||1);break;
        case 'tempo':ok=t>=(a.ate_quantidade||1);break;
        case 'alvo':ok=inZone(a.ate_alvo);break;
        case 'imediato':ok=airLock>.18&&ev.pouso;break;
        case 'sempre':ok=false;break;
      }
      let prazo=TIMEOUT;
      if(a.ate_tipo==='alvo'&&ZONES[a.ate_alvo]){
        const d=Math.abs(ZONES[a.ate_alvo].x0-P.pelvis.x);
        const v=Math.max(30,(VEL_ESPERADA[a.verbo]||100)*(MULT_INT[a.intensidade]||.85));
        prazo=Math.min(18,Math.max(TIMEOUT,d/v*2.2));
      }
      const podeEstourar = a.ate_tipo!=='sempre' || i<plano.length-1;
      if(ok)finish('ok'); else if(podeEstourar && t>prazo)finish('timeout');
    }
    let esp=false;
    for(const n of NOMES){const ob=vaoEm(P[n].x); if(ob&&ob.espinhos&&P[n].y>GROUND+ALTURA_ESPINHO){esp=true;break;}}
    if(!morto && esp){
      morto=true;morteT=0; if(i<status.length)status[i]='morte';
    }
    if(morto){morteT+=DT; if(morteT>.9){verdict='morreu nos espinhos';break;}}
    const dePe=PES.some(f=>P[f].ground)&&P.neck.y<GROUND-25;
    const chegouNoChao=NOMES.some(n=>P[n].ground);
    if(!morto && inZone('chegada')&&chegouNoChao){verdict=dePe?'chegou':'chegou caído';break;}
    if(!morto && done && elapsed>.5){verdict=inZone('chegada')?(dePe?'chegou':'chegou caído'):'plano acabou fora da chegada';break;}
  }
  if(!verdict)verdict='travou (25s sem desfecho)';
  return {verdict,t:+elapsed.toFixed(2),status,dur,xIni,xFim,x:Math.round(P.pelvis.x),passos:ev.passo,totalPassos,troncoMax:+troncoMax.toFixed(2),pctCaido:+(quedas/(elapsed*60)).toFixed(2)};
}

module.exports={run,acao,setObstaculos,ZONES};
