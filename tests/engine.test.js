import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FASES,FRAME_WIDTH,GROUND,START_X,validateLevel,wordBudget,wordCount} from '../levels.js';
import {createPlanTools} from '../plan.js';
import {createSimulation,DT} from '../engine.js';
import {createClock} from '../clock.js';
import {run} from '../sim.js';

const flat={id:'test',version:1,nome:'Teste',folga:10,obstaculos:[],
  zones:{chegada:{x0:10000,x1:10100,aberta:true}}};
const tools=createPlanTools(['chegada']);
const action=(v,i='normal',type='sempre',q=null)=>tools.acao(v,i,'normal',type,q);

test('Fase 1 is the default flat course and one bare run stops safely before the finish',()=>{
  const level=FASES[0];
  assert.equal(level.id,'reta');
  assert.deepEqual(level.obstaculos,[]);
  const {plano}=tools.compileDeterministic('corre');
  assert.equal(plano.length,1);
  const result=run(plano);
  assert.equal(result.simulation.levelId,level.id);
  const state=result.simulation.state();
  assert.equal(state.running,false);
  assert.equal(state.morto,false);
  assert.equal(result.verdict,'plano acabou fora da chegada');
  assert.deepEqual(result.status,['ok']);
  assert.ok(START_X < state.P.pelvis.x && state.P.pelvis.x < level.zones.chegada.x0);
  assert.ok(state.P.pelvis.y <= GROUND);
  const stoppedAt=state.P.pelvis.x;
  result.simulation.step();
  assert.equal(result.simulation.state().P.pelvis.x,stoppedAt);
});

test('two bare runs are not enough to reach the far finish in Fase 1',()=>{
  const {plano}=tools.compileDeterministic('Corre e depois corre');
  assert.equal(plano.length,2);
  const result=run(plano);
  assert.equal(result.verdict,'plano acabou fora da chegada');
  assert.equal(result.simulation.state().morto,false);
});

test('explicit finish names reach B in Fase 1 without local AI',()=>{
  const level=FASES[0];
  for(const destination of ['B','o ponto B','a chegada','o fim','o final',
    'o fim da fase','o fim do percurso','o fim do caminho']){
    const phrase='Corre até '+destination;
    assert.ok(wordCount(phrase)<=wordBudget(level));
    const {plano}=tools.compileDeterministic(phrase);
    assert.deepEqual(plano.map(a=>[a.ate_tipo,a.ate_alvo]),[['alvo','chegada']],destination);
    assert.match(run(plano).verdict,/^chegou/,destination);
  }
});

test('slow targeted running, walking and crawling have time to reach the far finish',()=>{
  for(const phrase of ['Corre devagar até B','Anda devagar até B','Rasteja até B','Rasteja devagar até B']){
    const {plano}=tools.compileDeterministic(phrase);
    const result=run(plano);
    assert.match(result.verdict,/^chegou/,phrase);
    assert.deepEqual(result.status,['ok'],phrase);
  }
});

test('the end of the ledge is the ledge, not the course finish',()=>{
  const level=FASES.find(f=>f.id==='piloto');
  const pilotTools=createPlanTools(Object.keys(level.zones));
  for(const phrase of ['Corre até o fim da beirada','Corre até o final da beirada']){
    const fallback=pilotTools.compileDeterministic(phrase).plano;
    const viaModel=pilotTools.reconciliarPlano(
      pilotTools.parsePlano('correr chegada').map(pilotTools.daIA),phrase,pilotTools.parse(phrase));
    for(const plano of [fallback,viaModel]){
      assert.equal(plano[0].ate_alvo,'beirada',phrase);
      const result=run(plano,{level});
      assert.deepEqual(result.status,['ok']);
      assert.equal(result.simulation.state().morto,false);
      assert.ok(result.x>=level.zones.beirada.x0 && result.x<level.zones.beirada.x1);
    }
  }
});

