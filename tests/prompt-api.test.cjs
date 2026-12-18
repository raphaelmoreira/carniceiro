const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');

// Load the actual inline integration, without physics/rendering or a model download.
const html = readFileSync(new URL('../app.js', `file://${__filename}`), 'utf8');
function section(start, end){
  const a = html.indexOf(start), b = html.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `Missing integration section: ${start}`);
  return html.slice(a, b);
}
const shared = readFileSync(new URL('../plan.js', `file://${__filename}`),'utf8').replace(/^export /gm,'');
const compiler = shared + '\nconst {acao,parse,parsePlano,normalizePlan,casarContagens,reconciliarPlano,expandirImpulsos,descAte,schemaFor,SYSTEM_BASE,daIA,norm,parseVerboDesconhecido,inferirVerboDesconhecido}=createPlanTools(MANIFEST);\n' + section('let modelStatus', 'const cv =');
const controls = section("$('baixar').addEventListener", '// conta só palavras');

function harness({api, edge = false, secure = true, policy, fastTimeout = false, manifest = ['chegada']} = {}){
  const elements = new Map();
  const $ = id => {
    if(!elements.has(id)) elements.set(id, {
      textContent:'', innerHTML:'', style:{}, disabled:false, checked:false, value:'',
      classList:{add(){}, remove(){}}, events:{},
      addEventListener(name, fn){ this.events[name] = fn; },
      click(){ return this.events.click?.(); }
    });
    return elements.get(id);
  };
  const ctx = vm.createContext({
    $, console, performance, AbortController, DOMException, clearTimeout,
    setTimeout: (fn, ms) => setTimeout(fn, fastTimeout && ms === 5000 ? 10 : ms),
    isSecureContext:secure, LanguageModel:api,
    navigator:{userAgent:edge ? 'Chrome/159.0.0.0 Edg/159.0.0.0' : 'Chrome/159.0.0.0', platform:'Linux'},
    location:{origin:'https://raphaelmoreira.github.io'},
    document:{featurePolicy:policy, querySelectorAll:() => [], querySelector:() => ({value:'auto'})},
    MANIFEST:manifest, ultimoErroModelo:null, ultimaLatencia:0, latencias:[], blueprint:true
  });
  vm.runInContext('self = window = top = globalThis;', ctx);
  vm.runInContext(compiler + controls + '\nglobalThis.parsePlano=parsePlano;', ctx);
  return {ctx, $, run:js => vm.runInContext(js, ctx)};
}

for(const edge of [false, true]){
  test(`${edge ? 'Edge' : 'Chrome'}: API absent, both download paths safe, deterministic fallback`, async () => {
    const h = harness({edge});
    assert.equal(await h.ctx.checkModel(), 'missing');
    assert.equal(h.$('baixar').style.display, 'none');
    assert.equal(h.$('baixar2').disabled, true);
    await h.$('baixar').click();
    await h.$('baixar2').click();
    await assert.rejects(h.ctx.getSessao(), /Prompt API/);
    const result = await h.ctx.compile('corre');
    assert.equal(result.fonte, 'determinístico (sem IA)');
    assert.equal(result.plano[0].verbo, 'correr');
    await h.$('mdiag').click();
    assert.match(h.$('mout').textContent, edge ? /Edge 159/ : /Chrome\/Chromium 159/);
    assert.match(h.$('mout').textContent, /LanguageModel\s+: AUSENTE/);
    await h.$('mbench').click();
    assert.match(h.$('bench').textContent, /medição só funciona com o modelo pronto/);
  });
}

test('present but unavailable, rejected and timed-out availability are distinct from API absence', async () => {
  for(const [availability, expected] of [
    [() => Promise.resolve('unavailable'), 'unavailable'],
    [() => Promise.reject(new Error('NotSupportedError: test')), 'error'],
    [() => new Promise(() => {}), 'error']
  ]){
    let created = 0;
    const h = harness({fastTimeout:true, api:{availability, create(){ created++; }}});
    assert.equal(await h.ctx.checkModel(), expected);
    assert.equal(h.$('baixar2').disabled, true);
    await h.$('baixar2').click();
    await h.$('mdiag').click();
    assert.equal(created, 0);
    const fallback = await h.ctx.compile('corre');
    assert.match(fallback.fonte, /determinístico/);
    assert.equal(fallback.plano[0].verbo, 'correr');
  }
});

