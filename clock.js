import {DT} from './engine.js';
export function createClock(step, {maxSteps=8}={}){
  let previous=null, accumulator=0;
  return {
    reset(){previous=null;accumulator=0;},
    advance(now, paused=false){
      if(paused){previous=null;accumulator=0;return 0;}
      if(previous===null){previous=now;return 0;}
      accumulator+=Math.min(Math.max(0,(now-previous)/1000),DT*maxSteps);
      previous=now;
      let count=0;
      while(accumulator+1e-10>=DT && count<maxSteps){
        step(); accumulator-=DT; count++;
      }
      return count;
    }
  };
}