test('explicit nonstop runs reach B in Fase 1 in fallback and reconciled model plans',()=>{
  const level=FASES[0];
  const tutorialTools=createPlanTools(Object.keys(level.zones),level);
  for(const phrase of ['Corre sem parar','Corre continuamente','Continue correndo']){
    const fallback=tutorialTools.compileDeterministic(phrase).plano;
    const viaModel=tutorialTools.reconciliarPlano([action('correr','normal','passos',3)],phrase,tutorialTools.parse(phrase));
    for(const plano of [fallback,viaModel]){
      assert.deepEqual(plano.map(a=>[a.ate_tipo,a.ate_alvo]),[['alvo','chegada']],phrase);
      assert.match(run(plano).verdict,/^chegou/,phrase);
    }
  }
});

test('explicit durations and counts take priority over nonstop wording',()=>{
  const level=FASES[0];
  const tutorialTools=createPlanTools(Object.keys(level.zones),level);
  for(const [phrase,type] of [
    ['Corre sem parar por 1 passo','passos'],
    ['Corre sem parar por um segundo','tempo'],
    ['Corre sem parar, só um passo','passos']
  ]){
    const base=tutorialTools.parse(phrase);
    assert.deepEqual(base.alvosExplicitos,[],phrase);
    const fallback=tutorialTools.compileDeterministic(phrase).plano;
    const viaModel=tutorialTools.reconciliarPlano([action('correr','normal',type,1)],phrase,base);
    for(const plano of [fallback,viaModel]){
      assert.deepEqual(plano.map(a=>[a.ate_tipo,a.ate_quantidade]),[[type,1]],phrase);
      assert.equal(run(plano).verdict,'plano acabou fora da chegada',phrase);
    }
  }
});

test('a timed walk does not replace the destination of a later run',()=>{
  const level=FASES[0];
  const tutorialTools=createPlanTools(Object.keys(level.zones),level);
  for(const number of ['um','1']){
    const phrase=`Anda por ${number} segundo e corre até B`;
    const fallback=tutorialTools.compileDeterministic(phrase).plano;
    const viaModel=tutorialTools.reconciliarPlano(
      [action('andar','normal','tempo',1),action('correr','normal','passos',3)],phrase,tutorialTools.parse(phrase));
    for(const plano of [fallback,viaModel]){
      assert.deepEqual(plano.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade,a.ate_alvo]),
        [['andar','tempo',1,null],['correr','alvo',null,'chegada']],phrase);
      assert.match(run(plano).verdict,/^chegou/,phrase);
    }
  }
});

test('the course-end alias cannot steal a detached duration from the run',()=>{
  const level=FASES[0];
  const tutorialTools=createPlanTools(Object.keys(level.zones),level);
  const phrase='Corre até o fim do caminho, só por um segundo';
  const base=tutorialTools.parse(phrase);
  const fallback=tutorialTools.compileDeterministic(phrase).plano;
  const models=['correr 1s','correr chegada'].map(response=>
    tutorialTools.reconciliarPlano(tutorialTools.parsePlano(response).map(tutorialTools.daIA),phrase,base));
  for(const plano of [fallback,...models]){
    assert.deepEqual(plano.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade,a.ate_alvo]),
      [['correr','tempo',1,null]]);
    const result=run(plano);
    assert.equal(result.t,1);
    assert.equal(result.verdict,'plano acabou fora da chegada');
  }
});

test('jumping or tumbling does not expose any death path on Fase 1',()=>{
  const result=run([action('pular','maximo'),action('cambalhota','maximo'),action('parar')]);
  assert.equal(result.simulation.state().morto,false);
  assert.equal(result.verdict,'plano acabou fora da chegada');
  assert.equal(result.totals.impulsos,2);
});

test('targeted tumbles keep moving and reach B without adding actions to the plan',()=>{
  for(const intensidade of ['fraco','normal','forte','maximo']){
    const a=tools.acao('cambalhota',intensidade,'normal','alvo',null,'chegada');
    const result=run([a]);
    assert.match(result.verdict,/^chegou/,intensidade);
    assert.ok(result.totals.impulsos>1,intensidade);
    assert.deepEqual(result.simulation.acceptedPlan,[a]);
  }
});

