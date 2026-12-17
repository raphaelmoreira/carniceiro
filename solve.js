import {run,acao} from './sim.js';
import {FASES} from './levels.js';
const level = FASES.find(f=>f.id==='piloto');
const F = (v,i,t,q,a) => acao(v,i,'normal',t,q,a);
const casos = {
  'T1 original (quarta, alto=forte, com cambalhota)':
    [F('correr','normal','passos',4), F('pular','forte'), F('cambalhota','forte'), F('correr','normal','alvo',null,'chegada')],
  'quinta passada, resto igual':
    [F('correr','normal','passos',5), F('pular','forte'), F('cambalhota','forte'), F('correr','normal','alvo',null,'chegada')],
  'quarta passada, pula com tudo (maximo)':
    [F('correr','normal','passos',4), F('pular','maximo'), F('cambalhota','forte'), F('correr','normal','alvo',null,'chegada')],
  'quinta passada, sem cambalhota':
    [F('correr','normal','passos',5), F('pular','forte'), F('correr','normal','alvo',null,'chegada')],
  'quarta + maximo, sem cambalhota':
    [F('correr','normal','passos',4), F('pular','maximo'), F('correr','normal','alvo',null,'chegada')],
  'corre com tudo, quinta passada, pula alto':
    [F('correr','maximo','passos',5), F('pular','forte'), F('correr','normal','alvo',null,'chegada')],
};
for(const [nome,plano] of Object.entries(casos)){
  const r=run(plano,{level});
  const j=plano.findIndex(a=>a.verbo==='pular');
  const alc=(r.xIni[j]!=null&&r.xFim[j]!=null)?r.xFim[j]-r.xIni[j]:null;
  console.log(`${nome}\n   ${r.verdict.padEnd(26)} t=${r.t}s  decola=${r.xIni[j]} pousa=${r.xFim[j]} alcance=${alc}\n`);
}
