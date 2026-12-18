import {FASES,attemptTimeLimit} from './levels.js';
import {createPlanTools} from './plan.js';
import {createSimulation,DT} from './engine.js';
export const {acao}=createPlanTools(Object.keys(FASES[0].zones));
export function run(plano,opts={}){
  const level=structuredClone(opts.level || FASES[0]);
  if(opts.semVao) level.obstaculos=level.obstaculos.filter(o=>o.tipo!=='vao');
  const simulation=createSimulation(level,plano);
  for(let frame=0;frame<(attemptTimeLimit(level)+1)/DT && simulation.state().running;frame++) simulation.step();
  const {P,elapsed,runner,ev,verdict,totals}=simulation.state();
  return {verdict,t:+elapsed.toFixed(2),status:runner?.status || [],dur:runner?.dur || [],
    xIni:runner?.xIni || [],xFim:runner?.xFim || [],x:Math.round(P.pelvis.x),passos:ev.passo,
    totalPassos:totals.passos,totals,simulation};
}
