import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPlanTools} from '../plan.js';
const t=createPlanTools(['beirada','chegada']);

test('deterministic fallback skips leading filler and recovers unknown infinitives',()=>{
  for(const [phrase,verb] of [
    ['Voe até B','voar'],
    ['Por favor, voe','voar'],
    ['Ei, boneco, por gentileza, cante','cantar'],
    ['Por favor, dance','dançar'],
    ['Vai dançando sem parar','dançar'],
    ['cantar até B','cantar'],
    ['Por favor!',''],
  ]){
    const result=t.compileDeterministic(phrase);
    assert.deepEqual(result.plano,[],phrase);
    assert.equal(result.verboDesconhecido,verb,phrase);
  }
});

test('deterministic fallback skips supported and negated movements',()=>{
  for(const [phrase,verb] of [
    ['Não pule',''],
    ['Nunca dance',''],
    ['Por favor, não dance',''],
    ['Não pule, voe','voar'],
  ]){
    const result=t.compileDeterministic(phrase);
    assert.deepEqual(result.plano,[],phrase);
    assert.equal(result.verboDesconhecido,verb,phrase);
  }
});

test('deterministic fallback retains ir when it is the only movement',()=>{
  for(const phrase of ['Ir!','Vai!','Vá até B','Por favor, ir']){
    const result=t.compileDeterministic(phrase);
    assert.deepEqual(result.plano,[],phrase);
    assert.equal(result.verboDesconhecido,'ir',phrase);
  }
});

test('DSL T1–T3 and Brazilian Portuguese variants compile without AI',()=>{
  const cases=[
    ['Sai correndo e na quarta passada pula alto e dá uma cambalhota',['correr','pular','cambalhota']],
    ['corra muito rápido porque tem uma bola de pedra atrás',['correr']],
    ['anda devagarinho até a beirada, aí para. depois pula com força',['andar','parar','pular']],
    ['vai se arrastando 5 braçadas, levanta e corre até a chegada',['rastejar','andar','correr']]
  ];
  for(const [phrase,verbs] of cases)
    assert.deepEqual(t.compileDeterministic(phrase).plano.map(a=>a.verbo),verbs);
  assert.equal(t.compileDeterministic(cases[0][0]).plano[0].ate_quantidade,4);
  assert.equal(t.compileDeterministic(cases[1][0]).plano[0].equilibrio,'descuidado');
  assert.equal(t.compileDeterministic(cases[2][0]).plano[0].ate_alvo,'beirada');
});

test('one final contract for compact, JSON and fallback; transport sentinels become null',()=>{
  const compact=t.parsePlano('correr 8p\npular forte\ncorrer chegada').map(t.daIA);
  const fallback=t.compileDeterministic('Corre 8 passos, pula forte, corre até chegada').plano;
  const normalized=t.normalizePlan(compact);
  const fields=a=>[a.verbo,a.intensidade,a.equilibrio,a.ate_tipo,a.ate_quantidade,a.ate_alvo];
  assert.deepEqual(normalized.map(fields),fallback.map(fields));
  assert.equal(normalized[1].ate_quantidade,null);
  assert.equal(normalized[1].ate_alvo,null);
  assert.deepEqual(t.normalizePlan(normalized),normalized);
});

test('target-bound impulses stay one action even when the model omits the target',()=>{
  const tutorial=createPlanTools(['chegada'],{tutorial:true});
  for(const [phrase,verb,target] of [
    ['vai dando cambalhotas sem parar até a chegada','cambalhota','chegada'],
    ['Dá cambalhotas sem parar','cambalhota','chegada'],
    ['Pula até o ponto B','pular','chegada'],
    ['Dá cambalhotas até a beirada','cambalhota','beirada']
  ]){
    const tools=target==='chegada' ? tutorial : t;
    const base=tools.parse(phrase);
    for(const model of [
      verb+' maximo',
      (verb+' maximo\n').repeat(3),
      (verb+' maximo '+target+'\n').repeat(7),
      JSON.stringify([{verbo:verb,intensidade:'maximo',equilibrio:'descuidado',
        ate_tipo:'alvo',ate_quantidade:0,ate_alvo:target}])
    ]){
      const modelPlan=tools.parsePlano(model).map(tools.daIA);
      const normalized=tools.normalizePlan(tools.reconciliarPlano(modelPlan,phrase,base));
      assert.deepEqual(normalized.map(a=>[a.verbo,a.ate_tipo,a.ate_alvo,a.repetir]),
        [[verb,'alvo',target,1]],phrase);
      assert.equal(normalized[0].intensidade,'maximo');
    }
    assert.equal(tools.compileDeterministic(phrase).plano[0].ate_alvo,target);
  }
  assert.deepEqual(tutorial.compileDeterministic('Dá 3 cambalhotas sem parar').plano.map(a=>a.ate_tipo),
    ['imediato','imediato','imediato']);
  assert.deepEqual(t.compileDeterministic('Corre até a beirada e pula').plano.map(a=>[a.verbo,a.ate_alvo]),
    [['correr','beirada'],['pular',null]]);
});

