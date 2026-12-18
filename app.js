import {FASES,GROUND,START_X,FRAME_WIDTH,wordBudget,wordCount} from './levels.js';
import {createPlanTools,aplicarTeto,MAX_INPUT} from './plan.js';
import {createSimulation,ENGINE_VERSION,NOMES,OSSOS,PES,TAU,ALTURA_ESPINHO,AVG_STEP_LENGTH} from './engine.js';
import {createClock} from './clock.js';
const W=FRAME_WIDTH,H=680,S=2;
const $=id=>document.getElementById(id);
let faseAtual=0,OBSTACULOS=FASES[0].obstaculos,ZONES=FASES[0].zones,MANIFEST=Object.keys(ZONES),ORCAMENTO=wordBudget(FASES[0]);
let tentativa=0;
let planTools=createPlanTools(MANIFEST,FASES[0]);
let {acao,parse,parsePlano,normalizePlan,casarContagens,reconciliarPlano,expandirImpulsos,descAte,schemaFor,SYSTEM_BASE,daIA,
  parseVerboDesconhecido,inferirVerboDesconhecido}=planTools;
let ultimoErroModelo=null,ultimaLatencia=null,ultimoContexto=null,ultimaVoz=null;
const latencias=[];
let simulation=createSimulation(FASES[0]),P,C,trace,ctrl,ev,runner,running,elapsed,verdict,morto,hudPassos;
let blueprint=new URLSearchParams(location.search).get('mode')==='blueprint';
let lastPlanKey='';
const escapeHTML=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let modelStatus = 'checking', modelDetail = '', downloadEmCurso = false;
const MODEL_LABELS = {checking:'verificando…', available:'pronto', downloadable:'não baixado',
  downloading:'baixando…', unavailable:'indisponível neste dispositivo',
  missing:'API ausente', insecure:'exige HTTPS ou localhost', blocked:'bloqueado por permissão',
  error:'falha na verificação'};
function navegadorIA(){
  const ua = navigator.userAgent;
  const edge = ua.match(/Edg(?:A|iOS)?\/([\d.]+)/);
  const chrome = ua.match(/(?:Chrome|CriOS)\/([\d.]+)/);
  return edge ? {nome:'Edge', versao:edge[1], internals:'edge://on-device-internals'}
    : chrome ? {nome:'Chrome/Chromium', versao:chrome[1], internals:'chrome://on-device-internals'}
    : {nome:'Outro navegador', versao:'não identificada', internals:'consulte a documentação do navegador'};
}
function nomeModelo(){ return navegadorIA().nome === 'Edge' ? 'IA local do Edge' : 'IA local'; }
function modelAPI(){
  const api = self.LanguageModel;
  return api && typeof api.availability === 'function' && typeof api.create === 'function' ? api : null;
}
function criarModelo(options){
  const api = modelAPI();
  if(!api) throw new Error('A Prompt API não está disponível neste navegador. Use o modo determinístico e consulte Como jogar.');
  return api.create(options);
}
// availability() não deve deixar o jogo preso em “verificando” nem impedir o fallback.
async function disponibilidadeModelo(){
  const api = modelAPI();
  if(!api) return 'unavailable';
  let timer;
  try{
    return await Promise.race([api.availability(), new Promise((_, rejeitar) => {
      timer = setTimeout(() => rejeitar(new Error('O navegador não respondeu em 5s. Tente Verificar de novo.')), 5000);
    })]);
  }finally{ clearTimeout(timer); }
}
function pintaModelo(){
  const el = $('model'), bt = $('baixar');
  const rot = MODEL_LABELS[modelStatus] || 'indisponível';
  el.innerHTML = `modelo local <b>${rot}</b>`;
  el.title = modelDetail;
  bt.style.display = ['downloadable','downloading'].includes(modelStatus) ? '' : 'none';
  syncModal();
}
async function checkModel(){
  modelDetail = '';
  try{
    const policy = document.permissionsPolicy || document.featurePolicy;
    if(!self.isSecureContext){
      modelStatus = 'insecure';
      modelDetail = 'Abra o jogo por HTTPS ou localhost.';
    }else if(policy?.features?.().includes('language-model') && !policy.allowsFeature('language-model')){
      modelStatus = 'blocked';
      modelDetail = 'A política de permissões desta página bloqueia a IA local. Abra o jogo diretamente, fora do iframe.';
    }else if(!modelAPI()){
      modelStatus = 'missing';
      modelDetail = 'Sem a Prompt API, o jogo não pode baixar o modelo. Confira os requisitos do navegador.';
    }else{
      modelStatus = await disponibilidadeModelo();
      if(!['available','downloadable','downloading','unavailable'].includes(modelStatus)) throw new Error('Estado de disponibilidade não reconhecido.');
      if(modelStatus === 'unavailable') modelDetail = 'A API existe, mas o navegador não liberou o modelo. Confira requisitos, configurações e políticas; não é possível determinar a causa só pela API.';
    }
  }catch(e){ modelStatus = 'error'; modelDetail = String(e.message || e); }
  pintaModelo();
  return modelStatus;
}
// o download só dispara num create() com ativação do usuário — daí o botão
async function baixarModelo(){
  if(downloadEmCurso) return;
  $('modelNotice').textContent='';
  if(!modelAPI() || !['downloadable','downloading'].includes(modelStatus)){
    await checkModel();
    return;
  }
  downloadEmCurso = true;
  syncModal();
  let erro = '';
  try{
    const s = await criarModelo({
      monitor(m){ m.addEventListener('downloadprogress', e => {
        // Chrome informa 0..1; Edge também documenta loaded/total.
        const fracao = e.total > 0 ? e.loaded / e.total : e.loaded;
        const texto = `baixando ${Math.round(Math.max(0, Math.min(1, fracao || 0))*100)}%`;
        $('baixar').textContent = texto;
        $('baixar2').textContent = texto;
      }); }
    });
    s.destroy && s.destroy();
  }catch(e){ erro = 'Não foi possível preparar o modelo: ' + String(e.message || e); }
  finally{ downloadEmCurso = false; }
  await checkModel();
  if(erro){
    $('modelNotice').textContent='Não foi possível preparar a IA local. Você pode continuar jogando sem ela.';
    $('mout').style.display = '';
    $('mout').textContent = erro + '\nO jogo continua disponível sem IA.';
    $('backdrop').classList.add('on');
  }
}