test('insecure context and explicit permission policy never offer downloads', async () => {
  let checked = 0;
  const api = {availability(){ checked++; }, create(){ throw Error('must not create'); }};
  for(const [options, expected] of [
    [{secure:false}, 'insecure'],
    [{policy:{features:() => ['language-model'], allowsFeature:() => false}}, 'blocked']
  ]){
    const h = harness({...options, api});
    assert.equal(await h.ctx.checkModel(), expected);
    assert.equal(h.$('baixar2').disabled, true);
  }
  assert.equal(checked, 0);
});

for(const [edge, progress] of [[false, {loaded:0.5}], [true, {loaded:50, total:100}]]){
  test(`${edge ? 'Edge' : 'Chrome'}: downloadable model, passive diagnostics, correct progress and ready controls`, async () => {
    let state = 'downloadable', created = 0, destroyed = 0;
    const h = harness({edge, api:{
      availability:async () => state,
      create:async ({monitor}) => {
        created++;
        assert.equal(h.$('baixar').disabled, true);
        assert.equal(h.$('baixar2').disabled, true);
        monitor({addEventListener(name, listener){ assert.equal(name, 'downloadprogress'); listener(progress); }});
        assert.equal(h.$('baixar2').textContent, 'baixando 50%');
        state = 'available';
        return {destroy(){ destroyed++; }};
      }
    }});
    assert.equal(await h.ctx.checkModel(), 'downloadable');
    assert.equal(h.$('baixar2').disabled, false);
    await h.$('mdiag').click();
    assert.equal(created, 0, 'Diagnosing must not create sessions or download');
    await h.$(edge ? 'baixar2' : 'baixar').click();
    assert.equal(created, 1);
    assert.equal(destroyed, 1);
    assert.equal(h.run('modelStatus'), 'available');
    assert.equal(h.$('baixar2').disabled, true);
    assert.equal(h.$('baixar2').textContent, 'Modelo pronto');
  });
}

test('already-downloading model can be monitored and concurrent clicks do not create duplicate sessions', async () => {
  let release, created = 0;
  const h = harness({api:{
    availability:async () => 'downloading',
    create:() => { created++; return new Promise(resolve => { release = resolve; }); }
  }});
  await h.ctx.checkModel();
  assert.equal(h.$('baixar2').textContent, 'Acompanhar download');
  const first = h.$('baixar').click();
  await h.$('baixar2').click();
  assert.equal(created, 1);
  release({destroy(){}});
  await first;
});

test('download failure releases both controls and shows a readable error', async () => {
  const h = harness({api:{availability:async () => 'downloadable', create:async () => { throw Error('NotAllowedError'); }}});
  await h.ctx.checkModel();
  await h.$('baixar2').click();
  assert.equal(h.$('baixar').disabled, false);
  assert.equal(h.$('baixar2').disabled, false);
  assert.match(h.$('mout').textContent, /NotAllowedError/);
  assert.match(h.$('mout').textContent, /continua disponível sem IA/);
  assert.match(h.$('modelNotice').textContent, /continuar jogando sem ela/);
});

test('player model help keeps raw errors and automatic diagnostics in blueprint', async () => {
  const h = harness({api:{create:async () => ({}), availability:async () => { throw Error('NotAllowedError: technical detail'); }}});
  h.ctx.blueprint=false;
  await h.$('mrever').click();
  assert.match(h.$('mdica').textContent, /continuar jogando sem ela/);
  assert.doesNotMatch(h.$('mdica').textContent, /NotAllowedError/);
  assert.doesNotMatch(h.$('baixar2').title, /NotAllowedError/);
  assert.equal(h.$('mout').textContent,'');
  h.ctx.blueprint=true;
  await h.$('mrever').click();
  assert.match(h.$('mdica').textContent, /NotAllowedError/);
  assert.match(h.$('mout').textContent, /NotAllowedError/);
});