test('the final boundary rejects oversized input, counts, expanded plans and rhythms',()=>{
  assert.throws(()=>t.compileDeterministic('a'.repeat(1001)));
  assert.throws(()=>t.normalizePlan(Array.from({length:13},()=>t.acao('correr'))));
  assert.throws(()=>t.normalizePlan([{...t.acao('pular'),repetir:13}]));
  assert.throws(()=>t.normalizePlan([{...t.acao('correr'),ate_tipo:'passos',ate_quantidade:61}]));
  assert.throws(()=>t.normalizePlan([{...t.acao('correr'),ate_tipo:'passos',ate_quantidade:1.5}]));
  assert.throws(()=>t.compileDeterministic('corre 999999 passos'));
  assert.throws(()=>t.casarContagens([t.acao('pular')],'pula 999 vezes'));
});

test('a counted movement and a following targeted impulse keep separate conditions',()=>{
  for(const [phrase,response,expected] of [
    ['Corre 1 passo e dá cambalhotas até B','correr 1p\ncambalhota',
      [['correr','passos',1,null],['cambalhota','alvo',null,'chegada']]],
    ['Rasteje duas braçadas e pule até a beirada','rastejar 2b\npular',
      [['rastejar','bracadas',2,null],['pular','alvo',null,'beirada']]]
  ]){
    const model=t.parsePlano(response).map(t.daIA);
    for(const plan of [t.compileDeterministic(phrase).plano,
      t.normalizePlan(t.reconciliarPlano(model,phrase,t.parse(phrase)))]){
      assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade,a.ate_alvo]),expected);
    }
  }
});

test('semantic corrections are explicit and targets are scoped to the level',()=>{
  const actions=t.normalizePlan([
    {...t.acao('correr'),intensidade:'inventada'},
    {...t.acao('correr'),ate_tipo:'alvo',ate_alvo:'segredo'},
    {...t.acao('rastejar'),ate_tipo:'passos',ate_quantidade:5},
    {...t.acao('parar'),ate_tipo:'passos',ate_quantidade:5}
  ]);
  assert.ok(actions.every(a=>a.corrigida));
  assert.equal(actions[2].ate_tipo,'bracadas');
  assert.equal(actions[3].ate_tipo,'tempo');
});

test('fallback applies explicit repetitions and numbers before final validation',()=>{
  const result=t.compileDeterministic('pula 3 vezes');
  assert.deepEqual(result.plano.map(a=>a.verbo),['pular','pular','pular']);
  assert.throws(()=>t.compileDeterministic('pula 13 vezes'));
});

test('fallback counts misspelled tumbles without guessing unknown speech words',()=>{
  for(const [phrase,verbs] of [
    ['corra e de três canbalhotas.',['correr','cambalhota','cambalhota','cambalhota']],
    ['Uja e de três canbalhópas.',['cambalhota','cambalhota','cambalhota']]
  ]){
    assert.deepEqual(t.compileDeterministic(phrase).plano.map(a=>a.verbo),verbs);
  }
});

test('a named carpado maneuver keeps the model takeoff and rotations',()=>{
  const phrase='dá um mortal carpado triplo';
  const response='pular forte\ncambalhota forte\ncambalhota forte';
  const plan=t.reconciliarPlano(t.parsePlano(response).map(t.daIA),phrase,t.parse(phrase));
  assert.deepEqual(t.normalizePlan(plan).map(a=>[a.verbo,a.intensidade]),[
    ['pular','forte'],['cambalhota','forte'],['cambalhota','forte']
  ]);
});

test('a stop duration cannot replace the preceding run destination',()=>{
  const p=t.compileDeterministic('corre até chegada, pare por 2 segundos').plano;
  assert.equal(p[0].ate_tipo,'alvo');
  assert.equal(p[0].ate_alvo,'chegada');
  assert.equal(p[1].ate_tipo,'tempo');
  assert.equal(p[1].ate_quantidade,2);
});

test('a negated movement is not an action in the deterministic plan',()=>{
  for(const phrase of ['Espere por 2 segundos sem pular','Não pule, espere por 2 segundos']){
    const {plano}=t.compileDeterministic(phrase);
    assert.deepEqual(plano.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade]),[['parar','tempo',2]]);
  }
  assert.deepEqual(t.compileDeterministic('Corre sem parar').plano.map(a=>a.verbo),['correr']);
});

test('waiting after a walk does not take the destination from the walk',()=>{
  const {plano}=t.compileDeterministic('Ande até a beirada e espere');
  assert.deepEqual(plano.map(a=>[a.verbo,a.ate_tipo,a.ate_alvo]),[
    ['andar','alvo','beirada'],['parar','tempo',null]
  ]);
});

