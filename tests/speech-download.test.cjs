const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');

const page = readFileSync(new URL('../index.html', `file://${__filename}`), 'utf8');
const html = readFileSync(new URL('../app.js', `file://${__filename}`), 'utf8');
const source = html.slice(html.indexOf('const Rec = window.SpeechRecognition'),
  html.indexOf("$('falar').addEventListener"));

function harness({install = async () => true, available = async () => 'downloadable', installSupported = true} = {}){
  const elements = new Map(), timers = new Map();
  let now = 0, nextTimer = 0;
  const calls = {install:0, start:0};
  const $ = id => {
    if(!elements.has(id)) elements.set(id, {
      textContent:'', innerHTML:'', hidden:true, disabled:false,
      classList:{add(){}, remove(){}}
    });
    return elements.get(id);
  };
  class Recognition{
    static available = available;
    start(){ calls.start++; this.onstart?.(); }
  }
  if(installSupported) Recognition.install = options => { calls.install++; return install(options); };
  const ctx = vm.createContext({
    $, window:{SpeechRecognition:Recognition}, Date:{now:() => now},
    setInterval(fn){ const id = ++nextTimer; timers.set(id, fn); return id; },
    clearInterval(id){ timers.delete(id); }
  });
  vm.runInContext(source, ctx);
  return {ctx, $, calls, timers, advance(ms){ now += ms; for(const fn of timers.values()) fn(); }};
}

test('pending speech installation shows indeterminate progress, elapsed time and blocks duplicates', async () => {
  let finish;
  const h = harness({install:options => {
    assert.deepEqual(Array.from(options.langs), ['pt-BR']);
    return new Promise(resolve => { finish = resolve; });
  }});
  const pending = h.ctx.baixarPacoteVoz('pt-BR');
  assert.equal(h.$('vozDownload').hidden, false);
  assert.equal(h.$('falar').disabled, true);
  assert.match(h.$('voz').textContent, /pt-BR/);
  assert.equal(h.$('vozTempo').textContent, 'Tempo decorrido: 0s');
  // No value attribute means real indeterminate progress, not a fabricated percent.
  const progress = page.match(/<progress\b[^>]*id="vozProgresso"[^>]*>/)?.[0];
  assert.ok(progress);
  assert.doesNotMatch(progress, /\bvalue\s*=/);
  h.advance(61000);
  assert.equal(h.$('vozTempo').textContent, 'Tempo decorrido: 1min 1s');
  assert.equal(await h.ctx.baixarPacoteVoz('pt-BR'), false);
  await h.ctx.iniciarVoz();
  assert.equal(h.calls.install, 1);
  assert.equal(h.calls.start, 0);
  finish(true);
  assert.equal(await pending, true);
  assert.equal(h.$('vozDownload').hidden, true);
  assert.equal(h.$('falar').disabled, false);
  assert.equal(h.$('falar').textContent, 'Falar');
  assert.equal(h.timers.size, 0);
  assert.match(h.$('voz').textContent, /instalado/);
  await h.ctx.iniciarVoz();
  assert.equal(h.calls.start, 1);
  assert.equal(h.calls.install, 1);
});

for(const [name, install, message] of [
  ['refused', async () => false, /não instalou/],
  ['rejected', async () => { throw new Error('rede indisponível'); }, /rede indisponível/]
]){
  test(`speech installation ${name} restores controls, keeps the error and can be retried`, async () => {
    let failed = false;
    const h = harness({install:() => {
      if(failed) return true;
      failed = true;
      return install();
    }});
    await h.ctx.iniciarVoz();
    assert.equal(h.calls.start, 0, 'Failure must not start recognition with a null language mode');
    assert.equal(h.$('vozDownload').hidden, true);
    assert.equal(h.$('falar').disabled, false);
    assert.equal(h.timers.size, 0);
    assert.match(h.$('voz').textContent, message);
    await h.ctx.iniciarVoz();
    assert.equal(h.calls.install, 2);
    assert.equal(h.calls.start, 0);
    await h.ctx.iniciarVoz();
    assert.equal(h.calls.start, 1);
    assert.equal(h.timers.size, 0);
  });
}

test('missing speech installer fails readably without starting a timer or recognition', async () => {
  const h = harness({installSupported:false});
  await h.ctx.iniciarVoz();
  assert.match(h.$('voz').textContent, /não oferece instalação/);
  assert.equal(h.calls.start, 0);
  assert.equal(h.timers.size, 0);
  assert.equal(h.$('falar').disabled, false);
});

test('finishing installation preserves a draft and waits for another click before listening', async () => {
  let finish;
  const h = harness({install:() => new Promise(resolve => { finish = resolve; })});
  const pending = h.ctx.iniciarVoz();
  await new Promise(setImmediate);
  assert.equal(h.$('vozDownload').hidden, false);
  h.$('frase').value = 'correr oito passos e saltar';
  finish(true);
  await pending;
  assert.equal(h.calls.start, 0);
  assert.equal(h.$('frase').value, 'correr oito passos e saltar');
  assert.equal(h.$('falar').disabled, false);
  assert.equal(h.$('vozDownload').hidden, true);
  assert.match(h.$('voz').textContent, /Clique em Falar/);
  await h.ctx.iniciarVoz();
  assert.equal(h.calls.start, 1);
  assert.equal(h.calls.install, 1);
});

test('an installed language pack starts recognition without showing download progress', async () => {
  const h = harness({available:async () => 'available'});
  await h.ctx.iniciarVoz();
  assert.equal(h.calls.start, 1);
  assert.equal(h.calls.install, 0);
  assert.equal(h.$('vozDownload').hidden, true);
  assert.equal(h.timers.size, 0);
});