for(const edge of [false, true]){
  for(const schema of [false, true]){
    test(`${edge ? 'Edge' : 'Chrome'}: real compiler accepts ${schema ? 'schema JSON' : 'compact output'} without silently falling back`, async () => {
      let calls = 0;
      const resposta = schema ? JSON.stringify([
        {verbo:'correr', intensidade:'normal', equilibrio:'normal', ate_tipo:'passos', ate_quantidade:8, ate_alvo:'nenhum'},
        {verbo:'pular', intensidade:'forte', equilibrio:'normal', ate_tipo:'imediato', ate_quantidade:0, ate_alvo:'nenhum'},
        {verbo:'correr', intensidade:'normal', equilibrio:'normal', ate_tipo:'alvo', ate_quantidade:0, ate_alvo:'chegada'}
      ]) : 'correr 8p\npular forte\ncorrer chegada';
      const h = harness({edge, api:{availability:async () => 'available', create:async () => ({
        prompt:async (text, options) => {
          calls++;
          assert.equal(!!options.responseConstraint, schema);
          return resposta;
        }, destroy(){}
      })}});
      h.$('usarSchema').checked = schema;
      await h.ctx.checkModel();
      const result = await h.ctx.compile('corre 8 passos, pula forte e corre até a chegada');
      assert.match(result.fonte, edge ? /^IA local do Edge/ : /^IA local/);
      assert.equal(h.ctx.ultimoErroModelo, null);
      assert.deepEqual(Array.from(result.plano, a => a.verbo), ['correr','pular','correr']);
      assert.equal(result.plano[0].ate_tipo, 'passos');
      assert.equal(result.plano[0].ate_quantidade, 8);
      assert.equal(result.plano[2].ate_alvo, 'chegada');
      assert.equal(calls, 1);
    });
  }
}

test('T6 and T7 use the explicit step ordinal and destination instead of Nano defaults',async()=>{
  const cases=[
    ['Corre e na oitava passada pula alto. depois corre até a chegada','correr beirada\npular alto\ncorrer chegada'],
    ['Corre e na oitava passada pula alto. depois corre até a chegada','correr 3p\npular alto\ncorrer beirada'],
    ['Corre 8 passos, pula com força e corre até a chegada','correr passos\npular maximo\ncorrer beirada']
  ];
  for(const [phrase,response] of cases){
    const h=harness({manifest:['beirada','chegada'],api:{availability:async()=>'available',create:async()=>({
      prompt:async()=>response,destroy(){}
    })}});
    const result=await h.ctx.compile(phrase);
    assert.match(result.fonte,/^IA local/);
    assert.deepEqual(Array.from(result.plano,a=>[a.verbo,a.ate_tipo,a.ate_quantidade,a.ate_alvo]),[
      ['correr','passos',8,null],['pular','imediato',null,null],['correr','alvo',null,'chegada']
    ]);
  }
});

test('compact conditions cover steps, strokes and decimal seconds', () => {
  const h = harness();
  const result = h.ctx.parsePlano('correr 8p\nrastejar 11b\nparar 1.5s');
  assert.deepEqual(Array.from(result, a => [a.ate_tipo, a.ate_quantidade]),
    [['passos',8],['bracadas',11],['tempo',1.5]]);
});

test('Edge step counts override seconds even when the model interprets other actions differently', async () => {
  const h = harness({edge:true, api:{availability:async () => 'available', create:async () => ({
    prompt:async () => 'correr 1s\npular\nrastejar 20b', destroy(){}
  })}});
  for(const steps of [1,8]){
    const phrase = `Corre ${steps} passos, dá um pulão, depois se abaixo e vai se arrastando por 20 abraçadas até chegar.`;
    const result = await h.ctx.compile(phrase);
    assert.match(result.fonte, /^IA local do Edge/);
    assert.deepEqual(Array.from(result.plano, a => [a.verbo,a.ate_tipo,a.ate_quantidade]), [
      ['correr','passos',steps], ['pular','imediato',null], ['rastejar','bracadas',20]
    ]);
  }
});

test('Edge repairs the first run in the reported phrase even when other actions differ', async () => {
  const phrase = 'Corre 8 passos e dá um pulão e depois sai correndo.';
  for(const middle of ['pular forte\n','pular forte\nparar 1s\n','']){
    const h = harness({edge:true, api:{availability:async () => 'available', create:async () => ({
      prompt:async () => 'correr 8s\n'+middle+'correr', destroy(){}
    })}});
    const result = await h.ctx.compile(phrase);
    assert.match(result.fonte, /^IA local do Edge/);
    const runs=Array.from(result.plano).filter(a=>a.verbo==='correr');
    assert.deepEqual(runs.map(a=>[a.ate_tipo,a.ate_quantidade]),[['passos',8],['sempre',null]]);
  }
});

test('malformed or invalid JSON is rejected and the full compiler falls back safely', async () => {
  const h = harness({api:{availability:async () => 'available', create:async () => ({
    prompt:async () => '[{"verbo":"voar"}]', destroy(){}
  })}});
  for(const resposta of ['[]', '[null]', '[1]', '[{"verbo":"voar"}]', '[invalid']){
    assert.equal(h.ctx.parsePlano(resposta), null);
  }
  h.$('usarSchema').checked = true;
  const result = await h.ctx.compile('corre 8 passos');
  assert.equal(result.fonte, 'determinístico (IA falhou)');
  assert.equal(result.plano[0].ate_quantidade, 8);
  assert.match(h.ctx.ultimoErroModelo, /plano de ações válido/);
});