// A sessão é reaproveitada. Criar uma por chamada recarrega o modelo na memória
// e era o custo dominante da latência.
let sessao = null, aquecendo = null, modelGeneration=0;
let requestId=0,compiling=false;
function invalidateCompilation(){
  requestId++; modelGeneration++;
  cancelarIA?.(); cancelarIA=null;
  try{sessao?.destroy();}catch(_){}
  sessao=null; aquecendo=null; compiling=false;
  $('cancelar').style.display='none';
  $('run').textContent='Executar';
  pintaPalavras();
}
function bounded(promise, signal, ms=15000){
  return new Promise((resolve,reject)=>{
    let settled=false;
    const finish=(fn,v)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);fn(v);};
    const abort=()=>finish(reject,signal.reason || new DOMException('Cancelado','AbortError'));
    const timer=setTimeout(()=>finish(reject,new Error('A IA excedeu o tempo de resposta')),ms);
    if(signal?.aborted) abort(); else signal?.addEventListener('abort',abort,{once:true});
    Promise.resolve(promise).then(v=>{if(settled){try{v?.destroy?.();}catch(_){}return;}finish(resolve,v);},e=>finish(reject,e));
  });
}
// Prefill do prompt de sistema custa 5s e vale uma vez por sessão. Disparar na
// carga da fase faz o jogador nunca pagar isso: a 1a frase cai de 13,8s p/ ~5,3s.
function pintaSessao(){
  const el = $('sessao');
  if(!el) return;
  const t = sessao ? 'sessão quente' : aquecendo ? 'aquecendo…' : 'sessão fria';
  el.textContent = t;
  el.className = 'conta blueprint-only' + (sessao ? ' ok' : '');
}
function preAquecer(){
  if(sessao || aquecendo) return aquecendo;
  const generation=modelGeneration;
  const warming=getSessao().catch(()=>{}).finally(()=>{
    if(generation===modelGeneration){aquecendo=null;pintaSessao();}
  });
  aquecendo=warming; pintaSessao(); return warming;
}
async function getSessao(signal){
  if(sessao) return sessao;
  const generation=modelGeneration;
  const created=await bounded(criarModelo({initialPrompts:[{role:'system',content:SYSTEM_BASE.replace('ALVOS',MANIFEST.join(' ou ')).replace('ALVO1',MANIFEST[0])}]}),signal);
  if(generation!==modelGeneration){created?.destroy?.();throw new DOMException('Fase alterada','AbortError');}
  if(sessao){created?.destroy?.();return sessao;}
  sessao=created;pintaSessao();return sessao;
}
async function isolatedSession(signal){
  const base=await getSessao(signal);
  if(base.clone) return bounded(base.clone({signal}),signal);
  // Older implementations cannot clone: consume and destroy the pristine base.
  sessao=null;pintaSessao();return base;
}

let cancelarIA = null;

// Mesma frase, plano igual: a 2a vez sai instantânea e sem custo. Cobre o
// jogador repetindo tentativa e as fases com cronômetro.
const cachePlano = new Map();
const chaveCache = frase => JSON.stringify([MANIFEST,!!$('usarSchema').checked,frase]);

async function compileWithModel(frase, base){
  const generation=modelGeneration;
  const ch = chaveCache(frase);
  if(cachePlano.has(ch)){
    ultimaLatencia = 0;
    const result=cachePlano.get(ch);
    return {...result,plano:result.plano.map(a=>({...a})),emCache:true};
  }
  const r = await compileWithModelReal(frase);
  if(generation!==modelGeneration) throw new DOMException('Cancelado','AbortError');
  if(!r) return null;
  try{
    if(r.verboDesconhecido){
      cachePlano.set(ch,r);
      return {...r,emCache:false};
    }
    const verbosBase=new Set(base.plano.map(a=>a.verbo));
    if(verbosBase.size && !r.plano.some(a=>verbosBase.has(a.verbo)))
      throw Error('a resposta da IA não corresponde aos movimentos da ordem');
    const accepted=normalizePlan(reconciliarPlano(r.plano,frase,base));
    cachePlano.set(ch,{plano:accepted.map(a=>({...a}))});
    return {plano:accepted,emCache:false};
  }catch(e){
    ultimoErroModelo=String(e.message||e);
    return null;
  }
}

async function compileWithModelReal(frase){
  if(!modelAPI()) return null;
  const t0=performance.now(), generation=modelGeneration;
  const aborter=new AbortController();
  cancelarIA=()=>aborter.abort(new DOMException('Cancelado','AbortError'));
  const deadline=setTimeout(()=>aborter.abort(new Error('A IA excedeu 20 segundos')),20000);
  let ses;
  try{
    if(await bounded(disponibilidadeModelo(),aborter.signal)!=='available') return null;
    ses=await isolatedSession(aborter.signal);
    const opts={signal:aborter.signal,...($('usarSchema').checked?{responseConstraint:schemaFor(MANIFEST)}:{})};
    const out=await bounded(ses.prompt(frase,opts),aborter.signal);
    if(generation!==modelGeneration) throw new DOMException('Fase alterada','AbortError');
    const verboDesconhecido=parseVerboDesconhecido(out);
    const arr=parsePlano(out);
    if(!verboDesconhecido && !arr?.length) throw Error('a resposta não continha um plano de ações válido');
    ultimoContexto={usado:ses.contextUsage,total:ses.contextWindow};
    return verboDesconhecido ? {plano:[],verboDesconhecido} : {plano:arr.map(daIA)};
  }catch(e){
    if(e.name==='AbortError') throw e;
    ultimoErroModelo=String(e.message||e).slice(0,160);
    return null;
  }finally{
    clearTimeout(deadline);
    try{ses?.destroy?.();}catch(_){}
    if(generation===modelGeneration){
      cancelarIA=null;ultimaLatencia=Math.round(performance.now()-t0);latencias.push(ultimaLatencia);pintaSessao();
    }
  }
}