test('counts on negated actions do not overwrite the preceding action',()=>{
  const phrase='Ande por 2 segundos, não rasteje por 5 segundos';
  const fields=a=>[a.verbo,a.ate_tipo,a.ate_quantidade];
  assert.deepEqual(t.compileDeterministic(phrase).plano.map(fields),[['andar','tempo',2]]);
  const via=t.parsePlano('andar 2s').map(t.daIA);
  assert.deepEqual(t.normalizePlan(t.casarContagens(via,phrase)).map(fields),[['andar','tempo',2]]);
});

test('a negated tumble count does not replace the earlier tumble destination',()=>{
  for(const phrase of [
    'dê cambalhotas até a chegada, não dê três canbalhotas',
    'dê cambalhotas até a chegada e não dê três canbalhotas'
  ]){
    const base=t.parse(phrase);
    const model=t.parsePlano('cambalhota chegada').map(t.daIA);
    for(const plan of [t.compileDeterministic(phrase).plano,t.normalizePlan(t.reconciliarPlano(model,phrase,base))]){
      assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_alvo]),[['cambalhota','alvo','chegada']],phrase);
    }
  }
});

test('a negated tumble does not suppress a step count in the next clause',()=>{
  for(const separator of [' e ', ', ']){
    const phrase='não dê cambalhotas'+separator+'só 8 passos correndo';
    const base=t.parse(phrase);
    const model=t.parsePlano('correr').map(t.daIA);
    const plan=t.normalizePlan(t.reconciliarPlano(model,phrase,base));
    assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade]),[['correr','passos',8]],phrase);
  }
});

test('nem negates its own movement and count without changing a coordinated run',()=>{
  for(const separator of [' e ', ', ']){
    for(const phrase of [
      'não pare'+separator+'nem dê três cambalhotas, corra até a chegada',
      'corra até a chegada e não pule'+separator+'nem pare por três segundos',
      'não pule'+separator+'nem pare por três segundos e corra até a chegada'
    ]){
      const base=t.parse(phrase);
      const model=t.parsePlano('correr chegada').map(t.daIA);
      for(const plan of [t.compileDeterministic(phrase).plano,t.normalizePlan(t.reconciliarPlano(model,phrase,base))]){
        assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_alvo]),[['correr','alvo','chegada']],phrase);
      }
    }
  }
});

test('nem does not split a goal from a run when it negates no game movement',()=>{
  const phrase='Corra sem tropeçar e nem cair até a chegada';
  const model=t.parsePlano('correr').map(t.daIA);
  const base=t.parse(phrase);
  for(const plan of [t.compileDeterministic(phrase).plano,t.normalizePlan(t.reconciliarPlano(model,phrase,base))]){
    assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_alvo]),[['correr','alvo','chegada']]);
  }
});

test('a negated periodic stop does not synthesize a rhythm',()=>{
  for(const separator of [' e ', ', ']){
    const phrase='Corra até a chegada'+separator+'nem pare a cada 2 segundos';
    const model=t.parsePlano('correr chegada\nparar 2s').map(t.daIA);
    const base=t.parse(phrase);
    for(const plan of [t.compileDeterministic(phrase).plano,t.normalizePlan(t.reconciliarPlano(model,phrase,base))]){
      assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_alvo]),[['correr','alvo','chegada']]);
    }
  }
  assert.deepEqual(t.compileDeterministic('nem pare a cada 2 segundos').plano,[]);
});

test('nem pare does not remove a separate positive request to stay still or wait',()=>{
  const fields=a=>[a.verbo,a.ate_tipo,a.ate_quantidade,a.ate_alvo];
  for(const pause of ['fique imóvel','fique parado','espere']){
    const phrase=pause+' 2 segundos, depois corra até a chegada e nem pare';
    const model=t.parsePlano('parar 2s\ncorrer chegada').map(t.daIA);
    const base=t.parse(phrase);
    const expected=[['parar','tempo',2,null],['correr','alvo',null,'chegada']];
    assert.deepEqual(t.compileDeterministic(phrase).plano.map(fields),expected,phrase);
    assert.deepEqual(t.normalizePlan(t.reconciliarPlano(model,phrase,base)).map(fields),expected,phrase);
  }
  const phrase='corra até a chegada e nem fique imóvel por dois segundos';
  const model=t.parsePlano('correr chegada\nparar 2s').map(t.daIA);
  assert.deepEqual(t.reconciliarPlano(model,phrase,t.parse(phrase)).map(fields),[['correr','alvo',null,'chegada']]);
});

test('nunca prevents a pause without taking the run target',()=>{
  for(const phrase of [
    'corra até a chegada e nunca fique imóvel',
    'corra até a chegada e nunca fique imóvel por dois segundos',
    'corra até a chegada, nunca fique imóvel a cada 2 segundos'
  ]){
    const model=t.parsePlano('correr chegada\nparar 2s').map(t.daIA);
    const base=t.parse(phrase);
    for(const plan of [t.compileDeterministic(phrase).plano,t.normalizePlan(t.reconciliarPlano(model,phrase,base))]){
      assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_alvo]),[['correr','alvo','chegada']],phrase);
    }
  }
});