test('unknown model verbs stay out of the executable plan in either transport, including on cache hits',async()=>{
  const cases=[
    ['vai dançando sem parar','? dançar',false,'dançar'],
    ['voa até B','? voar chegada',false,'voar'],
    ['voa até B',JSON.stringify([{verbo:'desconhecido',desconhecido:'voar',
      intensidade:'normal',equilibrio:'normal',ate_tipo:'sempre',ate_quantidade:0,ate_alvo:'nenhum'}]),true,'voar']
  ];
  for(const [phrase,response,schema,verb] of cases){
    let calls=0;
    const h=harness({api:{availability:async()=>'available',create:async()=>({
      prompt:async()=>{calls++;return response;},destroy(){}
    })}});
    h.$('usarSchema').checked=schema;
    for(let i=0;i<2;i++){
      const result=await h.ctx.compile(phrase);
      assert.equal(result.plano.length,0);
      assert.equal(result.verboDesconhecido,verb);
      assert.match(result.fonte,i===0 ? /^IA local/ : /cache/);
      assert.equal(h.ctx.ultimoErroModelo,null);
    }
    assert.equal(calls,1);
  }
});

test('each uncached model compilation gets an independent session and destroys it',async()=>{
  let created=0,destroyed=0;
  const h=harness({api:{availability:async()=>'available',create:async()=>{
    created++;let used=false;
    return {prompt:async()=>{assert.equal(used,false);used=true;return 'correr 3p';},destroy(){destroyed++;}};
  }}});
  await h.ctx.compile('corre 3 passos');
  await h.ctx.compile('corre 4 passos');
  assert.equal(created,2);assert.equal(destroyed,2);
  await h.ctx.compile('corre 3 passos');
  assert.equal(created,2,'accepted same-mode phrase uses cache');
  h.$('usarSchema').checked=true;
  await h.ctx.compile('corre 3 passos');
  assert.equal(created,3,'schema transport has a different cache entry');
});

test('clearing game data confirms first, purges the plan cache and destroys the warm session',async()=>{
  let created=0, destroyed=0;
  const h=harness({api:{
    availability:async()=> 'available',
    create:async()=>{
      created++;
      return {clone:async()=>({prompt:async()=> 'correr',destroy(){}}),destroy(){destroyed++;}};
    }
  }});
  h.ctx.pintaPalavras=()=>true;
  h.ctx.confirm=()=>false;
  assert.doesNotMatch((await h.ctx.compile('corre')).fonte,/cache/);
  await h.$('limparDados').click();
  assert.match((await h.ctx.compile('corre')).fonte,/cache/);
  assert.equal(destroyed,0);

  h.ctx.confirm=()=>true;
  await h.$('limparDados').click();
  assert.equal(h.run('cachePlano.size'),0);
  assert.equal(h.run('sessao'),null);
  assert.equal(destroyed,1);
  assert.equal(h.$('limparStatus').textContent,'Pronto: cache do jogo apagado.');
  assert.doesNotMatch((await h.ctx.compile('corre')).fonte,/cache/);
  assert.equal(created,2);
});
test('clonable pristine sessions are reused only as bases, never prompted',async()=>{
  let clones=0,destroyed=0;
  const h=harness({api:{availability:async()=>'available',create:async()=>({
    prompt(){throw Error('base must never be prompted');},
    clone:async()=>{clones++;return {prompt:async()=> 'pular',destroy(){destroyed++;}};},destroy(){}
  })}});
  await h.ctx.compile('pula');
  await h.ctx.compile('salta');
  assert.equal(clones,2);assert.equal(destroyed,2);
});
test('cancellation aborts inference instead of silently running the fallback',async()=>{
  let entered,destroyed=0;
  const ready=new Promise(resolve=>entered=resolve);
  const h=harness({api:{availability:async()=>'available',create:async()=>({
    prompt:()=>{entered();return new Promise(()=>{});},destroy(){destroyed++;}
  })}});
  const pending=h.ctx.compile('corre');
  await ready;
  h.run('cancelarIA()');
  await assert.rejects(pending,{name:'AbortError'});
  assert.equal(destroyed,1);
});
test('generation change destroys a late created session and rejects stale work',async()=>{
  let release,started,destroyed=0;
  const ready=new Promise(resolve=>started=resolve);
  const h=harness({api:{availability:async()=>'available',create:()=>{started();return new Promise(resolve=>release=resolve);}}});
  const pending=h.ctx.compile('corre');
  await ready;h.run('modelGeneration++');
  release({destroy(){destroyed++;}});
  await assert.rejects(pending,{name:'AbortError'});
  assert.equal(destroyed,1);
});