async function compile(frase){
  if(typeof frase !== 'string' || frase.length>MAX_INPUT) throw Error('A ordem pode ter até 1000 caracteres');
  const base = parse(frase);
  const {plano, descartes} = base;
  ultimoErroModelo = null;
  const modo = document.querySelector('input[name=motor]:checked').value;
  if(modo === 'auto'){
    const via = await compileWithModel(frase,base);
    if(via) return {plano:via.plano, verboDesconhecido:via.verboDesconhecido, descartes,
      fonte:`${nomeModelo()} · ${via.emCache ? 'cache' : (ultimaLatencia/1000).toFixed(1)+'s'}${$('usarSchema').checked ? ' · schema' : ''} (chamada ${latencias.length})`};
  }
  if(plano.length) return {plano:normalizePlan(casarContagens(plano,frase,false)), descartes,
    fonte: modo === 'parser' ? 'determinístico (escolhido)'
         : ultimoErroModelo ? 'determinístico (IA falhou)'
         : 'determinístico (sem IA)'};
  return {plano:[], verboDesconhecido:inferirVerboDesconhecido(frase), descartes, fonte:'nenhuma'};
}


const cv = document.getElementById('cv'), g = cv.getContext('2d');
const css = getComputedStyle(document.body);
const col = n => css.getPropertyValue(n).trim();

const QUESTION_SKETCHES = [
  [[-5,-2],[-6,-8,1,-8],[7,-8,6,-2],[5,1,1,3],[-.5,4,0,6],[-.3,10,.4,10.6]],
  [[-5.8,-1],[-7,-7,0,-8.8],[6,-9,6.7,-3],[7,.5,2,2],[-1,3,-.5,5.4],[-.7,10.7,.1,10.1]],
  [[-4.7,-2.8],[-6,-8,1.9,-7.4],[7.4,-7,6,-1.2],[5.5,1.4,.8,3.4],[-1,4,-.4,6.2],[.2,9.7,.7,10.4]],
  [[-5.4,-1.9],[-6.8,-8.5,.5,-8.2],[6.9,-8,6.4,-2.5],[6.5,.5,2.5,2.4],[.2,3.3,.1,5.9],[-.2,10.5,.5,10.9]]
];

function drawQuestionMark(head, elapsedMs){
  const frame = Math.floor(Math.max(0,elapsedMs)/125);
  const [start,...strokes] = QUESTION_SKETCHES[frame%QUESTION_SKETCHES.length];
  const [x,y,endX,endY] = strokes.pop();
  g.save();
  g.translate(head.x/S+16,head.y/S-24);
  const size = frame===0 ? .68 : frame===1 ? 1.08 : 1;
  g.scale(size,size);
  g.strokeStyle = col('--ink');
  g.lineWidth = 1.65;
  g.beginPath();
  g.moveTo(...start);
  for(const stroke of strokes) g.quadraticCurveTo(...stroke);
  g.moveTo(x,y);
  g.lineTo(endX,endY);
  g.stroke();
  g.restore();
}

let camX = 0;
function draw(now){
  const {width,height} = cv.getBoundingClientRect();
  const sceneWidth = width || W;
  const aspect = sceneWidth/(height || H);
  const renderWidth = Math.max(W,Math.round(H*aspect));
  const renderHeight = Math.max(H,Math.round(W/aspect));
  if(cv.width !== renderWidth) cv.width = renderWidth;
  if(cv.height !== renderHeight) cv.height = renderHeight;
  g.setTransform(1,0,0,1,0,0);
  g.clearRect(0,0,renderWidth,renderHeight);
  g.scale(S,S);
  const w = renderWidth/S, h = renderHeight/S;
  // câmera só entra em ação se ele passar da borda: sem isso, qualquer excesso
  // vira tela vazia e não dá para ver o que aconteceu
  const fixa = FASES[faseAtual].cameraFixa;
  const alvoCam = fixa ? 0 : Math.max(0, P.pelvis.x/S - w*0.7);
  camX += (alvoCam - camX) * 0.12;
  const left = fixa ? (W-renderWidth)/(2*S) : camX;
  const right = left+w;
  g.translate(-left, 0);

  // papel milimetrado
  g.strokeStyle = col('--grid'); g.lineWidth = .5;
  g.beginPath();
  const x0g = Math.floor(left/20)*20;
  for(let x=x0g;x<=right;x+=20){ g.moveTo(x,0); g.lineTo(x,h); }
  for(let y=0;y<=h;y+=20){ g.moveTo(left,y); g.lineTo(right,y); }
  g.stroke();

  const G2 = GROUND/S;

  // zonas nomeadas
  const labelSize = blueprint ? 9 : Math.max(9, 11*renderWidth/sceneWidth/S);
  g.font = labelSize+'px "IBM Plex Mono", monospace';
  const tutorial = FASES[faseAtual].tutorial;
  if(tutorial){
    g.fillStyle = col('--trace');
    g.fillText('A', START_X/S, G2-60);
  }
  for(const n of Object.keys(ZONES)){
    const z = ZONES[n];
    g.fillStyle = col('--zone');
    g.fillRect(z.x0/S, G2-56, (z.x1-z.x0)/S, 56);
    g.fillStyle = col('--trace');
    const label = tutorial && n==='chegada' ? 'B · chegada' : n;
    const labelWidth = g.measureText(label)?.width || 0;
    g.fillText(label, Math.max(left+2, Math.min(z.x0/S+2, right-labelWidth-3)), G2-60);
  }

  // solo com o vão do buraco
  // solo em segmentos, um por trecho entre vãos
  const vaos = OBSTACULOS.filter(o=>o.tipo==='vao').slice().sort((a,b)=>a.x0-b.x0);
  g.strokeStyle = col('--rule'); g.lineWidth = 1.6;
  g.beginPath();
  let cur = Math.min(0,left);
  for(const o of vaos){ g.moveTo(cur, G2); g.lineTo(o.x0/S, G2); cur = o.x1/S; }
  g.moveTo(cur, G2); g.lineTo(right, G2);
  g.stroke();

  // paredes e espinhos de cada vão
  const hEsp = ALTURA_ESPINHO/S;
  for(const o of vaos){
    const a = o.x0/S, b = o.x1/S, f = o.fundo/S;
    g.strokeStyle = col('--alert'); g.lineWidth = 1;
    g.beginPath();
    g.moveTo(a, G2); g.lineTo(a, f);
    g.moveTo(b, G2); g.lineTo(b, f);
    g.stroke();
    if(o.espinhos){
      // os espinhos nascem no fundo e a PONTA fica exatamente na linha de morte
      // (GROUND + ALTURA_ESPINHO), então o desenho mostra o hitbox de verdade
      g.beginPath();
      for(let x=a+3; x<b-3; x+=14){
        const larg = Math.min(14, b-3-x);
        g.moveTo(x, f); g.lineTo(x+larg/2, G2+hEsp); g.lineTo(x+larg, f);
      }
      g.stroke();
    }
  }

  // blocos a meia altura
  for(const o of OBSTACULOS.filter(o => o.tipo === 'teto')){
    const a = o.x0/S, b = o.x1/S, base = (GROUND - o.vao)/S;
    g.fillStyle = col('--obstacle');
    g.fillRect(a, 0, b-a, base);
    g.strokeStyle = col('--rule'); g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(a, 0); g.lineTo(a, base); g.lineTo(b, base); g.lineTo(b, 0); g.stroke();
    g.strokeStyle = col('--rule'); g.lineWidth = .5; g.globalAlpha = .5;
    g.beginPath();
    for(let x = a-base; x < b; x += 7){ g.moveTo(x, base); g.lineTo(x + base, 0); }
    g.stroke(); g.globalAlpha = 1;
  }

  // Dois traços de lápis à mão livre, presos ao percurso (não ao frame).
  // A distância mantém o rabisco estável mesmo quando o boneco para.
  if(trace.length>1){
    const nib = blueprint ? 1 : Math.max(1, renderWidth/sceneWidth/S);
    g.save();
    g.strokeStyle = col('--trail');
    g.lineCap = 'round'; g.lineJoin = 'round';
    for(let pass=0;pass<2;pass++){
      g.lineWidth = nib*(pass ? .65 : 1.25);
      g.globalAlpha = pass ? .3 : .8;
      g.beginPath();
      g.moveTo(trace[0][0]/S, trace[0][1]/S);
      let distance = 0;
      for(let i=1;i<trace.length;i++){
        const dx = (trace[i][0]-trace[i-1][0])/S;
        const dy = (trace[i][1]-trace[i-1][1])/S;
        const length = Math.hypot(dx,dy);
        if(!length) continue;
        distance += length;
        const offset = Math.min(1,distance/8)*nib*(
          .7*Math.sin(distance/3.7+pass*2.1) +
          .35*Math.sin(distance/1.6+pass*4.3) + (pass ? .65 : 0));
        g.lineTo(trace[i][0]/S-dy/length*offset, trace[i][1]/S+dx/length*offset);
      }
      g.stroke();
    }
    g.restore();
  }

  // boneco
  g.strokeStyle = morto ? col('--alert') : col('--ink'); g.lineWidth = 2.6;
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  const shrug = duvida && Math.sin(Math.min(1,Math.max(0,(now-duvida.inicio)/420))*Math.PI/2);
  const joints = !duvida ? P : {...P,
    elbowL:{x:P.elbowL.x-9*shrug,y:P.elbowL.y-10*shrug},
    elbowR:{x:P.elbowR.x+9*shrug,y:P.elbowR.y-10*shrug},
    handL:{x:P.handL.x-17*shrug,y:P.handL.y-34*shrug},
    handR:{x:P.handR.x+17*shrug,y:P.handR.y-34*shrug}};
  for(const [a,b] of OSSOS){
    if(a==='head') continue;
    g.moveTo(joints[a].x/S, joints[a].y/S); g.lineTo(joints[b].x/S, joints[b].y/S);
  }
  g.stroke();
  g.beginPath();
  g.arc(P.head.x/S, P.head.y/S, 6.5, 0, TAU);
  g.fillStyle = morto ? col('--alert') : col('--ink'); g.fill();
  if(duvida) drawQuestionMark(P.head,now-duvida.inicio);

  // ele saiu por cima: marca onde está para não perdermos a leitura
  const py = P.pelvis.y/S, px = P.pelvis.x/S;
  if(py < 8){
    g.fillStyle = col('--alert');
    g.beginPath();
    g.moveTo(px-6, 11); g.lineTo(px+6, 11); g.lineTo(px, 2); g.closePath(); g.fill();
    g.font = '9px "IBM Plex Mono", monospace';
    g.fillText(Math.round(8-py)+'px acima', px+10, 11);
  }
}


