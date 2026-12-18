export const GROUND = 500;
export const START_X = 150;
export const FRAME_WIDTH = 1800;
const TUTORIAL_FINISH_X = FRAME_WIDTH - START_X;
export const FASES = [
  {
    id:'reta', version:2, nome:'Fase 1', tutorial:true, cameraFixa:true,
    example:'Corre 3 passos e corre até a chegada',
    folga:9,
    obstaculos: [],
    prazoTentativa:90,
    limiteDireita:FRAME_WIDTH-16,
    zones: { chegada:{x0:TUTORIAL_FINISH_X,x1:TUTORIAL_FINISH_X+120,aberta:true} }
  },
  {
    id:'piloto', version:1, example:'Corre 8 passos, pula com força e corre até a chegada', nome: 'Piloto · 1 vão',
    folga: 6,
    obstaculos: [{tipo:'vao', x0:900, x1:1060, fundo:GROUND+150, espinhos:true}],
    zones: { beirada:{x0:800,x1:900}, chegada:{x0:1580,x1:1700,aberta:true} }
  },
  {
    id:'vao-bloco', version:1, example:'Corre 4 passos, pula forte, rasteja até chegada', nome: 'Vão + bloco',
    folga: 6,
    obstaculos: [{tipo:'vao',  x0:700,  x1:820,  fundo:GROUND+150, espinhos:true},
                 // bloco a meia altura: sólido de GROUND-vao para cima.
                 // Correndo ele bate; só passa rastejando.
                 {tipo:'teto', x0:1150, x1:1350, vao:22}],
    zones: { bloco:{x0:1060,x1:1150}, chegada:{x0:1580,x1:1700,aberta:true} }
  },
  {
    id:'dois-vaos', version:1, example:'Corre 4 passos, pula forte e corre até chegada', nome: 'Dois vãos',
    folga: 6,
    obstaculos: [{tipo:'vao', x0:620, x1:740,  fundo:GROUND+150, espinhos:true},
                 {tipo:'vao', x0:1150,x1:1280, fundo:GROUND+150, espinhos:true}],
    zones: { chegada:{x0:1580,x1:1700,aberta:true} }
  },
];


export const wordBudget = level => 4 + 4*level.obstaculos.length + (level.folga ?? 5);
export const attemptTimeLimit = level => level.prazoTentativa ?? 30;
export const wordCount = text => (text.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
export function validateLevel(level){
  if(!level || !/^[a-z0-9-]+$/.test(level.id) || !Number.isInteger(level.version) || level.version < 1 ||
    typeof level.nome !== 'string' || !Number.isFinite(level.folga) || level.folga < 0 ||
    !Array.isArray(level.obstaculos) || !level.zones?.chegada) throw Error('Fase inválida');
  for(const o of level.obstaculos){
    if(!['vao','teto'].includes(o.tipo) || !Number.isFinite(o.x0) || !Number.isFinite(o.x1) ||
      o.x0 < 20 || o.x1 <= o.x0 || (o.tipo==='vao' ? !(o.fundo > GROUND) : !(o.vao > 0 && o.vao < GROUND)))
      throw Error('Obstáculo inválido');
  }
  for(const [name,z] of Object.entries(level.zones)){
    if(!/^[a-z][a-z0-9_-]*$/.test(name) || !Number.isFinite(z.x0) || !Number.isFinite(z.x1) ||
       z.x1 <= z.x0) throw Error('Alvo inválido');
  }
  return level;
}
FASES.forEach(validateLevel);
