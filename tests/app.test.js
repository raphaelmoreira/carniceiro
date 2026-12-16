import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as levels from '../levels.js';
import * as plan from '../plan.js';
import * as engine from '../engine.js';
import * as clock from '../clock.js';

// Exercise app wiring without a real browser, audio service or model.
test('app boots without AI, executes the shared engine, and switching views preserves the attempt',async()=>{
  const elements=new Map(),frames=[];
  const make=()=>({
    value:'',textContent:'',innerHTML:'',dataset:{},style:{},className:'',disabled:false,checked:false,
    events:{},classList:{add(){},remove(){},toggle(){}},
    addEventListener(name,callback){this.events[name]=callback;},
    setAttribute(){},appendChild(){},
    getContext(){return new Proxy({},{get:()=>()=>{}});}
  });
  const get=id=>{if(!elements.has(id))elements.set(id,make());return elements.get(id);};
  get('frase').value=levels.FASES[0].example;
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
  await get('run').events.click();
  const before=vm.runInContext('simulation',ctx);
  get('viewMode').events.click();
  assert.equal(document.body.dataset.mode,'blueprint');
  assert.equal(vm.runInContext('simulation',ctx),before);
  const frame=frames.shift();
  for(let n=0;n<=400;n++)frame(n*1000/60);
  assert.match(get('hVerdict').textContent,/^chegou/);
  assert.ok(get('plan').innerHTML.includes('correr'));
  get('reset').events.click();
  assert.equal(get('src').textContent,'—');
  assert.equal(get('erro').textContent,'');
  get('viewMode').events.click();
  assert.equal(document.body.dataset.mode,'player');
  get('fase').events.change({target:{value:'1'}});
  assert.equal(vm.runInContext('simulation.levelId',ctx),'vao-bloco');
  get('example').events.click();
  assert.equal(get('frase').value,levels.FASES[1].example);
});