const clock=createClock(()=>{simulation.step();syncState();});
document.addEventListener('visibilitychange',()=>clock.reset());
function tick(now){
  clock.advance(now,document.hidden);
  draw(now);
  const a=runner && !runner.done ? runner.plano[runner.i] : null;
  if(a?.ate_tipo==='passos') hudPassos=ev.passo+'/'+a.ate_quantidade;
  $('hPassos').textContent=hudPassos;
  $('hBracadas').textContent=ev.bracada;
  $('hT').textContent=elapsed.toFixed(1);
  $('hAcao').textContent=a ? a.verbo : runner ? 'plano concluído' : '—';
  $('hTentativa').textContent=tentativa;
  const chegada=ZONES.chegada;
  const chegou=verdict.startsWith('chegou');
  $('hFaltam').textContent=verdict && !compiling && chegada
    ? chegou ? 0 : Math.ceil(Math.max(0,chegada.x0-P.pelvis.x)/AVG_STEP_LENGTH)
    : '—';
  const status = $('hVerdict');
  const mensagem = compiling ? 'Interpretando sua ordem…'
    : erroOrdem || verdict || (running ? 'O boneco está tentando…'
      : duvida || FASES[faseAtual].tutorial ? '' : 'Escreva sua ordem e veja o que acontece.');
  if(status.textContent !== mensagem || anunciarErroOrdem){
    status.textContent=mensagem;
    status.title=mensagem;
    anunciarErroOrdem=false;
  }
  status.className='verdict '+(compiling ? '' : erroOrdem ? 'lose' : chegou ? 'win' : verdict ? 'lose' : '');
  renderPlan();
  requestAnimationFrame(tick);
}
let lastDescartes = [], lastFonte = '—', lastFrase = '';
let duvida = null;
let erroOrdem = '';
let anunciarErroOrdem = false;

// A mesma ação aceita pelo motor, sem a notação de diagnóstico.
function playerAction(a){
  const verbo = a.verbo==='cambalhota' ? (a.ate_tipo==='alvo' ? 'Dar cambalhotas' : 'Dar uma cambalhota')
    : a.verbo[0].toUpperCase()+a.verbo.slice(1);
  const intensidade = {fraco:'de leve', forte:'com força', maximo:'com força máxima'}[a.intensidade] || '';
  const quantidade = Number(a.ate_quantidade).toLocaleString('pt-BR');
  let condicao = '';
  switch(a.ate_tipo){
    case 'passos': condicao = 'por '+quantidade+(a.ate_quantidade===1 ? ' passo' : ' passos'); break;
    case 'bracadas': condicao = 'por '+quantidade+(a.ate_quantidade===1 ? ' braçada' : ' braçadas'); break;
    case 'tempo': condicao = 'por '+quantidade+(a.ate_quantidade===1 ? ' segundo' : ' segundos'); break;
    case 'alvo': condicao = 'até “'+a.ate_alvo+'”'; break;
    // O motor ainda pode preencher movimentos vagos quando entrarem em execução.
    case 'sempre': break;
  }
  const equilibrio = {firme:'com cuidado', descuidado:'sem cuidado'}[a.equilibrio] || '';
  return [verbo,intensidade,condicao,equilibrio].filter(Boolean).join(' ');
}

