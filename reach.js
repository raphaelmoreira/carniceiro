import {run,acao} from './sim.js';
import {FASES} from './levels.js';
const level = FASES.find(f=>f.id==='piloto');
console.log('=== alcance real do pulo (fronteiras da acao "pular") ===');
for(const inten of ['fraco','normal','forte','maximo']){
  for(const n of [4,5,6]){
    // fase sem buraco no caminho: mede o pulo puro depois de N passadas
    const plano=[acao('correr','normal','normal','passos',n), acao('pular',inten),
                 acao('parar','normal','normal','tempo',1)];
    const r=run(plano,{level,semVao:true});
    const alc = (r.xIni[1]!=null && r.xFim[1]!=null) ? r.xFim[1]-r.xIni[1] : null;
    console.log(`${inten.padEnd(7)} apos ${n} passadas: decola=${String(r.xIni[1]).padStart(4)} pousa=${String(r.xFim[1]).padStart(4)} alcance=${String(alc).padStart(4)}px  (${r.status[1]})`);
  }
}
console.log('\n=== velocidade de corrida por intensidade (x apos 6 passadas) ===');
for(const inten of ['fraco','normal','forte','maximo']){
  const r=run([acao('correr',inten,'normal','passos',6), acao('parar','normal','normal','tempo',.5)],{level});
  console.log(`correr ${inten.padEnd(7)}: x=${r.xFim[0]}  em ${r.dur[0]}s  (${r.status[0]})`);
}