test('an impulse through an intermediate target hands off to the next action',()=>{
  const level={...flat,zones:{...flat.zones,marca:{x0:300,x1:700}}};
  const t=createPlanTools(Object.keys(level.zones));
  const {plano}=t.compileDeterministic('Pula até a marca, pare por um segundo');
  const result=run(plano,{level});
  assert.deepEqual(result.status,['ok','ok']);
  assert.ok(result.xFim[0]>=300 && result.xFim[0]<=700);
  assert.ok(result.totals.impulsos>1);
});

test('a targeted jump repeats after settling on the floor short of the finish',()=>{
  const {plano}=tools.compileDeterministic('Pula forte, pula até B');
  const result=run(plano);
  assert.match(result.verdict,/^chegou/);
  assert.ok(result.totals.impulsos>2);
  assert.deepEqual(result.status,['ok','ok']);
});

test('a targeted jump lands inside the Fase 1 frame without clipping the stickman',()=>{
  const {plano}=tools.compileDeterministic('Corre 8 passos e pula até B');
  const simulation=createSimulation(FASES[0],plano);
  while(simulation.state().running){
    simulation.step();
    const {P}=simulation.state();
    assert.ok(Object.values(P).every(p=>p.x < FRAME_WIDTH));
    assert.ok(P.head.x+13 <= FRAME_WIDTH);
  }
  assert.match(simulation.state().verdict,/^chegou/);
});

test('a targeted impulse hands off when it crosses a non-finish zone in the air',()=>{
  const level=FASES.find(f=>f.id==='piloto');
  const t=createPlanTools(Object.keys(level.zones));
  const {plano}=t.compileDeterministic('Pula forte até a beirada, pare por um segundo');
  const simulation=createSimulation(level,plano);
  while(simulation.state().running && simulation.state().runner.i===0) simulation.step();
  const {runner,ev}=simulation.state();
  assert.equal(runner.i,1);
  assert.equal(runner.status[0],'ok');
  assert.ok(runner.xIni[1]>=level.zones.beirada.x0 && runner.xIni[1]<=level.zones.beirada.x1);
  assert.equal(ev.pouso,false);
});

test('a jump waiting inside its target advances the body after launch before it completes',()=>{
  const level={...flat,zones:{...flat.zones,marca:{x0:200,x1:250},zona:{x0:120,x1:900}}};
  const t=createPlanTools(Object.keys(level.zones));
  const {plano}=t.compileDeterministic('Pula forte até a marca, pula até a zona');
  const simulation=createSimulation(level,plano);
  while(simulation.state().running && simulation.state().totals.impulsos<2) simulation.step();
  const launched=simulation.state();
  assert.equal(launched.totals.impulsos,2);
  assert.equal(launched.runner.i,1);
  const launchY=launched.P.pelvis.y;
  simulation.step();
  assert.ok(simulation.state().P.pelvis.y<launchY);
  while(simulation.state().running) simulation.step();
  assert.deepEqual(simulation.state().runner.status,['ok','ok']);
});

for(const level of FASES){
  test(level.id+': fallback example fits budget and wins in the shared engine',()=>{
    validateLevel(level);
    assert.ok(wordCount(level.example)<=wordBudget(level));
    const {plano}=createPlanTools(Object.keys(level.zones)).compileDeterministic(level.example);
    const result=run(plano,{level});
    assert.match(result.verdict,/^chegou/);
    assert.ok(result.t<30);
  });
}

test('Node harness is exactly equivalent to direct browser-engine ticks',()=>{
  const plan=tools.compileDeterministic(FASES[0].example).plano;
  const original=structuredClone(plan);
  const direct=createSimulation(FASES[0],plan);
  const node=run(plan);
  while(direct.state().running) direct.step();
  assert.deepEqual(structuredClone(direct.state()),structuredClone(node.simulation.state()));
  assert.deepEqual(plan,original,'engine never edits caller plan');
  assert.deepEqual(direct.acceptedPlan,original);
});