function renderPlan(){
  const ol = $('plan');
  if(duvida){
    const key=JSON.stringify([duvida.verbo,lastFonte]);
    if(key===lastPlanKey) return;
    lastPlanKey=key;
    ol.innerHTML='<li><span class="n">—</span><span class="body">'+
      (duvida.verbo ? '<s>'+escapeHTML(duvida.verbo)+'</s> ' : '')+'?</span></li>';
    $('src').textContent=lastFonte;
    $('erro').textContent='';
    $('discard').textContent='';
    return;
  }
  if(!runner) lastPlanKey='';
  if(!runner || !runner.plano.length){
    const empty = FASES[faseAtual].tutorial && !blueprint ? 'Nenhum plano ainda.' : 'Nenhum plano ainda. Escreva uma instrução e execute.';
    ol.innerHTML = '<li class="empty" style="display:block">'+empty+'</li>';
    $('src').textContent='—';
    $('erro').textContent='';
    $('discard').textContent='';
    return;
  }
  const key=JSON.stringify([blueprint,running,verdict,runner.i,runner.status,runner.plano,lastFonte,ultimoErroModelo,lastDescartes]);
  if(key===lastPlanKey) return;
  lastPlanKey=key;
  ol.innerHTML = runner.plano.map((a,i)=>{
    const st = runner.status[i];
    const atual = i===runner.i && !runner.done;
    const cls = [atual && running ? 'active' : '', st==='ok'||st==='timeout' ? 'done' : '', st==='timeout' ? 'timeout' : ''].join(' ');
    if(!blueprint){
      const estado = st==='ok' ? 'Feito' : st==='timeout' ? 'Não completou' : st==='morte' ? 'Interrompido'
        : atual ? (running ? 'Agora' : verdict.startsWith('chegou') ? 'Chegou' : verdict ? 'Interrompido' : '') : '';
      return '<li class="'+cls+'"><span class="n">'+(i+1)+'</span><span class="body">'+escapeHTML(playerAction(a))+
        '</span><span class="st">'+estado+'</span></li>';
    }
    const pedido = a.equilibrio;
    const forcado = aplicarTeto(a.intensidade,'firme') !== 'firme' && a.intensidade==='maximo';
    const notas = [a.corrigida && `<span style="color:var(--alert)">↳ ${escapeHTML(a.corrigida)}</span>`,
                   a.preenchido && `<span style="color:var(--muted)">↳ ${escapeHTML(a.preenchido)}</span>`]
                  .filter(Boolean).join('<br>');
    const motivo = notas ? `<div style="grid-column:2/4;font-size:11px;padding-top:3px">${notas}</div>` : '';
    return `<li class="${cls}">
      <span class="n">${i+1}</span>
      <span class="body">${a.verbo} <span class="dim">·</span> ${a.intensidade} <span class="dim">·</span> <span class="${forcado?'forced':''}">${pedido}${forcado?' (teto)':''}</span> <span class="dim">·</span> ${descAte(a)}</span>
      <span class="st">${a.corrigida ? '<span style="color:var(--alert)">corrigida</span> ' : ''}${st==='timeout' ? 'timeout' : st==='ok' ? 'ok' : ''}</span>
      ${motivo}
    </li>`;
  }).join('');
  $('src').textContent = lastFonte;
  $('erro').innerHTML = ultimoErroModelo
    ? `A IA não respondeu, então o plano abaixo veio do parser. Erro: <code>${escapeHTML(ultimoErroModelo)}</code>`
    : '';
  $('discard').innerHTML = lastDescartes.length
    ? 'Descartado pelo compilador: ' + lastDescartes.map(d=>`<code>${escapeHTML(d)}</code>`).join(' ')
    : '';
}

function carregarFase(i){
  if(i!==faseAtual) tentativa=0;
  faseAtual = i;
  const fase = FASES[i];
  OBSTACULOS = fase.obstaculos;
  ZONES      = fase.zones;
  MANIFEST   = Object.keys(ZONES);
  $('levelManifest').textContent=JSON.stringify(MANIFEST);
  ORCAMENTO  = wordBudget(fase);
  document.body.dataset.tutorial=String(Boolean(fase.tutorial));
  $('levelGoal').textContent=fase.nome + (fase.tutorial ? '' : ' · Chegue ao outro lado sem cair nos espinhos.');
  cv.setAttribute('aria-label',fase.tutorial ? fase.nome + ': percurso do ponto A ao ponto B' :
    'Cena de One Prompt Man: evite os espinhos e chegue ao outro lado');
  cachePlano.clear();          // manifesto mudou: plano velho não vale mais
  invalidateCompilation();
  planTools=createPlanTools(MANIFEST,fase);
  ({acao,parse,parsePlano,normalizePlan,casarContagens,reconciliarPlano,expandirImpulsos,descAte,schemaFor,SYSTEM_BASE,daIA,
    parseVerboDesconhecido,inferirVerboDesconhecido}=planTools);
  runner = null; lastFonte = '—'; lastDescartes = [];
  resetLevel();
  renderPlan();
  pintaPalavras();
  if(modelStatus === 'available') preAquecer();
}

function syncState(){ ({P,C,trace,ctrl,ev,runner,running,elapsed,verdict,morto,hudPassos}=simulation.state()); }
function resetLevel(plan=[],frase='',verboDesconhecido){
  erroOrdem='';
  anunciarErroOrdem=false;
  lastFrase=frase;
  duvida=verboDesconhecido === undefined ? null : {verbo:verboDesconhecido,inicio:performance.now()};
  $('unknownVerbStatus').textContent=duvida
    ? (duvida.verbo ? `Ele não conhece o verbo ${duvida.verbo}.` : 'Ele não reconheceu um verbo na ordem.')
    : '';
  simulation=createSimulation(FASES[faseAtual],plan); syncState(); camX=0; clock.reset();
}