test('nunca prevents a negated count from replacing an earlier tumble target',()=>{
  const phrase='dê cambalhotas até a chegada e nunca dê três cambalhotas';
  const model=t.parsePlano('cambalhota chegada').map(t.daIA);
  const base=t.parse(phrase);
  for(const plan of [t.compileDeterministic(phrase).plano,t.normalizePlan(t.reconciliarPlano(model,phrase,base))]){
    assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_alvo]),[['cambalhota','alvo','chegada']]);
  }
});

test('sem parar does not suppress an explicit repetition count',()=>{
  const phrase='Pule sem parar 3 vezes';
  const via=t.parsePlano('pular').map(t.daIA);
  assert.deepEqual(t.compileDeterministic(phrase).plano.map(a=>a.verbo),Array(3).fill('pular'));
  assert.deepEqual(t.normalizePlan(t.casarContagens(via,phrase)).map(a=>a.verbo),Array(3).fill('pular'));
});

test('adjacent repeated jump orders retain each count and intensity',()=>{
  for(const second of ['forte','leve']){
    const phrase='Pule leve 2 vezes, pule '+second+' 3 vezes';
    const p=t.compileDeterministic(phrase).plano;
    assert.equal(p.length,5);
    assert.deepEqual(p.map(a=>a.intensidade),['fraco','fraco',...Array(3).fill(second==='forte'?'forte':'fraco')]);
    const via=t.parsePlano('pular fraco\npular '+(second==='forte'?'forte':'fraco')).map(t.daIA);
    assert.equal(t.normalizePlan(t.casarContagens(via,phrase)).length,5);
  }
});

test('decimal seconds use both Portuguese comma and decimal point',()=>{
  for(const number of ['2,5','2.5']){
    const phrase='Pare por '+number+' segundos';
    const p=t.compileDeterministic(phrase).plano;
    assert.equal(p.length,1);
    assert.equal(p[0].ate_tipo,'tempo');
    assert.equal(p[0].ate_quantidade,2.5);
    const via=t.casarContagens([t.acao('parar')],phrase);
    assert.equal(t.normalizePlan(via)[0].ate_quantidade,2.5);
  }
});

test('noun-based repetitions bind to jumps rather than the preceding run',()=>{
  const p=t.compileDeterministic('Corra 4 passos, dê 3 pulos').plano;
  assert.deepEqual(p.map(a=>a.verbo),['correr','pular','pular','pular']);
  assert.equal(p[0].ate_quantidade,4);
});

test('model repetition correction consumes only the current source group, including surplus',()=>{
  const phrase='Pule 2 vezes, corra 3 passos, pule 2 vezes';
  const p=t.parsePlano('pular\npular\ncorrer 3p\npular\npular').map(t.daIA);
  assert.deepEqual(t.normalizePlan(t.casarContagens(p,phrase)).map(a=>a.verbo),
    ['pular','pular','correr','pular','pular']);
  const surplus=t.parsePlano('pular\npular\npular\npular').map(t.daIA);
  assert.equal(t.normalizePlan(t.casarContagens(surplus,'Pule 3 vezes')).length,3);
});

test('discarded purpose text cannot override an explicit later jump count',()=>{
  const phrase='Corra para não dar 2 pulos, depois pule 1 vez';
  assert.equal(t.compileDeterministic(phrase).plano.filter(a=>a.verbo==='pular').length,1);
  const via=t.parsePlano('correr\npular').map(t.daIA);
  assert.equal(t.normalizePlan(t.casarContagens(via,phrase)).filter(a=>a.verbo==='pular').length,1);
});

test('counted and separate uncounted impulse orders keep source boundaries',()=>{
  for(const [phrase,count] of [
    ['Pule 2 vezes, depois pule',3],
    ['Pule, depois pule 2 vezes',3],
    ['Pule 2 vezes, pule, pule 3 vezes',6]
  ]){
    const via=t.parsePlano(Array(count).fill('pular').join('\n')).map(t.daIA);
    assert.equal(t.normalizePlan(t.casarContagens(via,phrase)).length,count);
    assert.equal(t.compileDeterministic(phrase).plano.length,count);
  }
});

test('repeated verbs joined by e retain independent counts and modifiers',()=>{
  const phrase='Pule leve 2 vezes e pule forte 3 vezes';
  const p=t.compileDeterministic(phrase).plano;
  assert.deepEqual(p.map(a=>a.intensidade),['fraco','fraco','forte','forte','forte']);
  const via=t.parsePlano('pular fraco\npular forte').map(t.daIA);
  assert.deepEqual(t.normalizePlan(t.casarContagens(via,phrase)).map(a=>a.intensidade),p.map(a=>a.intensidade));
});