test('independent attempts and interleaved worlds remain deterministic',()=>{
  const plan=tools.compileDeterministic(FASES[0].example).plano;
  const a=createSimulation(FASES[0],plan),b=createSimulation(FASES[0],plan);
  const other=createSimulation(flat,[action('rastejar')]);
  while(a.state().running){a.step();other.step();b.step();}
  assert.deepEqual(structuredClone(a.state()),structuredClone(b.state()));
});

test('death is terminal and never turns into a win',()=>{
  const r=run([action('correr')],{level:FASES.find(f=>f.id==='piloto')});
  assert.equal(r.verdict,'morreu nos espinhos');
  const before=structuredClone(r.simulation.state());
  for(let i=0;i<60;i++) r.simulation.step();
  assert.deepEqual(structuredClone(r.simulation.state()),before);
});

test('crawl strokes complete by cycle; repeated impulses all actually fire',()=>{
  const crawl=run([action('rastejar','normal','bracadas',4),action('parar','normal','tempo',1)],{level:flat});
  assert.equal(crawl.status[0],'ok');
  assert.equal(crawl.totals.bracadas,4);
  const jumps=run([action('pular'),action('pular'),action('pular')],{level:flat});
  assert.deepEqual(jumps.status,['ok','ok','ok']);
  assert.equal(jumps.totals.impulsos,3);
  assert.ok(jumps.dur.every(t=>t>=.28));
});

test('a jump waits for the requested number of running steps on unobstructed ground',()=>{
  const results=[1,8].map(steps=>{
    const {plano}=tools.compileDeterministic(`Corre ${steps} passos e pula`);
    const r=run(plano,{level:flat});
    assert.deepEqual(r.status,['ok','ok']);
    assert.equal(r.totals.passos,steps);
    assert.equal(r.totals.impulsos,1);
    return r;
  });
  const [one,eight]=results;
  assert.ok(one.dur[0]<1);
  assert.ok(eight.dur[0]>one.dur[0]);
  assert.ok(eight.xIni[1]>one.xIni[1]);
});

test('vague nonfinal action advances; an already-reached target is visible',()=>{
  const r=run([action('andar'),action('parar','normal','tempo',1)],{level:flat});
  assert.deepEqual(r.status,['ok','ok']);
  const level={...flat,zones:{chegada:{x0:1,x1:2}}};
  const s=createSimulation(level,[{...action('correr'),ate_tipo:'alvo',ate_alvo:'chegada'},action('parar')]);
  // A target behind the actor cannot accidentally count as reached.
  for(let i=0;i<12;i++)s.step();
  assert.equal(s.state().runner.i,0);
});

test('clock produces identical world states at 30, 60 and 120 Hz',()=>{
  const worlds=[30,60,120].map(hz=>{
    const sim=createSimulation(flat,[action('correr')]);
    const clock=createClock(sim.step);
    clock.advance(0);
    for(let frame=1;frame<=hz*3;frame++)clock.advance(frame*1000/hz);
    return structuredClone(sim.state());
  });
  assert.deepEqual(worlds[0],worlds[1]);
  assert.deepEqual(worlds[1],worlds[2]);
  assert.ok(Math.abs(worlds[0].elapsed-3)<DT);
});

test('clock pauses hidden time and bounds catch-up',()=>{
  let ticks=0;
  const clock=createClock(()=>ticks++);
  clock.advance(0);clock.advance(1000/60);
  assert.equal(ticks,1);
  clock.advance(60000,true);clock.advance(120000);
  assert.equal(ticks,1);
  assert.equal(clock.advance(130000),8);
  clock.reset();clock.advance(140000);
  assert.equal(ticks,9);
});

test('level authoring rejects missing arrival and invalid geometry',()=>{
  assert.throws(()=>validateLevel({...flat,zones:{}}));
  assert.throws(()=>validateLevel({...flat,obstaculos:[{tipo:'vao',x0:5,x1:4,fundo:GROUND}]}));
  assert.equal(new Set(FASES.map(f=>f.id)).size,FASES.length);
});