$('run').addEventListener('click',async()=>{
  const frase=$('frase').value.trim();
  if(compiling || !frase || !pintaPalavras()) return;
  tentativa++;
  erroOrdem='';
  anunciarErroOrdem=false;
  const id=++requestId,level=faseAtual;
  compiling=true;$('run').disabled=true;$('run').textContent='Interpretando…';
  $('cancelar').style.display='';
  $('unknownVerbStatus').textContent='';
  try{
    const result=await compile(frase);
    if(id!==requestId || level!==faseAtual) return;
    lastDescartes=result.descartes;lastFonte=result.fonte;
    resetLevel(result.plano,frase,result.verboDesconhecido);
    renderPlan();
  }catch(e){
    if(id===requestId && e.name!=='AbortError'){
      erroOrdem=String(e.message||e);
      anunciarErroOrdem=true;
    }
  }finally{
    if(id===requestId){compiling=false;$('cancelar').style.display='none';$('run').textContent='Executar';pintaPalavras();}
  }
});
$('baixar').addEventListener('click', baixarModelo);
document.querySelectorAll('input[name=motor]').forEach(r =>
  r.addEventListener('change', () => { if($('frase').value.trim()) $('run').click(); }));
$('ajuda').addEventListener('click', () => { $('backdrop').classList.add('on'); syncModal(); });
$('mfechar').addEventListener('click', () => $('backdrop').classList.remove('on'));
$('backdrop').addEventListener('click', e => { if(e.target === $('backdrop')) $('backdrop').classList.remove('on'); });
$('mrever').addEventListener('click', async () => { await checkModel(); syncModal(); if(blueprint) await $('mdiag').click(); });
$('baixar2').addEventListener('click', baixarModelo);
$('limparDados').addEventListener('click', () => {
  if(downloadEmCurso || $('mbench').disabled ||
    !window.confirm('Apagar o cache de planos do jogo e encerrar a sessão da IA local?')) return;
  invalidateCompilation();
  cachePlano.clear();
  pintaSessao();
  $('limparStatus').textContent = 'Pronto: cache do jogo apagado.';
});
$('mbench').addEventListener('click', async () => {
  const out = $('bench'); out.style.display = '';
  if(await checkModel() !== 'available'){
    out.textContent = (modelDetail || MODEL_LABELS[modelStatus]) + '\nA medição só funciona com o modelo pronto.';
    return;
  }
  const b = $('mbench'); b.disabled = true; b.textContent = 'medindo…';
  $('limparDados').disabled = true;
  const L = ['medindo — cada linha é uma chamada real à IA local', ''];
  const pinta = () => out.textContent = L.join('\n');
  const FRASE = 'corre 8 passos, pula e continua correndo até o final';

  // prazo por chamada: uma medição travada não pode segurar as outras
  const cron = async (rot, fn, prazoMs = 60000) => {
    const t = performance.now();
    L.push(rot.padEnd(38) + '…'); pinta();
    let r;
    try{
      r = await Promise.race([fn(), new Promise((_, rej) =>
        setTimeout(() => rej(new Error('sem resposta em ' + prazoMs/1000 + 's')), prazoMs))]);
      L[L.length-1] = rot.padEnd(38) + ((performance.now()-t)/1000).toFixed(1) + 's   '
                    + String(r).replace(/\n/g,' / ').slice(0,44);
    }catch(e){
      L[L.length-1] = rot.padEnd(38) + 'ABORTOU  ' + String(e.message||e).slice(0,44);
    }
    pinta();
  };

  let s1 = null, s2 = null;
  await cron('1. criar sessão vazia',            async () => { s1 = await criarModelo(); return 'ok'; });
  await cron('2. saída curta, sem system',       async () => (await s1.prompt('Diga apenas: ok')));
  await cron('3. idem, 2a vez',                  async () => (await s1.prompt('Diga apenas: ok')));
  const sysResolvido = SYSTEM_BASE.replace('ALVOS', MANIFEST.join(' ou ')).replace('ALVO1', MANIFEST[0]);
  await cron('4. criar sessão COM o system',     async () => { s2 = await criarModelo({initialPrompts:[{role:'system',content:sysResolvido}]}); return 'ok'; });
  await cron('5. saída curta, COM system',       async () => s2 ? (await s2.prompt('Diga apenas: ok')) : 'sessão não criada');
  await cron('6. frase real, formato compacto',  async () => s2 ? (await s2.prompt(FRASE)) : 'sessão não criada');
  await cron('7. mesma frase, 2a vez',           async () => s2 ? (await s2.prompt(FRASE)) : 'sessão não criada');
  await cron('8. frase real COM responseConstraint', async () =>
      s2 ? (await s2.prompt(FRASE, {responseConstraint: schemaFor(MANIFEST)})) : 'sessão não criada', 45000);
  try{ s1 && s1.destroy && s1.destroy(); s2 && s2.destroy && s2.destroy(); }catch(e){}

  L.push('');
  L.push('Leitura:');
  L.push('  2 vs 5  -> custo do prompt de sistema por chamada');
  L.push('  4       -> custo de prefill na criação da sessão');
  L.push('  5 vs 6  -> custo de gerar a saída (é o que encurtar o formato ataca)');
  L.push('  6 vs 7  -> aquecimento');
  L.push('  7 vs 8  -> custo do responseConstraint');
  pinta();
  b.disabled = false; b.textContent = 'Medir latência';
  $('limparDados').disabled = downloadEmCurso;
});
$('mdiag').addEventListener('click', async () => {
  const out = $('mout'); out.style.display = '';
  out.textContent = 'Verificando a IA local…';
  await checkModel();
  const L = [];
  const nav = navegadorIA();
  L.push('navegador         : ' + nav.nome + ' ' + nav.versao);
  L.push('user agent        : ' + navigator.userAgent);
  L.push('plataforma        : ' + (navigator.userAgentData?.platform || navigator.platform || 'não informada'));
  L.push('origem            : ' + location.origin);
  L.push('contexto seguro   : ' + (self.isSecureContext ? 'sim' : 'NÃO — use HTTPS ou localhost'));
  L.push('dentro de iframe  : ' + (window.self !== window.top ? 'SIM — pode bloquear a API' : 'não'));
  const tem = !!modelAPI();
  L.push('LanguageModel     : ' + (tem ? 'existe' : 'AUSENTE'));
  L.push('estado            : ' + MODEL_LABELS[modelStatus]);
  if(modelDetail) L.push('detalhe           : ' + modelDetail);
  if(tem){
    L.push('availability()    : ' + modelStatus);
    if(['downloadable','downloading'].includes(modelStatus)) L.push('                    -> clique em "Baixar modelo" ou acompanhe o download');
    // Diagnosticar é passivo: nunca cria sessão nem inicia downloads.
    if(sessao){
      const ses = sessao;
      L.push('contextWindow     : ' + (ses.contextWindow ?? 'não exposto') + ' tokens');
      L.push('contextUsage      : ' + (ses.contextUsage ?? 'não exposto') + ' tokens já ocupados');
    }
  }
  L.push('');
  L.push('O jogo continua disponível pelo compilador determinístico.');
  L.push('Estados e registros do modelo: ' + nav.internals);
  L.push('Canal, políticas e requisitos do dispositivo não podem ser confirmados só pelo site.');
  out.textContent = L.join('\n');
});