test('rejected AI plans are not cached and the same order can retry the model',async()=>{
  let calls=0;
  const h=harness({api:{availability:async()=>'available',create:async()=>({
    prompt:async()=>{calls++;return calls===1?Array(13).fill('correr 8p').join('\n'):'correr 8p';},destroy(){}
  })}});
  const first=await h.ctx.compile('corre 8 passos');
  assert.match(first.fonte,/determinístico/);
  const second=await h.ctx.compile('corre 8 passos');
  assert.match(second.fonte,/^IA local/);
  assert.equal(calls,2);
});

test('Edge rejects an unrelated first plan and caches only the successful retry for the exact order',async()=>{
  const phrase='anda 8 passos e dá um pulão e corre, corre, corre sem parar.';
  const prompts=[];
  const h=harness({edge:true, api:{availability:async()=>'available',create:async()=>({
    prompt:async text=>{
      prompts.push(text);
      return prompts.length===1 ? 'cambalhota\ncambalhota' : 'andar 8p\npular forte\ncorrer\ncorrer\ncorrer';
    },destroy(){}
  })}});
  const first=await h.ctx.compile(phrase);
  assert.equal(first.fonte,'determinístico (IA falhou)');
  assert.match(h.ctx.ultimoErroModelo,/não corresponde/);
  assert.ok(first.plano.every(a=>a.verbo!=='cambalhota'));
  const second=await h.ctx.compile(phrase);
  assert.match(second.fonte,/^IA local do Edge .*\(chamada 2\)$/);
  assert.doesNotMatch(second.fonte,/cache/);
  assert.deepEqual(Array.from(second.plano,a=>a.verbo),['andar','pular','correr','correr','correr']);
  assert.equal(second.plano[0].ate_quantidade,8);
  assert.match((await h.ctx.compile(phrase)).fonte,/cache/);
  await h.ctx.compile(phrase.toUpperCase());
  assert.deepEqual(prompts,[phrase,phrase,phrase.toUpperCase()]);
});

test('Edge accepts a model pause when jumping is explicitly negated',async()=>{
  const h=harness({edge:true, api:{availability:async()=>'available',create:async()=>({
    prompt:async()=> 'parar 2s',destroy(){}
  })}});
  const result=await h.ctx.compile('Espere por 2 segundos sem pular');
  assert.match(result.fonte,/^IA local do Edge/);
  assert.equal(h.ctx.ultimoErroModelo,null);
  assert.deepEqual(Array.from(result.plano,a=>[a.verbo,a.ate_tipo,a.ate_quantidade]),[['parar','tempo',2]]);
});

test('the source restores counted tumbles missing from an otherwise matching model plan',async()=>{
  for(const [phrase,response,verbs] of [
    ['corra e de três canbalhotas.','correr',['correr','cambalhota','cambalhota','cambalhota']],
    ['corra e de três canbalhotas.','correr\ncambalhota',['correr','cambalhota','cambalhota','cambalhota']],
    ['corra e de três canbalhotas.','correr\npular\ncambalhota',['correr','cambalhota','cambalhota','cambalhota']],
    ['pule e dê três cambalhotas','pular\ncambalhota',['pular','cambalhota','cambalhota','cambalhota']],
    ['Dê dois pulos e corra','correr',['pular','pular','correr']],
    ['corra e não dê três canbalhotas','correr',['correr']],
    ['corra 3 passos, sem dar três cambalhotas','correr 3p',['correr']],
    ['corra 3 passos, sem fazer três canbalhópas','correr 3p',['correr']]
  ]){
    const h=harness({edge:true,api:{availability:async()=>'available',create:async()=>({
      prompt:async()=>response,destroy(){}
    })}});
    const result=await h.ctx.compile(phrase);
    assert.match(result.fonte,/^IA local do Edge/);
    assert.deepEqual(Array.from(result.plano,a=>a.verbo),verbs,phrase);
  }
});

test('session status updates preserve its blueprint-only visibility',()=>{
  const h=harness();
  h.ctx.pintaSessao();
  assert.match(h.$('sessao').className,/blueprint-only/);
  h.run('sessao={}');h.ctx.pintaSessao();
  assert.match(h.$('sessao').className,/blueprint-only/);
});