test('numeric repair never merges across a model-recognized pause',()=>{
  const phrase='Pule 2 vezes, espere, pule 3 vezes';
  const via=t.parsePlano('pular\npular\nparar 1s\npular\npular\npular').map(t.daIA);
  const p=t.normalizePlan(t.casarContagens(via,phrase));
  assert.deepEqual(p.map(a=>a.verbo),['pular','pular','parar','pular','pular','pular']);
});

test('step repair does not guess between multiple model runs when structures differ',()=>{
  const phrase='Corra 8 passos, pule';
  const via=t.parsePlano('correr 1s\nparar 1s\ncorrer 8p\npular').map(t.daIA);
  const original=structuredClone(via);
  assert.deepEqual(t.casarContagens(via,phrase),original);
});

test('step repair matches repeated runs by occurrence and leaves explicit seconds alone',()=>{
  const phrase='Corra 3 passos, pule, corra por 2 segundos, pule, corra 8 passos';
  const via=t.parsePlano('correr 3s\npular\nparar 1s\ncorrer 2s\npular\ncorrer chegada').map(t.daIA);
  const p=t.casarContagens(via,phrase);
  assert.deepEqual(p.filter(a=>a.verbo==='correr').map(a=>[a.ate_tipo,a.ate_quantidade,a.ate_alvo]),[
    ['passos',3,null],['tempo',2,null],['passos',8,null]
  ]);
});

test('step repair does not give an unrecognized walk command’s steps to the preceding run',()=>{
  for(const [phrase,modelRun,expectedRun] of [
    ['Corra 3 passos, dê 8 passos','3p',['passos',3]],
    ['Corra 3 passos, dê 8 passos','1s',['passos',3]],
    ['Corra, dê 8 passos','1s',['tempo',1]]
  ]){
    const via=t.parsePlano(`correr ${modelRun}\nandar 8p`).map(t.daIA);
    const p=t.casarContagens(via,phrase);
    assert.deepEqual(p.map(a=>[a.ate_tipo,a.ate_quantidade]),[expectedRun,['passos',8]]);
  }
});

test('step repair accepts a count-only phrase after a comma when model actions differ',()=>{
  const phrase='Corra devagar, só 1 passo, pule, se abaixe';
  const via=t.parsePlano('correr fraco 1s\npular').map(t.daIA);
  const p=t.casarContagens(via,phrase);
  assert.deepEqual(p.map(a=>[a.verbo,a.intensidade,a.ate_tipo,a.ate_quantidade]),[
    ['correr','fraco','passos',1],['pular','normal','imediato',null]
  ]);
});

test('a verb after a step count owns it without overwriting model step limits',()=>{
  const phrase='Corra 3 passos, 8 passos caminhando';
  for(const [transport,runSteps] of [
    ['correr 3p\nandar 8p',3],
    ['correr 1s\nandar 1s',3],
    ['correr 2p\nandar 1s',2]
  ]){
    const via=t.parsePlano(transport).map(t.daIA);
    const p=t.casarContagens(via,phrase);
    assert.deepEqual(p.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade]),[
      ['correr','passos',runSteps],['andar','passos',8]
    ]);
  }
});

test('a following jump cannot claim the running steps before it',()=>{
  const via=t.parsePlano('correr 1s\npular').map(t.daIA);
  const p=t.casarContagens(via,'Corra, 8 passos antes de pular');
  assert.deepEqual(p.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade]),[
    ['correr','passos',8],['pular','imediato',null]
  ]);
});

test('step counts stay attached across joined modifiers and intervening verbless clauses',()=>{
  for(const phrase of [
    'Corra depressa e com cuidado por nove passos',
    'Corra, depressa, depois, só nove passos'
  ]){
    const via=t.parsePlano('correr 1s').map(t.daIA);
    const [a]=t.casarContagens(via,phrase);
    assert.deepEqual([a.ate_tipo,a.ate_quantidade],['passos',9]);
  }
});

test('advance takes its own step count without replacing the run duration',()=>{
  for(const verb of ['avance','avança','avançar','avançando']){
    const phrase=`Corra por 1 segundo, ${verb}, só 8 passos`;
    const via=t.parsePlano('correr 1s\nandar 1s').map(t.daIA);
    for(const p of [t.casarContagens(via,phrase),t.compileDeterministic(phrase).plano]){
      assert.deepEqual(p.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade]),[
        ['correr','tempo',1],['andar','passos',8]
      ]);
    }
  }
});

test('advanced posture does not add a walking action',()=>{
  for(const phrase of ['Pule com o tronco avançado','Pule com a postura avançada']){
    const {plano}=t.compileDeterministic(phrase);
    assert.deepEqual(plano.map(a=>a.verbo),['pular']);
  }
});

