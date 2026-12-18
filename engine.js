import {GROUND,START_X,attemptTimeLimit,validateLevel} from './levels.js';
import {createPlanTools,IMPULSIVOS,MULT_INT,GANHO_EQ,IMPULSO_V,TIMEOUT,VEL_ESPERADA,
 DURACAO_MINIMA,DURACAO_MINIMA_IMPULSO,PADRAO_CICLOS,PADRAO_VAGO_ALEATORIO} from './plan.js';
export const ENGINE_VERSION = '1';
export const DT = 1/60;
export const ALTURA_ESPINHO=46;
const RUN_STRIDE=21;
export const AVG_STEP_LENGTH=2*RUN_STRIDE;
export const TAU=Math.PI*2;
export const NOMES = ['head','neck','pelvis','elbowL','handL','elbowR','handR','kneeL','footL','kneeR','footR'];
export const OSSOS = [
  ['head','neck',15],['neck','pelvis',30],
  ['neck','elbowL',16],['elbowL','handL',16],
  ['neck','elbowR',16],['elbowR','handR',16],
  ['pelvis','kneeL',18],['kneeL','footL',18],
  ['pelvis','kneeR',18],['kneeR','footR',18],
];
export const PES = ['footL','footR'], MAOS = ['handL','handR'];


// DOM-free: the browser renderer and Node harness both advance this exact state.
export function createSimulation(level, plan=[]){
validateLevel(level);
const OBSTACULOS=structuredClone(level.obstaculos), ZONES=structuredClone(level.zones);
const {normalizePlan,descAte}=createPlanTools(Object.keys(ZONES));
const acceptedPlan=normalizePlan(plan);
const limiteTentativa=attemptTimeLimit(level);
const limiteDireita=level.limiteDireita ?? Infinity;
const totals={passos:0,bracadas:0,impulsos:0};
let elapsed=0, verdict='', running=acceptedPlan.length>0;
const GRAV = .44, DAMP = .994, ITER = 7;
const MAXV = 18, MAXCORR = 6;
const K_CAPTURA = 1.0;   // ganho do controle de equilibrio por colocacao de pe
let morto = false, morteT = 0;
let P = {}, C = [], trace = [];

function buildBody(){
  const base = {
    pelvis:[0,-36], neck:[0,-66], head:[0,-81],
    elbowL:[-11,-54], handL:[-16,-42], elbowR:[11,-54], handR:[16,-42],
    kneeL:[-4,-18], footL:[-4,0], kneeR:[4,-18], footR:[4,0]
  };
  P = {}; C = []; trace = [];
  for(const n of NOMES){
    const [dx,dy] = base[n];
    P[n] = {x:START_X+dx, y:GROUND+dy, px:START_X+dx, py:GROUND+dy, ground:false, wasGround:false, air:0};
  }
  for(const [a,b,l] of OSSOS) C.push({a:P[a], b:P[b], len:l});
}

// devolve o obstáculo em x, ou null. Substitui o antigo inPit booleano.
function tetoEm(x, y){
  for(const o of OBSTACULOS)
    if(o.tipo === 'teto' && x > o.x0 && x < o.x1 && y < GROUND - o.vao) return o;
  return null;
}
function vaoEm(x){
  for(const o of OBSTACULOS) if(o.tipo==='vao' && x > o.x0 && x < o.x1) return o;
  return null;
}
// encostou em espinho de qualquer vão?
function emEspinho(){
  for(const n of NOMES){
    const o = vaoEm(P[n].x);
    if(o && o.espinhos && P[n].y > GROUND + ALTURA_ESPINHO) return true;
  }
  return false;
}
function noFundoDeAlgumVao(){
  const o = vaoEm(P.pelvis.x);
  return !!o && P.pelvis.y >= o.fundo - 4;
}

// snapshot de contato: uma vez por frame, antes de qualquer colisão
function frameStart(){
  for(const n of NOMES) P[n].wasGround = P[n].ground;
}
function integrate(){
  for(const n of NOMES){
    const p = P[n];
    let vx = (p.x-p.px)*DAMP, vy = (p.y-p.py)*DAMP;
    const v = Math.hypot(vx,vy);
    if(v > MAXV){ vx = vx/v*MAXV; vy = vy/v*MAXV; }
    p.px = p.x; p.py = p.y;
    p.x += vx; p.y += vy + GRAV;
  }
}
function solveBones(){
  for(const c of C){
    const dx = c.b.x-c.a.x, dy = c.b.y-c.a.y;
    const d = Math.hypot(dx,dy) || 1e-6;
    let corr = (d-c.len)*0.5;
    if(corr >  MAXCORR) corr =  MAXCORR;
    if(corr < -MAXCORR) corr = -MAXCORR;
    const k = corr/d;
    c.a.x += dx*k; c.a.y += dy*k;
    c.b.x -= dx*k; c.b.y -= dy*k;
  }
}
function collide(){
  for(const n of NOMES){
    const p = P[n];
    p.ground = false;
    if(p.x < 20) p.x = 20;
    if(p.x > limiteDireita) p.x = p.px = limiteDireita;
    // bloco a meia altura: resolve pelo eixo de menor penetração. Pela lateral
    // ele é barrado; por baixo é empurrado para o vão.
    const tt = tetoEm(p.x, p.y);
    if(tt){
      const penY = (GROUND - tt.vao) - p.y, penL = p.x - tt.x0, penR = tt.x1 - p.x;
      if(penL < penY && penL < penR){ p.x = tt.x0; p.px = p.x; }
      else if(penR < penY){ p.x = tt.x1; p.px = p.x; }
      else { p.y = GROUND - tt.vao; if(p.py < p.y) p.py = p.y; }
    }
    if(p.y <= GROUND) continue;
    const o = vaoEm(p.x);
    if(o){
      // o vão tem paredes e piso: sem isso os ossos esticam e explodem
      // a parede absorve: sem zerar a velocidade horizontal o clamp bombeava energia
      if(p.x < o.x0+3){ p.x = o.x0+3; p.px = p.x; }
      if(p.x > o.x1-3){ p.x = o.x1-3; p.px = p.x; }
      if(p.y > o.fundo){ p.y = o.fundo; p.ground = true; }
    }else{
      p.y = GROUND;
      // o pé de balanço quase não agarra; sem isso os dois arrastam e ele tomba
      const pe  = (n==='footL'||n==='footR');
      const mao = (n==='handL'||n==='handR') && ctrl.verbo==='rastejar';
      const fr = (pe || mao) ? (swing[n] > 0 ? .08 : .62) : .35;
      p.px += (p.x-p.px)*fr;                    // atrito
      p.ground = true;
    }
  }
}

/* ============================================================
   6. POSE ALVO — o boneco tenta, a física atrapalha
   ============================================================ */

// uma única fonte de verdade da marcha: a velocidade sai daqui, não de um número solto
const GAIT = {
  correr:     {legLen:32, stride:RUN_STRIDE, lift:16, ang:.20,  armSw:15, cad:2.6},
  andar:      {legLen:34, stride:22, lift:17, ang:.07,  armSw:9,  cad:1.3},
  parar:      {legLen:34, stride:0,  lift:0,  ang:0,    armSw:3,  cad:0},
  agachar:    {legLen:19, stride:0,  lift:0,  ang:.16,  armSw:3,  cad:0},
  rastejar:   {legLen:30, stride:11, lift:3,  ang:1.32, armSw:16, cad:1.2},
  pular:      {legLen:36, stride:0,  lift:0,  ang:.10,  armSw:4,  cad:0},
  cambalhota: {legLen:16, stride:0,  lift:0,  ang:.10,  armSw:2,  cad:0},
};

function poseFor(verbo, phase, captura){
  // retorna alvos locais (pelvis na origem, +y para baixo)
  const t = {};
  const G0 = GAIT[verbo] || GAIT.parar;
  const {legLen, stride, lift, armSw} = G0;

  t.neck  = [0,-30];
  t.head  = [0,-45];

  // Rastejo ondula. Sem isso ele fica colado no chão e só desliza na horizontal.
  // Amplitude calibrada em 3/3/0.08: acima disso a onda briga com a propulsão
  // das mãos e a velocidade despenca de 145 para 25px/s.
  let ondaPernas = 0;
  if(verbo === 'rastejar'){
    const w = Math.sin(TAU*phase);
    t.neck = [0, -30 - 3*w];
    t.head = [0, -45 - 4.8*w];
    ondaPernas = -3*w;
  }

  const fase = [phase, (phase+.5)%1];
  ['L','R'].forEach((s,i)=>{
    // sw>0 = pé no ar. Precisa ser negativo de sin: o pé varre para FRENTE
    // quando cos sobe (f de .5 a 1), e é aí que ele tem que estar levantado.
    const f = fase[i], sw = -Math.sin(TAU*f);
    // o pé no ar se planta À FRENTE do corpo que está caindo. Sem este termo
    // não existe equilíbrio nenhum: qualquer inclinação cresce até ele virar.
    const fx = stride*Math.cos(TAU*f) + (sw>0 ? captura : 0);
    const fy = legLen - (sw>0 ? lift*sw : 0);
    t['foot'+s] = [fx, fy + ondaPernas*(i ? -1 : 1)];
    t['knee'+s] = [fx*0.5 + 5, fy*0.5 + ondaPernas*0.5*(i ? -1 : 1)];
    const hx = -armSw*Math.cos(TAU*f)*1.2;
    t['hand'+s] = [hx, verbo==='rastejar' ? -8 : -6];
    t['elbow'+s] = [hx*0.5, -20];
  });
  return {t, legLen};
}

const PESO = {footL:1.8, footR:1.8, kneeL:1.5, kneeR:1.5, neck:1.2, head:.9,
              handL:.5, handR:.5, elbowL:.6, elbowR:.6};

// useAng vem pronto de drive(): calculado UMA vez por frame, não por iteração
function applyPose(verbo, phase, poseGain, useAng, fullGain, captura){
  const {t, legLen} = poseFor(verbo, phase, captura||0);
  const liftAtual = (GAIT[verbo] || GAIT.parar).lift;
  const pel = P.pelvis;
  const cs = Math.cos(useAng), sn = Math.sin(useAng);

  for(const n in t){
    const [lx,ly] = t[n];
    const wx = pel.x + lx*cs - ly*sn;
    let   wy = pel.y + lx*sn + ly*cs;
    // rastejando, a mão do balanço tem que sair do chão para poder plantar de
    // novo à frente. Sem isso as duas arrastam e ele desliza rígido.
    if(verbo === 'rastejar' && (n === 'handL' || n === 'handR') && swing[n] > 0)
      wy = Math.min(wy, GROUND - LIFT_MAO*swing[n]);
    const p = P[n];
    const w = PESO[n] || 1;                     // pernas mandam mais que braços
    p.x += (wx-p.x)*poseGain*w;
    p.y += (wy-p.y)*poseGain*w;
  }
  // sustentação do quadril quando há pé no chão
  if((P.footL.ground || P.footR.ground) && verbo!=='rastejar'){
    const alvoY = GROUND - legLen;
    if(pel.y > alvoY) pel.y += (alvoY-pel.y)*fullGain*0.5;
  }
}

/* ============================================================
   7. CONTROLADOR
   ============================================================ */
const ctrl = {verbo:'parar', intensidade:'normal', equilibrio:'normal', phase:0};
// sin>0 = pé no ar (balanço); sin<=0 = pé plantado (apoio)
const swing = {footL:0, footR:0, handL:0, handR:0},
      swingPrev = {footL:0, footR:0, handL:0, handR:0};
const LIFT_MAO = 9;   // quanto a mão descola do chão no balanço do rastejo

function setAction(a){
  ctrl.verbo = a.verbo; ctrl.intensidade = a.intensidade; ctrl.equilibrio = a.equilibrio;
  // âncora fixada só quando houver apoio: marcada no ar, ela prendia o boneco
  // numa posição que ele nunca ocupou e a ação não segurava nada
  ctrl.ancora = null;
  ctrl.disparou = IMPULSIVOS.has(a.verbo) ? fireImpulse(a) : true;
}
function fireImpulse(a){
  const m = IMPULSO_V[a.intensidade] || 8.6;
  const grounded = PES.some(f=>P[f].ground) || P.pelvis.y > GROUND-40;
  if(!grounded) return false;   // não deu: tenta de novo no próximo frame
  if(a.verbo==='pular'){
    // 0.10 e não 0.22: o pulo preserva o momento da corrida com um empurrão
    // modesto. Em 0.22 ele quase dobrava a velocidade e vencia a fase sozinho.
    // DEFINE a velocidade vertical em vez de somar. Somando, um pulo disparado
    // durante a queda só cancelava a queda e não saía do chão — era o 2o pulo
    // de "pula, pula, pula" desaparecendo.
    for(const n of NOMES){ P[n].py = P[n].y + m; P[n].px -= m*0.10; }
    totals.impulsos++; return true;
  }else{
    let cx=0, cy=0;
    for(const n of NOMES){ cx+=P[n].x; cy+=P[n].y; }
    cx/=NOMES.length; cy/=NOMES.length;
    const w = m*0.019;                          // ~1 volta a cada 0,5s, não 5,6 voltas/s
    const avanco = a.ate_tipo==='alvo' ? m*0.28 : 0;
    for(const n of NOMES){
      const rx = P[n].x-cx, ry = P[n].y-cy;
      P[n].px -= avanco - ry*w;
      P[n].py = P[n].y + m*0.30 - (rx)*w;   // mesma correção: define, não soma
    }
    totals.impulsos++; return true;
  }
}

function drive(dt){
  const mult = MULT_INT[ctrl.intensidade] || .85;
  const gain = GANHO_EQ[ctrl.equilibrio] || .095;
  const G0   = GAIT[ctrl.verbo] || GAIT.parar;
  const cad  = G0.cad * mult;                    // intensidade acelera a cadência
  ctrl.phase = (ctrl.phase + cad*dt) % 1;
  swingPrev.footL = swing.footL; swingPrev.footR = swing.footR;
  swingPrev.handL = swing.handL; swingPrev.handR = swing.handR;
  swing.footL = -Math.sin(TAU*ctrl.phase);
  swing.footR = -Math.sin(TAU*((ctrl.phase+.5)%1));
  // no rastejo a propulsão é das mãos: elas precisam do mesmo ciclo dos pés,
  // em contrafase (braço direito avança com perna esquerda)
  swing.handL = swing.footR;
  swing.handR = swing.footL;

  // orientação desejada do tronco: uma vez por frame, com o ganho cheio.
  // descuidado deixa o alvo perto da moldura do corpo caído — ele não se levanta direito.
  const real = Math.atan2(P.neck.x-P.pelvis.x, P.pelvis.y-P.neck.y);
  const apoio = PES.some(f=>P[f].ground) || (ctrl.verbo==='rastejar' && MAOS.some(h=>P[h].ground));
  const noAr  = !PES.some(f=>P[f].ground) && !MAOS.some(h=>P[h].ground);

  // No ar ninguém dirige a própria marcha. A moldura acompanha o giro em vez de
  // brigar com ele: travá-la durante a cambalhota bombeava energia e o lançava.
  // Caído, ele SEMPRE tenta levantar. `equilibrio` governa quão bem ele se
  // segura em movimento, não se ele tenta ficar de pé. Sem piso de ganho,
  // `descuidado` deitado ficava deitado para sempre e a ação só estourava prazo.
  const caido = Math.abs(real) > 1.0 && !noAr;
  const gainEf = caido ? Math.max(gain, 0.08) : gain;

  let useAng, autoridade;
  if(noAr){
    useAng = real;
    autoridade = .18;
  }else{
    const lim = ctrl.verbo==='rastejar' ? [.6, 1.8] : [-.9, .9];
    // o tronco cabeceia junto com a braçada: é o que dá leitura de ondulação
    const alvoAng = G0.ang + (ctrl.verbo === 'rastejar'
                              ? 0.08*Math.sin(TAU*ctrl.phase) : 0);
    useAng = real + (alvoAng - real) * Math.min(1, gainEf*6);
    // trava dura: sem isso a moldura inverte quando ele cai e os alvos dos pés
    // vão parar atrás do corpo, o que faz o casamento de pose empurrá-lo para trás
    useAng = Math.max(lim[0], Math.min(lim[1], useAng));
    autoridade = 1;
  }

  // quanto mais inclinado, mais à frente o pé precisa aterrissar para segurar a queda
  const captura = Math.max(-60, Math.min(60, K_CAPTURA * real * G0.legLen));

  for(let k=0;k<ITER;k++){
    applyPose(ctrl.verbo, ctrl.phase, gainEf*1.6/ITER*autoridade, useAng, gainEf, captura);
    solveBones();
  }

  // velocidade sai da marcha: ~4 passadas de avanço por ciclo completo
  const alvoV = 4*G0.stride*cad/60 * (ctrl.verbo==='rastejar' ? .7 : 1);
  // embolado no chão ele se debate no lugar, não desliza para a frente
  const util  = ctrl.verbo==='rastejar' ? true : Math.abs(real) < 1.0;
  // Tração só no quadril, com ganho baixo. O governador no corpo inteiro dava
  // passada mais uniforme, mas junto com K_CAPTURA=2.0 deixava o boneco
  // agachado e a corrida perdia fluidez. Uniformidade não vale esse preço.
  // Tração no quadril. O governador no corpo inteiro travava o `correr maximo`,
  // que passa muito tempo fora da faixa de tração e não conseguia se recuperar.
  // `parar` e `agachar` precisam frear ativamente: sem isso ele desliza com a
  // inércia que trouxe e cai no buraco depois de receber ordem de parar.
  const freia = (ctrl.verbo === 'parar' || ctrl.verbo === 'agachar');
  // Frear não exige estar de pé nem com os pés no chão: qualquer contato basta,
  // e o tronco pode estar em qualquer ângulo. Exigir `util` fazia `agachar`
  // depois de um pouso ruim não ter autoridade e o boneco deslizar com a inércia.
  const apoioAmplo = NOMES.some(n => P[n].ground);
  if(freia){
    if(apoioAmplo){
      if(ctrl.ancora == null) ctrl.ancora = P.pelvis.x;
      const core = P.pelvis;
      const vx = core.x - core.px;
      core.px = core.x - (vx + (0 - vx)*0.30);
      for(const n of NOMES){ const v = P[n].x - P[n].px; P[n].px += v*0.30; }
    }
  }else if(alvoV>0 && apoio && util){
    const core = P.pelvis;
    const vx = core.x - core.px;
    core.px = core.x - (vx + (alvoV - vx)*0.09);
  }
  // Mandado para a frente, ele não pode ter deriva líquida para trás. Remove só
  // a componente negativa do corpo inteiro; o movimento relativo dos membros fica.
  if(alvoV>0 && apoio && !freia){
    let vm = 0;
    for(const n of NOMES) vm += P[n].x - P[n].px;
    vm /= NOMES.length;
    if(vm < 0) for(const n of NOMES) P[n].px += vm*0.30;
  }
  // `parar` é manter a posição, não só zerar a velocidade. Frear não basta: a
  // pose puxa o tronco para a vertical e arrasta o quadril para trás enquanto
  // isso acontece. Ancorar no x onde a ordem chegou derruba a deriva de 64 para 2px.
  if(freia && apoioAmplo && ctrl.ancora != null){
    const err = ctrl.ancora - P.pelvis.x;
    if(Math.abs(err) > 2) for(const n of NOMES){ P[n].x += err*0.08; P[n].px += err*0.08; }
  }
}

/* ============================================================
   8. EVENTOS
   ============================================================ */
const ev = {passo:0, bracada:0, pouso:false, queda:false};
let hudPassos = '0';
let stepLock = 0;

function detectEvents(dt){
  stepLock = Math.max(0, stepLock-dt);
  for(const n of NOMES) P[n].air = P[n].ground ? 0 : P[n].air + dt;
  const tronco = Math.abs(Math.atan2(P.neck.x-P.pelvis.x, P.pelvis.y-P.neck.y));
  const loco = ctrl.verbo==='correr' || ctrl.verbo==='andar';
  // Passada = a perna completar o balanço e plantar no ciclo, com o corpo de pé
  // e com apoio no chão. É o que o jogador vê contando as pernas. Contar contato
  // bruto depende de atrito e ruído, e diverge do que está na tela.
  // NÃO exigir pé no chão: quem corre fica no ar entre as passadas, e exigir
  // contato no instante da contagem derruba uma passada a cada arrancada.
  // Só descarta se ele estiver em voo longo, que não é passada nenhuma.
  const voando = PES.every(f => (P[f].air||0) > .35);
  if(loco && tronco < 1.0 && !voando){
    for(const f of PES){
      if(swingPrev[f] > 0 && swing[f] <= 0){ ev.passo++; totals.passos++; break; }
    }
  }
  if(ctrl.verbo==='rastejar'){
    for(const h of MAOS){
      if(swingPrev[h] > 0 && swing[h] <= 0){ ev.bracada++; totals.bracadas++; break; }
    }
  }
  // pousou = pé OU tronco no chão. Só com os pés, um boneco deitado de lado
  // nunca "pousa" e a ação impulsiva fica presa até estourar o prazo.
  ev.pouso = PES.some(f=>P[f].ground) || P.pelvis.ground || P.neck.ground;
  ev.queda = (P.neck.y > GROUND-16 || P.head.y > GROUND-14) && !vaoEm(P.neck.x);
}
function inZone(name){
  const z = ZONES[name]; if(!z) return false;
  if(z.aberta) return P.pelvis.x >= z.x0;
  return P.pelvis.x >= z.x0 && P.pelvis.x <= z.x1;
}

/* ============================================================
   9. EXECUTOR DE PLANO
   ============================================================ */
class Runner{
  constructor(plano){
    this.plano = plano; this.xIni=plano.map(()=>null); this.xFim=plano.map(()=>null); this.i = -1; this.t = 0;
    this.status = plano.map(()=> 'pendente');
    this.dur = plano.map(()=> null);
    this.done = false; this.airLock = 0;
    this.next();
  }
  next(){
    if(this.i >= 0) this.i++;
    else this.i = 0;
    this.t = 0; this.impulseT = 0; ev.passo = 0; ev.bracada = 0; this.airLock = 0;
    if(this.i >= this.plano.length){ this.done = true; return; }
    this.xIni[this.i]=P.pelvis.x;
    this.preencherVago();
    if(IMPULSIVOS.has(this.plano[this.i].verbo)) this.limite = this.prazo();
    setAction(this.plano[this.i]);
  }
  // Um prazo fixo não serve para pular (menos de 1s) e para atravessar a fase
  // andando devagar (14s). Alvo espacial ganha prazo proporcional à distância.
  prazo(){
    const a = this.plano[this.i];
    if(a.ate_tipo !== 'alvo') return TIMEOUT;
    if(a.verbo === 'parar' || a.verbo === 'agachar') return TIMEOUT;
    const z = ZONES[a.ate_alvo];
    if(!z) return TIMEOUT;
    const prazoEstendido = level.prazoTentativa != null && !IMPULSIVOS.has(a.verbo);
    const d = Math.abs(z.x0 - (prazoEstendido ? this.xIni[this.i] : P.pelvis.x));
    const v = Math.max(30, (VEL_ESPERADA[a.verbo]||100) * (MULT_INT[a.intensidade]||.85));
    return Math.min(prazoEstendido ? limiteTentativa : 18, Math.max(TIMEOUT, d/v * 2.2));
  }
  // preenche o que o jogador deixou em branco, e registra o que foi preenchido
  preencherVago(){
    const a = this.plano[this.i];
    if(!a || a.ate_tipo !== 'sempre' || IMPULSIVOS.has(a.verbo)) return;
    if(this.i === this.plano.length-1 && !level.tutorial) return;
    if(a.verbo === 'parar' || a.verbo === 'agachar'){
      a.ate_tipo = 'tempo'; a.ate_quantidade = 1.5;
    }else{
      a.ate_tipo = (a.verbo === 'rastejar') ? 'bracadas' : 'passos';
      a.ate_quantidade = PADRAO_VAGO_ALEATORIO
        ? 2 + Math.floor(Math.random()*5)
        : PADRAO_CICLOS;
    }
    a.preenchido = `não foi dito → ${descAte(a)}`;
  }

  finish(kind){
    if(this.i < this.status.length){
      const a = this.plano[this.i];
      this.xFim[this.i]=P.pelvis.x;
      this.status[this.i] = kind; this.dur[this.i] = this.t;
      // trava o mostrador no valor que disparou: senao o ultimo numero visivel e N-1
      if(a.ate_tipo === 'passos') hudPassos = `${kind==='ok' ? a.ate_quantidade : ev.passo}/${a.ate_quantidade}`;
    }
    this.next();
  }
  update(dt){
    if(this.done) return;
    const a = this.plano[this.i];
    this.t += dt;
    const impulsivo = IMPULSIVOS.has(a.verbo);
    let pousou = false;
    if(impulsivo){
      if(ctrl.disparou){
        this.impulseT += dt;
        const noChao = ev.pouso || (a.ate_tipo==='alvo' &&
          [...PES,'pelvis','neck'].some(n=>P[n].y===GROUND && !vaoEm(P[n].x)));
        if(!noChao) this.airLock += dt;
        pousou = this.airLock > .18 && noChao;
      }else{
        ctrl.disparou = fireImpulse(a);
      }
    }

    let ok = false;
    switch(a.ate_tipo){
      case 'passos':   ok = ev.passo    >= (a.ate_quantidade||1); break;
      case 'bracadas': ok = ev.bracada  >= (a.ate_quantidade||1); break;
      case 'tempo':    ok = this.t      >= (a.ate_quantidade||1); break;
      case 'alvo':
        ok = inZone(a.ate_alvo) && (!impulsivo || (this.impulseT > 0 &&
          (a.ate_alvo!=='chegada' || pousou || NOMES.some(n=>P[n].ground))));
        if(!ok && pousou && this.impulseT >= DURACAO_MINIMA_IMPULSO && this.t <= this.limite){
          ctrl.disparou = fireImpulse(a);
          this.impulseT = this.airLock = 0;
        }
        break;
      case 'imediato': ok = pousou; break;
      case 'sempre':   ok = false; break;
    }
    // Se a última ação manteve 'sempre', vale até o fim da fase.
    const podeEstourar = a.ate_tipo !== 'sempre' || this.i < this.plano.length-1;
    // piso de duração vale para TODAS as ações, não só as impulsivas
    const piso = impulsivo ? DURACAO_MINIMA_IMPULSO : DURACAO_MINIMA;
    if(ok && this.t >= piso) this.finish('ok');
    else if(podeEstourar && this.t > (impulsivo ? this.limite : this.prazo())) this.finish('timeout');
  }
}


buildBody();
const runner=acceptedPlan.length ? new Runner(structuredClone(acceptedPlan)) : null;
function step(){
  if(!running) return;
    const dt=DT;
    elapsed += dt;
    frameStart();
    integrate();
    if(!morto) drive(dt);                      // morto = ragdoll mole, sem músculo
    for(let k=0;k<3;k++){ solveBones(); collide(); }
    detectEvents(dt);
    if(!morto) runner.update(dt);

    // espinho é evento terminal do mundo, não divergência de plano
    if(!morto && emEspinho()){
      morto = true; morteT = 0;
      if(runner.i < runner.status.length) runner.status[runner.i] = 'morte';
    }
    if(morto){
      morteT += dt;
      if(morteT > .9){ running = false; verdict = 'morreu nos espinhos'; }
    }

    if(trace.length===0 || Math.hypot(P.pelvis.x-trace[trace.length-1][0], P.pelvis.y-trace[trace.length-1][1])>4)
      trace.push([P.pelvis.x, P.pelvis.y]);

    const dePe   = PES.some(f=>P[f].ground) && P.neck.y < GROUND-25;
    // chegar é chegar. Exigir estar de pé fazia o rastejo atravessar a chegada
    // sem vencer. Só o contato com o chão importa, para não vencer em pleno voo.
    const noChao = NOMES.some(n => P[n].ground);
    if(morto){ /* a morte já decide o desfecho */ }
    else if(inZone('chegada') && noChao){
      running=false; verdict = dePe ? 'chegou' : 'chegou caído';
    }
    else if(noFundoDeAlgumVao()){ running=false; verdict='caiu no buraco'; }
    else if(runner.done && elapsed>0.5){
      running=false;
      verdict = inZone('chegada') ? (dePe ? 'chegou' : 'chegou caído') : 'plano acabou fora da chegada';
    }

  if(running && elapsed>=limiteTentativa){running=false;verdict='tempo da tentativa esgotado';}
}
function state(){
 return {P,C,trace,ctrl,ev,runner,running,elapsed,verdict,morto,hudPassos,totals};
}
return {step,state,acceptedPlan,levelId:level.id,levelVersion:level.version};
}
