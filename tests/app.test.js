import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as levels from '../levels.js';
import * as plan from '../plan.js';
import * as engine from '../engine.js';
import * as clock from '../clock.js';

test('the game wordmark uses transparent strokes and the shared hazard color',()=>{
  const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const logo=page.match(/<svg class="brand-logo"\s[\s\S]+?<\/svg>/)?.[0];
  assert.ok(logo);
  assert.match(logo,/role="img" aria-label="One Prompt Man"/);
  assert.match(logo,/fill="none" stroke="currentColor"/);
  assert.match(logo,/<g class="brand-prompt"/);
  assert.match(page,/\.brand-logo \.brand-prompt\{stroke:var\(--alert\)\}/);
  assert.match(page,/body\[data-mode="player"\] \.brand-logo\{color:#fff\}/);
});

test('Fase 1 has enough words to execute each blueprint preset',()=>{
  const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const presets=[...page.matchAll(/class="preset" data-t="([^"]+)"/g)];
  assert.ok(presets.length>0);
  const budget=levels.wordBudget(levels.FASES[0]);
  for(const [,phrase] of presets) assert.ok(levels.wordCount(phrase)<=budget,phrase);
});

test('Fase 1 mirrors the start and finish in the canvas frame',()=>{
  const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const width=Number(page.match(/<canvas\b[^>]*\bwidth="(\d+)"/)?.[1]);
  const {x0,x1}=levels.FASES[0].zones.chegada;
  assert.equal(width,levels.FRAME_WIDTH);
  assert.equal(width-x0,levels.START_X);
  assert.ok(x1<=width);
});

test('Como jogar shows the requested browser instructions and download note',()=>{
  const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(page,/<button id="ajuda"[^>]*>Como jogar<\/button>/);
  assert.match(page,/<h2 id="mtit">Como jogar<\/h2>\s*<h3>IA local \(suporte a Chrome ou Edge\)<\/h3>\s*<p class="lead">O modelo roda no seu navegador local\. Gemini Nano no Chrome e o modelo fornecido pela Microsoft no Edge\.<\/p>/);
  assert.match(page,/<h3>Chrome<\/h3>\s*<ol class="lead">\s*<li>Use Chrome desktop atualizado \(Prompt API disponível na versão 148 ou superior\)\. Android e iOS não oferecem este modelo local\.<\/li>\s*<li>Confira em <code>chrome:\/\/on-device-internals<\/code> os estados e registros do modelo\.<\/li>\s*<li>O Chrome exige 22 GB livres no disco e GPU com mais de 4 GB de VRAM, ou CPU com pelo menos 16 GB de RAM e 4 núcleos\. O download inicial precisa de conexão não limitada\.<\/li>\s*<\/ol>/);
  assert.match(page,/<h3>Microsoft Edge<\/h3>\s*<ol class="lead">\s*<li>A Prompt API ainda é experimental\. Para testar no seu computador, use Edge 158\+ e abra <code>edge:\/\/flags<\/code>\. Busque <b>Prompt API<\/b>, selecione <b>Enabled<\/b> e reinicie o Edge\.<\/li>\s*<li>Confira <b>Configurações → Copilot e IA → IA no dispositivo<\/b> e <code>edge:\/\/on-device-internals<\/code>\. O suporte depende também do sistema, GPU, espaço em disco e políticas do navegador\.<\/li>\s*<li>Habilitar essa flag vale só para seu navegador\.<\/li>\s*<\/ol>/);
  assert.match(page,/<div class="nota">\s*<p>One Prompt Man só pode iniciar o download do modelo local depois que o navegador disponibilizar a Prompt API\.<\/p>/);
  assert.match(page,/<button id="limparDados"[^>]*>Limpar tudo que baixou<\/button>/);
});

test('the subtitle keeps the new wording in the header and page metadata',()=>{
  const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(page,/<p class="sub">Você prompta\.<br>Ele tenta\.<\/p>/);
  assert.match(page,/<title>One Prompt Man · Você prompta\. Ele tenta\.<\/title>/);
  assert.match(page,/<meta property="og:description" content="Você prompta\. Ele tenta\./);
});

test('unknown verb announcements use a visually hidden live region',()=>{
  const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(page,/<p id="unknownVerbStatus" class="sr-only" role="status" aria-live="polite"><\/p>/);
});

test('the prompt and then the plan share the right column and follow the stage on narrow screens',()=>{
  const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(page,/<div class="phase-layout">\s*<div class="phase-scene">\s*<div class="stage">[\s\S]*?id="hVerdict"[^>]*><\/div>\s*<\/div>\s*<\/div>\s*<\/div>\s*<section class="phase-prompt">[\s\S]*?<\/section>\s*<section aria-labelledby="planTitle">/);
  assert.match(page,/grid-template-areas:"scene prompt" "scene plan"/);
  assert.match(page,/grid-template-columns:minmax\(0,7fr\) minmax\(0,3fr\)/);
  assert.match(page,/grid-template-areas:"scene" "prompt" "plan"/);
  assert.match(page,/@media\(min-width:861px\) and \(max-height:800px\)\{[\s\S]*?\.stage canvas\{[^}]*max-height:max\(200px,100dvh - 180px\)/);
});

test('the shared HUD follows the canvas in normal flow in both modes',()=>{
  const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(page,/<\/canvas>\s*<div class="hud">/);
  assert.match(page,/id="hVerdict" role="status" aria-live="polite"/);
  assert.doesNotMatch(page,/id="playerStatus"/);
  const hudRules=[...page.matchAll(/\.hud\s*\{([^}]+)\}/g)];
  assert.ok(hudRules.length>0);
  for(const [,rule] of hudRules) assert.doesNotMatch(rule,/\bposition\s*:\s*(absolute|fixed)\b/);
});

// Exercise app wiring without a real browser, audio service or model.
test('app boots without AI, executes the shared engine, and switching views preserves the attempt',async()=>{
  const elements=new Map(),frames=[],curves=[],lines=[];
  const make=()=>({
    value:'',textContent:'',innerHTML:'',dataset:{},style:{},className:'',disabled:false,checked:false,
    events:{},classList:{add(){},remove(){},toggle(){}},
    addEventListener(name,callback){this.events[name]=callback;},
    setAttribute(){},appendChild(){},
    getBoundingClientRect(){return {width:1056,height:301};},
    getContext(){
      const record=(method)=>(...points)=>lines.push([method,...points]);
      return new Proxy({quadraticCurveTo:(...points)=>curves.push(points),
        moveTo:record('move'),lineTo:record('line')},{get:(ctx,key)=>ctx[key] ?? (()=>{})});
    }
  });
  const get=id=>{if(!elements.has(id))elements.set(id,make());return elements.get(id);};
  const document={
    hidden:false,body:{dataset:{}},documentElement:{},
    getElementById:get,querySelectorAll:()=>[],
    querySelector:()=>({value:'parser'}),createElement:make,addEventListener(){}
  };
  const ctx=vm.createContext({
    ...levels,...plan,...engine,...clock,document,
    getComputedStyle:()=>({getPropertyValue:()=> '#222'}),
    location:{search:'',href:'http://localhost/'},history:{replaceState(){}},
    navigator:{userAgent:'Chrome/159.0',platform:'Linux'},
    requestAnimationFrame:fn=>frames.push(fn),console,URL,URLSearchParams,
    structuredClone,AbortController,DOMException,setTimeout,clearTimeout,setInterval,clearInterval,performance,
    isSecureContext:true
  });
  vm.runInContext('self=window=top=globalThis;',ctx);
  const source=readFileSync(new URL('../app.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
  vm.runInContext(source,ctx);
  assert.equal(document.body.dataset.mode,'player');
  assert.equal(vm.runInContext('simulation.levelId',ctx),'reta');
  assert.equal(document.body.dataset.tutorial,'true');
  assert.equal(get('levelGoal').textContent,'Fase 1');
  assert.equal(get('levelManifest').textContent,'["chegada"]');
  assert.doesNotMatch(get('plan').innerHTML,/Escreva/);
  assert.equal(get('run').disabled,true);
  assert.equal(get('planTitle').textContent,'O que ele entendeu');
  const frame=frames.shift();
  const telemetry=()=>['hPassos','hBracadas','hAcao','hT'].map(id=>get(id).textContent);
  frame(0);
  const wideWidth=Math.round(680*1056/301), extra=(wideWidth-levels.FRAME_WIDTH)/4;
  assert.equal(get('cv').width,wideWidth);
  assert.ok(lines.some(([method,x,y],i)=>method==='move' && x===-extra && y===levels.GROUND/2 &&
    lines[i+1]?.[0]==='line' && lines[i+1][1]===levels.FRAME_WIDTH/2+extra && lines[i+1][2]===y));
  const canvas=get('cv'), wideBounds=canvas.getBoundingClientRect;
  canvas.getBoundingClientRect=()=>({width:1056,height:500});
  frame(0);
  assert.equal(canvas.width,levels.FRAME_WIDTH);
  assert.equal(canvas.height,Math.round(levels.FRAME_WIDTH*500/1056));
  assert.ok(lines.some(([method,,y])=>method==='line' && y===canvas.height/2));
  canvas.getBoundingClientRect=wideBounds;
  assert.deepEqual(telemetry(),['0',0,'—','0.0']);
  assert.equal(get('hTentativa').textContent,0);
  assert.equal(get('hFaltam').textContent,'—');
  assert.equal(get('hVerdict').textContent,'');
  get('frase').value='corre';
  await get('run').events.click();
  for(let n=0;n<=90;n++)frame(n*1000/60);
  assert.equal(get('hTentativa').textContent,1);
  assert.equal(get('hFaltam').textContent,
    Math.ceil((levels.FASES[0].zones.chegada.x0-vm.runInContext('P.pelvis.x',ctx))/engine.AVG_STEP_LENGTH));
  assert.ok(get('hFaltam').textContent>0);
  assert.equal(get('hVerdict').textContent,'plano acabou fora da chegada');
  assert.equal(get('hVerdict').title,get('hVerdict').textContent);
  get('reset').events.click();
  frame(0);
  assert.equal(get('hTentativa').textContent,1);
  assert.equal(get('hFaltam').textContent,'—');
  get('frase').value='Corre até B';
  const execution=get('run').events.click();
  frame(0);
  assert.equal(get('hVerdict').textContent,'Interpretando sua ordem…');
  await execution;
  frame(0);
  assert.equal(get('hVerdict').textContent,'O boneco está tentando…');
  for(let n=0;n<=400;n++)frame(n*1000/60);
  assert.match(get('hVerdict').textContent,/^chegou/);
  assert.equal(get('hTentativa').textContent,2);
  assert.equal(get('hFaltam').textContent,0);
  assert.equal(vm.runInContext('camX',ctx),0);
  get('fase').events.change({target:{value:'1'}});
  frame(0);
  assert.equal(get('hTentativa').textContent,0);
  assert.equal(vm.runInContext('simulation.levelId',ctx),'piloto');
  assert.equal(document.body.dataset.tutorial,'false');
  assert.equal(get('hVerdict').textContent,'Escreva sua ordem e veja o que acontece.');
  get('frase').value=levels.FASES[1].example;
  get('frase').events.input();
  await get('run').events.click();
  assert.match(get('plan').innerHTML,/Correr por 8 passos/);
  assert.doesNotMatch(get('plan').innerHTML,/passos:8/);
  get('frase').value='Pule.';
  get('frase').events.input();
  const captured=vm.runInContext('snapshot()',ctx);
  assert.equal(captured.frase,levels.FASES[1].example);
  assert.equal(captured.palavras,`${levels.wordCount(levels.FASES[1].example)}/14`);
  assert.equal(captured.replay.plan[0].verbo,'correr');
  for(let n=0;n<=30;n++)frame(n*1000/60);
  assert.match(get('hPassos').textContent,/^[1-7]\/8$/);
  assert.equal(get('hAcao').textContent,'correr');
  assert.equal(get('hT').textContent,'0.5');
  const inProgress=telemetry();
  const before=vm.runInContext('simulation',ctx);
  get('viewMode').events.click();
  assert.equal(document.body.dataset.mode,'blueprint');
  assert.equal(vm.runInContext('simulation',ctx),before);
  assert.equal(get('planTitle').textContent,'Plano compilado');
  assert.match(get('plan').innerHTML,/passos:8/);
  assert.deepEqual(telemetry(),inProgress);
  for(let n=31;n<=400;n++)frame(n*1000/60);
  assert.match(get('hVerdict').textContent,/^chegou/);
  assert.ok(get('plan').innerHTML.includes('correr'));
  get('viewMode').events.click();
  assert.equal(vm.runInContext('simulation',ctx),before);
  assert.match(get('plan').innerHTML,/Correr por 8 passos/);
  assert.doesNotMatch(get('plan').innerHTML,/passos:8|Agora/);
  get('reset').events.click();
  assert.equal(get('src').textContent,'—');
  assert.equal(get('erro').textContent,'');
  assert.equal(document.body.dataset.mode,'player');
  get('frase').value='vai dançando sem parar';
  await get('run').events.click();
  frame(0);
  assert.equal(get('hVerdict').textContent,'');
  assert.equal(get('unknownVerbStatus').textContent,'Ele não conhece o verbo dançar.');
  assert.doesNotMatch(get('hVerdict').textContent,/8 passos/);
  assert.match(get('plan').innerHTML,/<s>dançar<\/s> \?/);
  const confused=vm.runInContext('snapshot()',ctx);
  assert.equal(confused.verboDesconhecido,'dançar');
  assert.equal(confused.replay.plan.length,0);
  const doubtStart=vm.runInContext('duvida.inicio',ctx);
  const sketchAt=ms=>{
    curves.length=0;
    frame(doubtStart+ms);
    return curves.slice();
  };
  const firstSketch=sketchAt(10);
  assert.ok(firstSketch.length>0);
  assert.deepEqual(sketchAt(90),firstSketch);
  assert.notDeepEqual(sketchAt(135),firstSketch);
  get('viewMode').events.click();
  assert.match(get('plan').innerHTML,/<s>dançar<\/s> \?/);
  assert.ok(sketchAt(260).length>0);
  for(let n=0;n<=60;n++)frame(performance.now()+n*1000/60);
  assert.deepEqual(vm.runInContext('snapshot().corpo',ctx),confused.corpo);
  get('viewMode').events.click();
  get('reset').events.click();
  assert.doesNotMatch(get('plan').innerHTML,/dançar/);
  assert.equal(get('unknownVerbStatus').textContent,'');
  get('frase').value='x'.repeat(1001);
  await get('run').events.click();
  frame(0);
  assert.equal(get('hVerdict').textContent,'A ordem pode ter até 1000 caracteres');
  const status=get('hVerdict'), announcements=[];
  let statusText=status.textContent;
  Object.defineProperty(status,'textContent',{
    get:()=>statusText,
    set:text=>{ statusText=text; announcements.push(text); }
  });
  get('frase').value='Corra 61 passos';
  for(let n=0;n<2;n++){
    await get('run').events.click();
    frame(0);
    frame(0);
  }
  assert.deepEqual(announcements,Array(2).fill('Contagens podem ter até 60 unidades'));
  get('reset').events.click();
  frame(0);
  assert.equal(get('hVerdict').textContent,'Escreva sua ordem e veja o que acontece.');
  assert.deepEqual(sketchAt(1500),[]);
  // A queued vague movement gets its limit only when the engine starts it.
  get('frase').value='Corre 8 passos, anda e pula';
  await get('run').events.click();
  assert.equal(vm.runInContext('runner.plano[1].ate_tipo',ctx),'sempre');
  assert.match(get('plan').innerHTML,/Andar/);
  assert.doesNotMatch(get('plan').innerHTML,/Andar até a tentativa terminar/);
  get('frase').value='Rasteje por 8 braçadas';
  await get('run').events.click();
  for(let n=0;n<=60;n++)frame(n*1000/60);
  assert.equal(get('hAcao').textContent,'rastejar');
  assert.ok(get('hBracadas').textContent>0);
  get('fase').events.change({target:{value:'2'}});
  assert.equal(vm.runInContext('simulation.levelId',ctx),'vao-bloco');
  assert.equal(get('levelManifest').textContent,JSON.stringify(Object.keys(levels.FASES[2].zones)));
  get('example').events.click();
  assert.equal(get('frase').value,levels.FASES[2].example);
});