test('step repair cannot replace an explicitly timed run',()=>{
  for(const [phrase,transport] of [
    ['Corra por 2 segundos, só 8 passos, pule','correr 1s\npular'],
    ['Corra por 2 segundos, só 8 passos, pule, se abaixe','correr 2s\npular'],
    ['Corra por dois segundos, só 8 passos','correr 1s']
  ]){
    const [a]=t.casarContagens(t.parsePlano(transport).map(t.daIA),phrase);
    assert.deepEqual([a.ate_tipo,a.ate_quantidade],['tempo',2]);
  }
});

test('a first-stride posture cue is not a running limit',()=>{
  const phrase='Corra 8 passos e na primeira passada incline o tronco, depois pule';
  const via=t.parsePlano('correr 8p\npular').map(t.daIA);
  const [a]=t.casarContagens(via,phrase);
  assert.deepEqual([a.ate_tipo,a.ate_quantidade],['passos',8]);
});

test('a merged run cannot borrow the omitted run’s step ordinal',()=>{
  for(const phrase of ['Corra. Corra e na oitava passada pule','Corra na oitava passada, pule']){
    const response=phrase.startsWith('Corra.') ? 'correr 3p\npular' : 'correr 3p\ncorrer 4p\npular';
    const via=t.parsePlano(response).map(t.daIA);
    assert.deepEqual(t.casarContagens(via,phrase),via);
  }
});

test('explicit targets repair only an unambiguous matching action',()=>{
  const reconcile=(phrase,text)=>t.reconciliarPlano(t.parsePlano(text).map(t.daIA),phrase,t.parse(phrase));
  const [explicit]=reconcile('Corra até a chegada','correr 3p');
  assert.deepEqual([explicit.ate_tipo,explicit.ate_quantidade,explicit.ate_alvo],['alvo',null,'chegada']);
  const ambiguous=reconcile('Corra e corra até a chegada','correr beirada');
  assert.equal(ambiguous[0].ate_alvo,'beirada');
  const [incidental]=reconcile('Corra perto da chegada','correr 3p');
  assert.deepEqual([incidental.ate_tipo,incidental.ate_quantidade],['passos',3]);
});

test('T6 collapses Nano’s expanded strides before repairing the ordinal and destination',()=>{
  const phrase='Corre e na oitava passada pula alto. depois corre até a chegada';
  const via=t.parsePlano('correr\n'.repeat(8)+'pular alto\ncorrer beirada\n').map(t.daIA);
  const plan=t.reconciliarPlano(via,phrase,t.parse(phrase));
  assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade,a.ate_alvo]),[
    ['correr','passos',8,null],['pular','imediato',null,null],['correr','alvo',null,'chegada']
  ]);
});

test('T6 repairs captured bare strides followed by an invented destination before the jump',()=>{
  const phrase='Corre e na oitava passada pula alto. depois corre até a chegada';
  for(const [bareRuns,jump,finish] of [[7,'maximo','chegada'],[1,'alto','chegada'],[1,'alto','beirada'],[1,'maximo',null]]){
    const response='correr\n'.repeat(bareRuns)+`correr beirada\npular ${jump}`+(finish ? '\ncorrer '+finish : '');
    const via=t.parsePlano(response).map(t.daIA);
    const plan=t.reconciliarPlano(via,phrase,t.parse(phrase));
    assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade,a.ate_alvo]),[
      ['correr','passos',8,null],['pular','imediato',null,null],['correr','alvo',null,'chegada']
    ]);
  }
});

test('mixed run repair preserves distinct modifiers, timed runs and non-ordinal limits',()=>{
  for(const [phrase,beforeJump] of [
    ['Corra e na oitava passada pule','correr\ncorrer forte beirada'],
    ['Corra e na oitava passada pule','correr\ncorrer 1s'],
    ['Corra e na oitava passada pule','correr\ncorrer 3p']
  ]){
    const via=t.parsePlano(beforeJump+'\npular').map(t.daIA);
    assert.deepEqual(t.reconciliarPlano(via,phrase,t.parse(phrase)),via);
  }
  const phrase='Corra 8 passos e pule';
  const via=t.parsePlano('correr\ncorrer beirada\npular').map(t.daIA);
  assert.deepEqual(t.reconciliarPlano(via,phrase,t.parse(phrase)).map(t.descAte),
    ['passos:8','alvo:beirada','imediato']);
});

test('T6 repairs captured bare strides followed by the correct counted run',()=>{
  const phrase='Corre e na oitava passada pula alto. depois corre até a chegada';
  const via=t.parsePlano('correr\n'.repeat(7)+'correr 8p\npular maximo\ncorrer beirada').map(t.daIA);
  assert.deepEqual(t.reconciliarPlano(via,phrase,t.parse(phrase)).map(t.descAte),
    ['passos:8','imediato','alvo:chegada']);
});