function syncModal(){
  $('limparDados').disabled = downloadEmCurso || $('mbench').disabled;
  const rot = MODEL_LABELS[modelStatus] || 'indisponível';
  const detalhe = !blueprint && modelStatus==='error'
    ? 'Não foi possível verificar a IA local. Você pode continuar jogando sem ela.' : modelDetail;
  $('mestado').textContent = 'estado: ' + rot;
  $('mdica').textContent = detalhe || (modelStatus === 'available'
    ? ''
    : modelStatus === 'checking' ? 'Verificando a IA local…'
    : 'A API está disponível. Clique no botão para baixar ou acompanhar o download do modelo.');
  for(const id of ['baixar','baixar2']){
    const b = $(id);
    b.disabled = downloadEmCurso || !modelAPI() || !['downloadable','downloading'].includes(modelStatus);
    b.textContent = downloadEmCurso ? 'baixando…' : modelStatus === 'available' ? 'Modelo pronto'
      : modelStatus === 'downloading' ? 'Acompanhar download' : 'Baixar modelo';
    b.title = b.disabled && !downloadEmCurso ? (detalhe || rot) : '';
  }
}
// conta só palavras de verdade, não espaços nem pontuação solta
const contaPalavras = wordCount;
function pintaPalavras(){
  const n = contaPalavras($('frase').value);
  const el = $('contaPal');
  el.textContent = n + '/' + ORCAMENTO;
  const estourou = n > ORCAMENTO;
  el.className = 'palavras' + (estourou ? ' estourou' : n > ORCAMENTO*0.8 ? ' apertado' : '');
  $('frase').classList.toggle('estourou', estourou);
  $('run').disabled = compiling || estourou || n === 0;
  return !estourou;
}
$('frase').addEventListener('input', pintaPalavras);
FASES.forEach((f,i) => {
  const o = document.createElement('option');
  o.value = i; o.textContent = f.nome;
  $('fase').appendChild(o);
});
$('fase').addEventListener('change', e => carregarFase(+e.target.value));
const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, ouvindo = false, modoVoz = null;
let downloadVozEmCurso = false;

const LANGS = ['pt-BR', 'pt-PT', 'pt'];

async function sondarVoz(){
  if(!Rec) return null;
  if(!Rec.available) return {lang:'pt-BR', local:false, estado:'sem sondagem'};
  for(const lang of LANGS){
    try{
      const local = await Rec.available({langs:[lang], processLocally:true});
      if(local === 'available') return {lang, local:true, estado:'no dispositivo'};
      if(local === 'downloadable' || local === 'downloading')
        return {lang, local:true, estado:local, precisaBaixar:true};
    }catch(e){}
    try{
      const nuvem = await Rec.available({langs:[lang], processLocally:false});
      if(nuvem === 'available') return {lang, local:false, estado:'na nuvem'};
    }catch(e){}
  }
  return null;
}

async function baixarPacoteVoz(lang){
  if(downloadVozEmCurso) return false;
  if(!Rec || typeof Rec.install !== 'function'){
    $('voz').textContent = 'Este navegador não oferece instalação de pacotes de voz.';
    return false;
  }
  downloadVozEmCurso = true;
  $('falar').disabled = true;
  $('falar').textContent = 'Instalando voz…';
  $('voz').textContent = 'Baixando/instalando pacote de voz de ' + lang + '…';
  $('vozDownload').hidden = false;
  const inicio = Date.now();
  const atualizarTempo = () => {
    const segundos = Math.floor((Date.now() - inicio) / 1000);
    const tempo = segundos < 60 ? segundos + 's'
      : Math.floor(segundos / 60) + 'min ' + segundos % 60 + 's';
    $('vozTempo').textContent = 'Tempo decorrido: ' + tempo;
  };
  atualizarTempo();
  // SpeechRecognition.install() não fornece bytes nem eventos de progresso.
  // Sem value, o <progress> é indeterminado: não inventamos uma porcentagem.
  const timer = setInterval(atualizarTempo, 1000);
  try{
    const ok = await Rec.install({langs:[lang], processLocally:true});
    modoVoz = ok ? {lang, local:true, estado:'no dispositivo'} : null;
    $('voz').textContent = ok ? 'Pacote de voz instalado.' : 'O navegador não instalou o pacote de voz. Tente novamente.';
    return !!ok;
  }catch(e){
    modoVoz = null;
    $('voz').textContent = 'Download de voz falhou: ' + String(e.message||e).slice(0,80);
    return false;
  }finally{
    clearInterval(timer);
    $('vozDownload').hidden = true;
    $('falar').disabled = false;
    $('falar').textContent = 'Falar';
    downloadVozEmCurso = false;
  }
}