test('mixed run repair preserves a destination explicitly named in a merged ordinal clause',()=>{
  const phrase='Corra até a beirada e agora corra e na oitava passada pule';
  const via=t.parsePlano('correr\ncorrer beirada\npular').map(t.daIA);
  assert.deepEqual(t.reconciliarPlano(via,phrase,t.parse(phrase)),via);
});

test('a destination requested only after the jump cannot protect an extra pre-jump run',()=>{
  const phrase='Corre e na oitava passada pula alto. depois corre até a chegada';
  for(const finish of ['','\ncorrer beirada']){
    const via=t.parsePlano('correr\ncorrer chegada\npular alto'+finish).map(t.daIA);
    assert.deepEqual(t.reconciliarPlano(via,phrase,t.parse(phrase)).map(t.descAte),
      ['passos:8','imediato','alvo:chegada']);
  }
});

test('a pre-jump destination remains explicit across a comma',()=>{
  const phrase='Até a beirada, corre e na oitava passada pula alto, depois corre até a chegada';
  const via=t.parsePlano('correr\ncorrer beirada\npular alto\ncorrer chegada').map(t.daIA);
  assert.deepEqual(t.reconciliarPlano(via,phrase,t.parse(phrase)),via);
});

test('mixed run repair preserves the counted run when the ordinal slot has an explicit timer',()=>{
  const phrase='Corra por 2 segundos e na oitava passada pule';
  const via=t.parsePlano('correr\ncorrer 8p\npular').map(t.daIA);
  assert.deepEqual(t.reconciliarPlano(via,phrase,t.parse(phrase)).map(t.descAte),
    ['tempo:2s','passos:8','imediato']);
});

test('duplicate repair preserves every run requested by the player',()=>{
  const phrase='anda 8 passos e dá um pulão e corre, corre, corre sem parar.';
  const base=t.parse(phrase);
  for(const n of [3,4]){
    const via=t.parsePlano('andar 8p\npular\n'+'correr\n'.repeat(n)).map(t.daIA);
    assert.deepEqual(t.reconciliarPlano(via,phrase,base),via);
  }
});

test('duplicate repair does not remove a repeated action when there is no explicit repair',()=>{
  const phrase='Corra e novamente corra, depois pule';
  const via=t.parsePlano('correr\ncorrer\npular').map(t.daIA);
  assert.deepEqual(t.reconciliarPlano(via,phrase,t.parse(phrase)),via);
});

test('duplicate repair only collapses for a target when its run can be matched',()=>{
  const phrase='Corra até a chegada, pule, depois corra';
  const base=t.parse(phrase);
  const via=t.parsePlano('correr\ncorrer\npular\ncorrer').map(t.daIA);
  assert.deepEqual(t.reconciliarPlano(via,phrase,base).map(a=>a.ate_alvo),['chegada',null,null]);
  const ambiguous=t.parsePlano('correr\ncorrer\npular\ncorrer forte\ncorrer').map(t.daIA);
  assert.deepEqual(t.reconciliarPlano(ambiguous,phrase,base),ambiguous);
});

test('duplicate repair leaves counts, targets, different modifiers and unmatched groups alone',()=>{
  for(const [phrase,response] of [
    ['Corra','correr 3p\ncorrer 3p'],
    ['Corra','correr beirada\ncorrer beirada'],
    ['Corra','correr forte\ncorrer fraco'],
    ['Corra','correr\ncorrer\nparar'],
    ['Pule','pular\npular']
  ]){
    const via=t.parsePlano(response).map(t.daIA);
    assert.deepEqual(t.reconciliarPlano(via,phrase,t.parse(phrase)),via);
  }
});

test('joined destinations do not overwrite a correct model destination',()=>{
  for(const phrase of [
    'Corra até a beirada e ande até a chegada',
    'Corra até a beirada e ande'
  ]){
    const via=t.parsePlano('correr beirada\nandar chegada').map(t.daIA);
    const p=t.reconciliarPlano(via,phrase,t.parse(phrase));
    assert.deepEqual(p.map(a=>a.ate_alvo),['beirada','chegada']);
  }
});

test('repeating one explicit destination does not make it ambiguous',()=>{
  const phrase='Da beirada corre até a chegada e até a chegada';
  const base=t.parse(phrase);
  const via=t.parsePlano('correr beirada').map(t.daIA);
  assert.equal(base.plano[0].ate_alvo,'chegada');
  assert.equal(t.reconciliarPlano(via,phrase,base)[0].ate_alvo,'chegada');
});

test('purpose clauses leave subsequent counted movement after sequence boundaries',()=>{
  for(const [purpose,boundary] of [
    ['para nunca cair','e depois'],['para não cair',', depois'],
    ['para nunca cair',', então'],['pra não cair','e em seguida']
  ]){
    const phrase=`Corra por 2 segundos ${purpose} ${boundary} dê três cambalhotas`;
    const {plano,descartes}=t.compileDeterministic(phrase);
    const model=t.parsePlano('correr 2s').map(t.daIA);
    const reconciled=t.normalizePlan(t.reconciliarPlano(model,phrase,t.parse(phrase)));
    assert.deepEqual(descartes,[t.norm(purpose)],phrase);
    for(const plan of [plano,reconciled]){
      assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade]),[
        ['correr','tempo',2],...Array.from({length:3},()=>['cambalhota','imediato',null])
      ],phrase);
    }
  }
});