async function iniciarVoz(){
  if(downloadVozEmCurso) return;
  if(!Rec){ $('voz').innerHTML = 'reconhecimento de voz indisponível neste navegador'; return; }
  if(ouvindo){ rec.stop(); return; }

  if(!modoVoz) modoVoz = await sondarVoz();
  if(!modoVoz){
    $('voz').innerHTML = 'nenhum idioma português disponível para reconhecimento';
    return;
  }
  if(modoVoz.precisaBaixar){
    if(await baixarPacoteVoz(modoVoz.lang))
      $('voz').textContent = 'Pacote de voz instalado. Clique em Falar quando quiser começar.';
    return;
  }

  rec = new Rec();
  rec.lang = modoVoz.lang;
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 3;
  if(modoVoz.local){ try{ rec.processLocally = true; }catch(e){} }

  let base = '', melhorConf = null, alternativas = [];

  rec.onstart = () => {
    ouvindo = true;
    $('falar').classList.add('ouvindo');
    $('falar').textContent = 'Ouvindo…';
    $('voz').textContent = 'Fale a instrução · ' + modoVoz.lang + ' · ' + modoVoz.estado;
    base = '';
  };

  rec.onresult = e => {
    let parcial = '';
    for(let i = e.resultIndex; i < e.results.length; i++){
      const r = e.results[i];
      if(r.isFinal){
        base += r[0].transcript;
        melhorConf = r[0].confidence;
        alternativas = [...r].slice(1).map(a => a.transcript.trim()).filter(Boolean);
      }else parcial += r[0].transcript;
    }
    $('frase').value = (base + parcial).trim();
    pintaPalavras();
  };

  rec.onerror = e => {
    const dica = {
      'language-not-supported': ' — o pacote desse idioma não está instalado',
      'not-allowed': ' — permissão de microfone negada',
      'service-not-allowed': ' — reconhecimento bloqueado nesta origem; sirva por http://localhost',
      'no-speech': ' — não ouvi nada',
      'network': ' — sem rede e sem pacote local'
    }[e.error] || '';
    $('voz').textContent = 'Erro: ' + e.error + dica;
    modoVoz = null;
  };

  rec.onend = () => {
    ouvindo = false;
    $('falar').classList.remove('ouvindo');
    $('falar').textContent = 'Falar';
    if(!base) return;
    const n = contaPalavras($('frase').value);
    const partes = [rec.lang + ' · ' + (rec.processLocally ? 'no dispositivo' : 'serviço do navegador')];
    if(melhorConf != null) partes.push('confiança ' + Math.round(melhorConf*100) + '%');
    partes.push(n + '/' + ORCAMENTO + ' palavras');
    if(alternativas.length) partes.push('ouviu também: ' + alternativas.join(' / '));
    $('voz').textContent = partes.join(' · ');
    ultimaVoz = {lang: rec.lang, local: !!rec.processLocally,
                 confianca: melhorConf, alternativas, texto: $('frase').value};
  };

  try{ rec.start(); }catch(e){ $('voz').textContent = 'não foi possível iniciar: ' + e.message; }
}

$('falar').addEventListener('click', iniciarVoz);
$('cancelar').addEventListener('click', invalidateCompilation);
$('reset').addEventListener('click', () => { invalidateCompilation(); resetLevel(); renderPlan(); });
document.querySelectorAll('.preset').forEach(b =>
  b.addEventListener('click', () => {
    $('frase').value = b.dataset.t;
    if(pintaPalavras()) $('run').click();
  }));

function snapshot(){
  const passo = Math.max(1, Math.ceil(trace.length/40));
  return {
    build: 81,
    replay: {engineVersion:ENGINE_VERSION, levelId:FASES[faseAtual].id, levelVersion:FASES[faseAtual].version, plan:simulation.acceptedPlan},
    frase: lastFrase,
    verboDesconhecido: duvida?.verbo,
    fonte: lastFonte,
    palavras: contaPalavras(lastFrase) + '/' + ORCAMENTO,
    orcamento: {fase: FASES[faseAtual].nome, folga: FASES[faseAtual].folga,
                obstaculos: OBSTACULOS.length, teto: ORCAMENTO},
    schemaForcado: $('usarSchema').checked,
    latenciaMs: ultimaLatencia,
    sessaoQuente: !!sessao,
    latenciasMs: latencias.slice(),
    contexto: ultimoContexto,
    voz: ultimaVoz,
    erroModelo: ultimoErroModelo,
    modelo: modelStatus,
    descartado: lastDescartes,
    veredito: verdict || (morto ? 'morrendo' : running ? 'em execução' : 'parado'),
    t: +elapsed.toFixed(2),
    eventos: {passos: ev.passo, bracadas: ev.bracada},
    plano: runner ? runner.plano.map((a,i)=>({
      verbo:a.verbo, intensidade:a.intensidade, equilibrio:a.equilibrio,
      ate: descAte(a),
      corrigida: a.corrigida || undefined,
      preenchido: a.preenchido || undefined,
      status: runner.status[i],
      dur: runner.dur[i]!=null ? +runner.dur[i].toFixed(2) : null
    })) : [],
    corpo: {
      pelvis:[Math.round(P.pelvis.x), Math.round(P.pelvis.y)],
      neck:  [Math.round(P.neck.x),   Math.round(P.neck.y)],
      pesNoChao: PES.filter(f=>P[f].ground),
      anguloTronco: +Math.atan2(P.neck.x-P.pelvis.x, P.pelvis.y-P.neck.y).toFixed(2)
    },
    rastro: trace.filter((_,i)=> i % passo === 0).map(p=>[Math.round(p[0]), Math.round(p[1])])
  };
}
$('diag').addEventListener('click', () => {
  const txt = JSON.stringify(snapshot(), null, 1);
  const ta = document.createElement('textarea');
  ta.value = txt;
  ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try{ ok = document.execCommand('copy'); }catch(e){}
  document.body.removeChild(ta);
  if(!ok && navigator.clipboard) navigator.clipboard.writeText(txt).then(()=>{ok=true;}).catch(()=>{});
  console.log(txt);
  const b = $('diag');
  b.textContent = ok ? 'Copiado' : 'Veja o console';
  setTimeout(()=> b.textContent = 'Copiar diagnóstico', 1600);
});


function setView(){
  document.body.dataset.mode=blueprint?'blueprint':'player';
  $('viewMode').textContent=blueprint?'Modo jogador':'Modo blueprint';
  $('viewMode').setAttribute('aria-pressed',String(blueprint));
  $('planTitle').textContent=blueprint?'Plano compilado':'O que ele entendeu';
  syncModal();
  const url=new URL(location.href);
  if(blueprint) url.searchParams.set('mode','blueprint'); else url.searchParams.delete('mode');
  history.replaceState(null,'',url);
  renderPlan();
}
$('viewMode').addEventListener('click',()=>{blueprint=!blueprint;setView();});
$('example').addEventListener('click',()=>{
  $('frase').value=FASES[faseAtual].example || 'Corre 8 passos, pula com força e corre até a chegada';
  pintaPalavras();
});
setView();
carregarFase(0);
checkModel().then(()=>{if(modelStatus==='available') preAquecer();});
requestAnimationFrame(tick);