test('a bare sequence word inside a purpose cannot add a negated tumble',()=>{
  const phrase='corra até a chegada para não ter que depois dar três cambalhotas';
  const {plano,descartes}=t.compileDeterministic(phrase);
  const model=t.parsePlano('correr chegada').map(t.daIA);
  const reconciled=t.normalizePlan(t.reconciliarPlano(model,phrase,t.parse(phrase)));
  assert.deepEqual(descartes,['para nao ter que depois dar tres cambalhotas']);
  for(const plan of [plano,reconciled]){
    assert.deepEqual(plan.map(a=>[a.verbo,a.ate_tipo,a.ate_alvo]),[['correr','alvo','chegada']]);
  }
});

test('custom rhythm counts do not shift later explicit impulse slots',()=>{
  const phrase='ande e pare a cada 2 segundos para repetir 2 vezes. depois pule 3 vezes';
  const p=t.compileDeterministic(phrase).plano;
  assert.equal(p.filter(a=>a.verbo==='pular').length,3);
});

test('only explicit repeat instructions set rhythm cycles, not purpose quantities',()=>{
  for(const [suffix,cycles] of [
    ['para nunca ficar parado por mais de 10 segundos',4],
    ['para não ficar parado por mais de 10 segundos',4],
    ['pra desviar de três obstáculos',4],
    ['para repetir 2 vezes',2],
    ['pra repetir duas vezes',2],
    ['para repetir o ciclo duas vezes',2],
    ['para repetir a sequência inteira três vezes',3],
    ['para repetir o ciclo 2 vezes',2]
  ]){
    const phrase='Corra e espere a cada 2 segundos '+suffix;
    const {plano}=t.compileDeterministic(phrase);
    assert.deepEqual(plano.map(a=>[a.verbo,a.ate_tipo,a.ate_quantidade]),
      Array.from({length:cycles},()=>[['correr','tempo',2],['parar','tempo',2]]).flat(),phrase);
  }
});

test('surplus model lines cannot hide a later explicitly different intensity',()=>{
  const phrase='Pule leve 2 vezes, pule forte';
  const via=t.parsePlano('pular fraco\npular fraco\npular fraco\npular forte').map(t.daIA);
  const p=t.normalizePlan(t.casarContagens(via,phrase));
  assert.deepEqual(p.map(a=>a.intensidade),['fraco','fraco','forte']);
});

test('a modifier referring to the jump is not another jump command',()=>{
  const p=t.compileDeterministic('Pule e mantenha o corpo firme durante o salto').plano;
  assert.equal(p.length,1);
  assert.equal(p[0].equilibrio,'firme');
});

test('numeric repair never overwrites correct model modifiers with fallback defaults',()=>{
  const phrase='Pule fraco 2 vezes, pule normal';
  for(const transport of ['pular fraco\npular normal','pular fraco\npular fraco\npular normal']){
    const via=t.parsePlano(transport).map(t.daIA);
    assert.deepEqual(t.normalizePlan(t.casarContagens(via,phrase)).map(a=>a.intensidade),['fraco','fraco','normal']);
  }
});

test('joined noun and verb jump commands retain both source slots',()=>{
  const phrase='Pule 2 vezes e dê 3 pulos';
  assert.equal(t.compileDeterministic(phrase).plano.length,5);
  const via=t.parsePlano('pular\npular\npular\npular\npular').map(t.daIA);
  assert.equal(t.normalizePlan(t.casarContagens(via,phrase)).length,5);
});

test('surplus model modifier runs cannot replace repeated requested modifiers',()=>{
  const phrase='Pule forte 2 vezes, pule forte';
  const via=t.parsePlano('pular forte\npular forte\npular fraco').map(t.daIA);
  assert.deepEqual(t.normalizePlan(t.casarContagens(via,phrase)).map(a=>a.intensidade),['forte','forte','forte']);
});
test('surplus normal jumps cannot erase careful balance',()=>{
  const phrase='Pule 2 vezes, pule com cuidado';
  const via=t.parsePlano('pular\npular\npular\npular firme').map(t.daIA);
  assert.deepEqual(t.normalizePlan(t.casarContagens(via,phrase)).map(a=>a.equilibrio),['normal','normal','firme']);
});
test('ambiguous expanded AI modifiers are rejected rather than guessed',()=>{
  const phrase='Pule leve 2 vezes, pule forte';
  const via=t.parsePlano('pular\npular\npular').map(t.daIA);
  assert.throws(()=>t.casarContagens(via,phrase),/modificadores/);
});
