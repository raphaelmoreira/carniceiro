export const VERBOS      = ['correr','andar','parar','agachar','rastejar','pular','cambalhota'];
export const IMPULSIVOS  = new Set(['pular','cambalhota']);
export const INTENS      = ['fraco','normal','forte','maximo'];
export const EQUIL       = ['descuidado','normal','firme'];
export const ATE         = ['passos','bracadas','tempo','alvo','sempre','imediato'];

// acoplamento: teto de equilíbrio por intensidade
export const TETO = {fraco:'firme', normal:'firme', forte:'normal', maximo:'descuidado'};
export function aplicarTeto(intensidade, equilibrio){
  const teto = TETO[intensidade] || 'firme';
  return EQUIL.indexOf(equilibrio) > EQUIL.indexOf(teto) ? teto : equilibrio;
}

export const MULT_INT   = {fraco:.55, normal:.85, forte:1.15, maximo:1.6};
export const GANHO_EQ   = {descuidado:.028, normal:.095, firme:.205};
export const IMPULSO_V  = {fraco:8.7, normal:12.0, forte:14.8, maximo:17.6};
export const TIMEOUT    = 8.0;

// Ação contínua sem condição, e que NÃO é a última: o jogador escreveu uma
// sequência ("corre, pula e corre"), não uma ordem infinita. Ela ganha um valor
// padrão curto e passa adiante. Só a última ação herda "sempre" de verdade.
// Toda ação tem que aparecer na tela. Sem piso de duração, uma condição já
// verdadeira no primeiro frame fecha a ação instantaneamente e ela encavala na
// seguinte — o jogador vê menos ações do que escreveu.
export const DURACAO_MINIMA = 0.22;      // contínuas
export const DURACAO_MINIMA_IMPULSO = 0.28;

export const PADRAO_CICLOS = 3;      // passadas ou braçadas quando não foi dito
export const PADRAO_VAGO_ALEATORIO = false;   // true = o boneco chuta entre 2 e 6
export const VEL_ESPERADA = {correr:220, andar:85, rastejar:45, parar:1, agachar:1};


export const MAX_INPUT = 1000, MAX_ACTIONS = 12, MAX_QUANTITY = 60;
export function createPlanTools(MANIFEST,{tutorial=false}={}){
function schemaFor(manifest){
  // SEM tipos-união. `number|null` e `string|null` com null no enum forçam
  // backtracking na decodificação restrita e foi o que levou 206s no Nano.
  // Sentinelas no lugar: 0 para quantidade inexistente, "nenhum" para alvo.
  return {
    type:'array', minItems:1, maxItems:12,
    items:{
      type:'object',
      properties:{
        verbo:         {type:'string', enum:[...VERBOS,'desconhecido']},
        desconhecido: {type:'string', description:'Infinitivo do verbo não suportado, apenas se verbo for desconhecido.'},
        intensidade:   {type:'string', enum:INTENS},
        equilibrio:    {type:'string', enum:EQUIL},
        ate_tipo:      {type:'string', enum:ATE, description:'Use passos for passos/passadas; use tempo for segundos, never for passos.'},
        ate_quantidade:{type:'integer', minimum:0, maximum:60},
        ate_alvo:      {type:'string', enum:[...manifest, 'nenhum']}
      },
      required:['verbo','intensidade','equilibrio','ate_tipo','ate_quantidade','ate_alvo'],
      additionalProperties:false
    }
  };
}

// traduz as sentinelas de volta
function daIA(a){
  const q = (a.ate_quantidade === 0 || a.ate_quantidade == null) ? null : a.ate_quantidade;
  const alvo = (!a.ate_alvo || a.ate_alvo === 'nenhum') ? null : a.ate_alvo;
  return acao(a.verbo, a.intensidade, a.equilibrio, a.ate_tipo, q, alvo);
}

const SYSTEM_BASE = `Traduza a ordem do jogador em ações de um boneco de palito.
Responda UMA LINHA por ação, o mais curto possível, nada mais.

Linha: verbo [intensidade] [condição]

verbo: correr andar parar agachar rastejar pular cambalhota
intensidade: omita se for normal. Senão: fraco, forte, maximo
condição: Np (N passos) | Nb (N braçadas) | Ns (N segundos) | ALVOS | vazio
          Use o nome do alvo exatamente como está acima, sem mais nada.
pular e cambalhota: deixe vazio para um impulso. Para repetir até um ALVO,
escreva UMA linha com esse ALVO, sem listar cada impulso.

Traduza, não resolva. Ignore justificativas ("pra não cair no espinho").
NUNCA invente nada. Sem número dito, a ação não leva contagem. Sem intensidade
dita, a intensidade é normal e você a omite. Copiar valor de exemplo é erro grave.
Repetição vale para QUALQUER verbo, contínuo ou não: se o jogador escreveu o
verbo N vezes, saem N linhas. "corre, corre" são duas linhas de correr, não uma.
Nunca funda linhas repetidas achando que é ênfase.
Só não repita para expressar contagem: "corre 8 passos" vira UMA linha
"correr 8p", nunca "correr 8s". Em JSON, use ate_tipo "passos" e
ate_quantidade 8; "tempo" é para segundos, não para passos.
Se a ordem pede um movimento que o boneco não sabe fazer, NÃO substitua por
nenhum dos 7 verbos. Responda só "? INF", com o verbo pedido no infinitivo.
Em JSON, retorne um único item com verbo "desconhecido" e o infinitivo no
campo "desconhecido". Nunca responda vazio.

Exemplos (os números aqui são destes exemplos, não do jogador):

"vai dançando sem parar"
? dançar

"voa até o outro lado"
? voar

"anda até a ponta, espera três segundos e salta com tudo"
andar ALVO1
parar 3s
pular maximo

"se arrasta onze braçadas e levanta devagar"
rastejar 11b
andar fraco

"dá um mortal carpado triplo"
pular forte
cambalhota forte
cambalhota forte

"vai andando sem pressa"
andar fraco

"pula, pula, pula"
pular
pular
pular

"corre, corre, pula"
correr
correr
pular`;

/* ============================================================
   3. COMPILADOR — parser determinístico
   ============================================================ */
const ORDINAIS = {primeira:1,primeiro:1,segunda:2,segundo:2,terceira:3,terceiro:3,
  quarta:4,quarto:4,quinta:5,quinto:5,sexta:6,sexto:6,setima:7,'sétima':7,oitava:8};
const RE_PASSO_ORDINAL = new RegExp('\\bn[ao] ('+Object.keys(ORDINAIS).join('|')+') (?:passada|passo)\\b');
const NUMPAL = {uma:1,um:1,duas:2,dois:2,tres:3,'três':3,quatro:4,cinco:5,seis:6,sete:7,oito:8};
const NUMEXT = {um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,
                oito:8,nove:9,dez:10};
const RE_DURACAO = new RegExp('\\b(?:em|por|durante) (\\d+(?:\\.\\d+)?|'+Object.keys(NUMEXT).join('|')+') segundos?\\b');
const RE_CICLOS = new RegExp('\\b(?:\\d+|'+Object.keys(NUMPAL).join('|')+') (?:passadas?|passos?|bracadas?)\\b');

const norm = s => s.toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/\s+/g,' ').trim();

const CAMBALHOTA = 'ca[mn]balho[tp]as?';
const PADROES_VERBO = [
  [new RegExp('\\b(?:'+CAMBALHOTA+'\\b|(?:cambalhot|mortal|rolament|estrel|pirueta|giro)\\w*)'), 'cambalhota'],
  [/\b(pul|salt)\w*/, 'pular'],                    // pula, pulo, pulão, pulinho, salta, saltão
  [/\b(rastej|arrast|engatinh)\w*/, 'rastejar'],
  [/\b(agach|abaix|encolh)\w*/, 'agachar'],
  [/\bpar(a|e|ar|ando|ada)\b|\besper(a|e|ar|ando)\b|\b(?:fic(?:a|ar)|fique) (?:parad[oa]s?|imove(?:l|is))\b/, 'parar'],
  [/\b(corr|correndo)/, 'correr'],
  [/\b(and|caminh|levant|marcha)\w*|\bavanc(?:a|e|ar|ando)\b/, 'andar'],
];
const NEGACAO_ISOLADA = '(?:nem|nunca)';
const PREFIXO_NEGADO = '\\b(?:nao|sem|'+NEGACAO_ISOLADA+') ';
const RE_NEGACAO_ISOLADA = new RegExp('^'+NEGACAO_ISOLADA+' ');
const IMPULSO_NEGADO = PREFIXO_NEGADO+'(?:da|de|dar|faca|faz|fazer) (?:(?:\\d+|'+Object.keys(NUMEXT).join('|')+') )?';
const RE_VERBO = PADROES_VERBO.map(([re,verbo])=>
  [new RegExp('(?<!'+PREFIXO_NEGADO+(IMPULSIVOS.has(verbo) ? '|'+IMPULSO_NEGADO : '')+')(?:'+re.source+')'),verbo]);
const RE_VERBO_NEGADO = new RegExp('(?!sem parar\\b)'+PREFIXO_NEGADO+
  '(?:'+PADROES_VERBO.map(([re])=>re.source).join('|')+')|'+IMPULSO_NEGADO+
  '(?:'+PADROES_VERBO.filter(([,verbo])=>IMPULSIVOS.has(verbo)).map(([re])=>re.source).join('|')+')','g');
const RE_CONTINUO = /\b(?:sem (?:parar|pausas?|interrupcao|interrupcoes)|continuamente|continu[ae] (?:correndo|andando|caminhando|rastejando))\b/;
const RE_INT = [
  [/muito rapid|igual (um )?doid|com tudo|\btudo\b|maxim|desesperad|o mais rapido|voado/, 'maximo'],
  [/com forca|\bforte\b|\balto\b|\brapid|acelera|com vontade|\w+[ãa]o\b/, 'forte'],   // pulão, corridão
  [/fraco|devagar|lentament|com calma|\bleve\b|sem pressa|tranquil|\w+inho\b|\w+zinho\b/, 'fraco'],
];
const RE_EQ = [
  [/com cuidado|cuidadosament|com equilibri|firme|com jeito/, 'firme'],
  [/descuidado|sem medo|doid|desesperad|desengoncad|de qualquer jeito/, 'descuidado'],
];
const PONTO = /(?<!\d)\.|\.(?!\d)/;
const MARCADOR_SEQUENCIA = /depois\b|entao\b|em seguida\b|ai\b(?= )/;
const SEQUENCIA = new RegExp(PONTO.source+'|\\b(?:'+MARCADOR_SEQUENCIA.source+')|\\be entao\\b');
const RE_CLAUSE_BREAK = new RegExp('[,;]+|'+SEQUENCIA.source);
// cláusulas de propósito — descartadas
// "para" só é preposição de propósito quando seguido de verbo no infinitivo ou
// de artigo. "aí para" é o VERBO parar — engolir isso apaga uma instrução inteira.
const INICIO_PROPOSITO = /\bpra\b|\bpara (?:que\b|n[ãa]o\b|nunca\b|\w+r\b)|\bporque\b|\bpois\b|\bja que\b|\bde modo a\b|\ba?fim de\b/;
const FIM_PROPOSITO = '[,;]|'+PONTO.source+'|\\be (?:'+MARCADOR_SEQUENCIA.source+')';
const RE_PROPOSITO = new RegExp('(?:'+INICIO_PROPOSITO.source+')(?:(?!'+FIM_PROPOSITO+').)*','g');
const RE_REPETICOES_RITMO = new RegExp('^(?:para|pra) repetir (?:[a-z]+ )*?(\\d+|'+Object.keys(NUMEXT).join('|')+') (?:vezes|vez)\\b');
const RE_COORDENACAO = /\be\s+/;
const RE_NEGATION_CLAUSE_BREAK = new RegExp(RE_CLAUSE_BREAK.source+'|'+RE_COORDENACAO.source);
const iniciaComMovimentoNegado = trecho => RE_NEGACAO_ISOLADA.test(trecho) && trecho.search(RE_VERBO_NEGADO)===0;

function splitClauses(t){
  return t.split(RE_CLAUSE_BREAK)
          .map(s=>s.trim()).filter(Boolean).flatMap(cl=>{
            const parts=cl.split(RE_COORDENACAO),out=[];
            for(const part of parts){
              const previous=out.at(-1);
              const command=part.replace(/^(?:da|de|faca|faz)\s+(?:(?:\d+|uma?|duas?|dois|tres|quatro|cinco|seis|sete|oito|nove|dez)\s+)?/,'');
              const repeated=previous && RE_VERBO.some(([re])=>re.test(previous) && command.match(re)?.index===0);
              const verbo=RE_VERBO.find(([re])=>command.match(re)?.index===0)?.[1];
              const novoDestino=previous && verbo && (RE_DURACAO.test(previous) ||
                (IMPULSIVOS.has(verbo) && RE_CICLOS.test(previous))) &&
                MANIFEST.some(alvo=>alvoExplicitoEm(part,alvo));
              if(!previous || iniciaComMovimentoNegado(part) ||
                 iniciaComMovimentoNegado(previous) || repeated || novoDestino) out.push(part);
              else out[out.length-1]=previous+' e '+part;
            }
            return out;
          });
}

function acao(verbo, intensidade='normal', equilibrio='normal', ate_tipo='sempre', ate_quantidade=null, ate_alvo=null){
  let corrigida = null;   // guarda o motivo, não só o fato
  // Sem responseConstraint nada garante o enum: a IA já inventou "alucinada".
  // Coage e marca, em vez de cair em default silencioso.
  if(!VERBOS.includes(verbo)){ corrigida = `verbo "${verbo}" não existe → correr`; verbo='correr'; }
  if(!INTENS.includes(intensidade)){ corrigida = `intensidade "${intensidade}" não existe → normal`; intensidade='normal'; }
  if(!EQUIL.includes(equilibrio)){ corrigida = `equilíbrio "${equilibrio}" não existe → normal`; equilibrio='normal'; }
  if(!ATE.includes(ate_tipo)){ corrigida = `ate_tipo "${ate_tipo}" não existe → sempre`; ate_tipo='sempre'; }
  if(ate_alvo && !MANIFEST.includes(ate_alvo)){ corrigida = `alvo "${ate_alvo}" não existe nesta fase`; ate_alvo=null; }
  let repetir = 1;
  if(IMPULSIVOS.has(verbo)){
    // "pula 2 vezes" é contagem de REPETIÇÃO, não condição de término
    if(ate_tipo!=='alvo' || !ate_alvo){
      if(ate_quantidade > 1) repetir = Math.min(60, Math.round(ate_quantidade));
      ate_tipo='imediato'; ate_alvo=null;
    }
    ate_quantidade=null;
  }
  // parado ele nunca dá passo nem braçada: essas condições nunca fechariam
  // condição de contagem ou tempo sem quantidade não significa nada e fecharia
  // na primeira ocorrência. A IA erra isso: vira 'sempre' e fica marcado no painel.
  if(['passos','bracadas','tempo'].includes(ate_tipo) && !(ate_quantidade > 0)){
    corrigida = `${ate_tipo} sem quantidade → sempre`;
    ate_tipo = 'sempre'; ate_quantidade = null;
  }
  if(ate_tipo === 'alvo' && !ate_alvo){ corrigida = 'alvo sem destino → sempre'; ate_tipo = 'sempre'; }
  // rede de seguranca: condicao de ciclo tem que casar com o verbo
  if(ate_tipo==='passos' && verbo==='rastejar'){ corrigida = 'passos em rastejar → braçadas'; ate_tipo='bracadas'; }
  if(ate_tipo==='bracadas' && (verbo==='correr'||verbo==='andar')){ corrigida = 'braçadas em ' + verbo + ' → passos'; ate_tipo='passos'; }
  if(verbo==='parar' || verbo==='agachar'){
    // parado ele não dá passo, não dá braçada e não chega a alvo nenhum:
    // qualquer uma dessas condições só fecharia por prazo. Vira pausa curta.
    if(ate_tipo==='passos' || ate_tipo==='bracadas' || ate_tipo==='alvo' || ate_tipo==='sempre'){
      corrigida = `${ate_tipo} em ${verbo} é impossível → pausa de 1,5s`;
      ate_tipo='tempo'; ate_quantidade = 1.5; ate_alvo=null;
    }
  }
  return {verbo, intensidade, equilibrio:aplicarTeto(intensidade,equilibrio),
          ate_tipo, ate_quantidade, ate_alvo, corrigida, repetir};
}

function expressaoAlvo(alvo, flags){
  const prefixo = '\\bate (?:[ao]s? )?';
  const fim = '(?:fim|final)';
  const qualificador = ' d[ao]s?';
  const fimDaFase = fim+'(?:'+qualificador+' (?:fase|percurso|caminho)|(?!'+qualificador+'\\b))';
  const nome = alvo==='chegada' ? '(?:chegada|(?:ponto )?b|'+fimDaFase+')' : alvo;
  return new RegExp(prefixo+'(?:'+nome+'|'+fim+qualificador+' '+alvo+')\\b', flags);
}
const alvoExplicitoEm = (texto, alvo) => expressaoAlvo(alvo).test(texto);
const ocultarChegada = texto => MANIFEST.includes('chegada')
  ? texto.replace(expressaoAlvo('chegada','g'),match=>' '.repeat(match.length)) : texto;

function parse(frase){
  const raw = norm(frase).replace(/(\d),(\d)/g,'$1.$2');
  const descartes = [];
  const contagens = [];

  const limpo = raw.replace(RE_PROPOSITO, m => {
    descartes.push(m.trim());
    const repeticoes=m.match(RE_REPETICOES_RITMO)?.[1];
    if(repeticoes) contagens.push(NUMEXT[repeticoes] ?? +repeticoes);
    return ' ';
  });

  const plano = [], alvosExplicitos = [];
  let continuo;
  for(const cl of splitClauses(limpo)){
    const movimentos = ocultarChegada(cl);
    if(iniciaComMovimentoNegado(cl) && !RE_VERBO.some(([re])=>re.test(movimentos))) continue;
    // intensidade / equilíbrio da cláusula
    let intensidade='normal', equilibrio='normal';
    for(const [re,v] of RE_INT) if(re.test(movimentos)){ intensidade=v; break; }
    for(const [re,v] of RE_EQ)  if(re.test(cl)){ equilibrio=v;  break; }

    // ritmo: "a cada N segundos" com dois verbos → desenrola
    const ritmo = cl.match(/a cada (\d+) segundos?/);
    if(ritmo){
      const per = +ritmo[1];
      const vs = [];
      for(const [re,v] of RE_VERBO) if(re.test(movimentos) && !IMPULSIVOS.has(v) && !vs.includes(v)) vs.push(v);
      if(!vs.length && !RE_VERBO.some(([re])=>re.test(movimentos))) continue;
      const par = vs.length>=2 ? vs.slice(0,2).reverse() : [vs[0]||'andar','parar'];
      const vezes = contagens.length ? contagens.shift() : 4;
      if(vezes > 6) throw Error("Ritmo excede 12 ações");
      for(let i=0;i<vezes;i++)
        for(const v of par) plano.push(acao(v,intensidade,equilibrio,'tempo',per));
      continue;
    }

    // verbos presentes na cláusula, em ordem de aparição
    const achados = [];
    for(const [re,v] of RE_VERBO){
      const m = movimentos.match(re);
      if(m) achados.push({v, i:m.index});
    }
    if(!achados.length) continue;
    achados.sort((a,b)=>a.i-b.i);

    // condição de término da cláusula
    let ate_tipo='sempre', qtd=null, alvo=null, alvoExplicito, alvoIndex;
    let m;
    if((m = cl.match(RE_PASSO_ORDINAL))){ ate_tipo='passos'; qtd=ORDINAIS[m[1]]; }
    else if((m = cl.match(/(\d+) (?:passadas?|passos?)\b/)))       { ate_tipo='passos'; qtd=+m[1]; }
    else if((m = cl.match(new RegExp('\\b('+Object.keys(NUMPAL).join('|')+') (?:passadas?|passos?)\\b')))) { ate_tipo='passos'; qtd=NUMPAL[m[1]]; }
    else if((m = cl.match(/(\d+) bracadas?/)))                      { ate_tipo='bracadas'; qtd=+m[1]; }
    else if((m = cl.match(new RegExp('\\b('+Object.keys(NUMPAL).join('|')+') bracadas?')))) { ate_tipo='bracadas'; qtd=NUMPAL[m[1]]; }
    else if((m = cl.match(RE_DURACAO)))                            { ate_tipo='tempo'; qtd=NUMEXT[m[1]] ?? +m[1]; }
    else {
      const destinos = MANIFEST.filter(n => alvoExplicitoEm(cl,n));
      alvoExplicito = destinos.length===1 ? destinos[0] : undefined;
      if(alvoExplicito) alvoIndex=cl.search(expressaoAlvo(alvoExplicito));
      alvo = alvoExplicito || MANIFEST.find(n => new RegExp('\\b'+n+'\\b').test(cl)) || null;
      if(alvo) ate_tipo='alvo';
    }

    // A condição vai para o verbo COMPATÍVEL com ela: `bracadas` só fecha
    // rastejando, `passos` só correndo ou andando. No verbo errado, deadlock.
    const compat = (v, i) => ate_tipo==='bracadas' ? v==='rastejar'
                      : ate_tipo==='passos'   ? (v==='correr'||v==='andar')
                      : ate_tipo==='alvo'     ? (v==='correr'||v==='andar'||v==='rastejar'||
                                                 (i<alvoIndex && IMPULSIVOS.has(v)))
                      : !IMPULSIVOS.has(v);
    let iCond = achados.reduce((acc,a,i)=> compat(a.v,a.i) ? i : acc, -1);
    const alvoSeguro = alvoExplicito && RE_VERBO.filter(([,v])=>IMPULSIVOS.has(v)===IMPULSIVOS.has(achados[iCond]?.v))
      .flatMap(([re,v])=>[...movimentos.matchAll(new RegExp(re.source,'g'))].filter(m=>compat(v,m.index))).length===1;
    if(iCond < 0) iCond = achados.map(a=>a.v).reduce((acc,v,i)=> IMPULSIVOS.has(v) ? acc : i, -1);
    achados.forEach((a, k) => {
      if(k === iCond){
        const passo = acao(a.v,intensidade,equilibrio,ate_tipo,qtd,alvo);
        if(alvoSeguro && passo.ate_tipo==='alvo') alvosExplicitos.push(plano.length);
        if(tutorial && passo.ate_tipo==='sempre' && RE_CONTINUO.test(cl)) continuo=passo;
        plano.push(passo);
      }
      else if(IMPULSIVOS.has(a.v)){
        const passo=acao(a.v,intensidade,equilibrio);
        if(tutorial && RE_CONTINUO.test(cl) && ate_tipo==='sempre') continuo=passo;
        plano.push(passo);
      }
      else if(a.v==='parar' || a.v==='agachar')
                               plano.push(acao(a.v,intensidade,equilibrio,'tempo',1));
      else                     plano.push(acao(a.v,intensidade,equilibrio,'passos',
                                                ate_tipo==='passos'?qtd:2));
    });
  }
  const continuoAteChegada = continuo && plano.at(-1)===continuo && MANIFEST.includes('chegada') ? plano.length-1 : -1;
  if(continuoAteChegada>=0){
    continuo.ate_tipo='alvo';
    continuo.ate_alvo='chegada';
  }
  return {plano, descartes, alvosExplicitos, continuoAteChegada};
}

function parsePlano(txt){
  if(!txt) return null;
  const t = String(txt).replace(/```\w*/g, '').trim();
  // responseConstraint produz JSON, não o formato compacto do prompt padrão.
  if(t.startsWith('[')){
    try{
      const plano = JSON.parse(t);
      return Array.isArray(plano) && plano.length > 0 && plano.length <= 12 && plano.every(a =>
        a && typeof a === 'object' && VERBOS.includes(a.verbo) && INTENS.includes(a.intensidade) &&
        EQUIL.includes(a.equilibrio) && ATE.includes(a.ate_tipo) &&
        Number.isInteger(a.ate_quantidade) && a.ate_quantidade >= 0 && a.ate_quantidade <= 60 &&
        [...MANIFEST, 'nenhum'].includes(a.ate_alvo)) ? plano : null;
    }catch(e){ return null; }
  }
  const abreviacoes = {p:'passos', b:'bracadas', s:'tempo'};
  const out = [];

  for(let linha of t.split('\n')){
    linha = linha.replace(/^[-*\d.)\s]+/, '').trim().toLowerCase();
    if(!linha) continue;

    if(linha.includes('|')){
      const p = linha.split('|').map(x => x.trim());
      if(p.length >= 4 && VERBOS.includes(p[0])){
        const q = parseFloat(p[4]);
        out.push({verbo:p[0], intensidade:p[1], equilibrio:p[2], ate_tipo:p[3],
                  ate_quantidade: isNaN(q) ? 0 : q,
                  ate_alvo: (!p[5] || p[5] === '-') ? 'nenhum' : p[5]});
      }
      continue;
    }

    const toks = linha.split(/[\s,;]+/).filter(Boolean);
    const verbo = VERBOS.find(v => toks[0] === v || toks[0].startsWith(v.slice(0,5)));
    if(!verbo) continue;

    const a = {verbo, intensidade:'normal', equilibrio:'normal',
               ate_tipo:'sempre', ate_quantidade:0, ate_alvo:'nenhum'};
    for(const tk of toks.slice(1)){
      if(INTENS.includes(tk)){ a.intensidade = tk; continue; }
      if(EQUIL.includes(tk)){ a.equilibrio = tk; continue; }
      const m = tk.match(/^(\d+(?:\.\d+)?)\s*([pbs])$/);
      if(m){ a.ate_tipo = abreviacoes[m[2]]; a.ate_quantidade = parseFloat(m[1]); continue; }
      if(MANIFEST.includes(tk)){ a.ate_tipo = 'alvo'; a.ate_alvo = tk; continue; }
    }
    out.push(a);
  }
  return out.length ? out : null;
}

function parseVerboDesconhecido(txt){
  const t=String(txt ?? '').replace(/```\w*/g,'').trim().toLowerCase();
  let verbo;
  if(t.startsWith('[')){
    try{
      const items=JSON.parse(t);
      if(items.length===1 && items[0]?.verbo==='desconhecido') verbo=items[0].desconhecido;
    }catch{ return null; }
  }else{
    verbo=t.match(/^(?:\?[ \t]*|(?:verbo )?desconhecido:[ \t]*)(\p{L}+)(?=[ \t.!?]|$)[^\n]*$/u)?.[1]
      ?? t.match(/^(\p{L}+)(?:\s*\?)?[.!]?$/u)?.[1];
  }
  return typeof verbo==='string' && /^\p{L}+(?:ar|er|ir|or)$/u.test(verbo) &&
    !VERBOS.includes(verbo) && !PADROES_VERBO.some(([re])=>re.test(norm(verbo))) ? verbo : null;
}

function inferirVerboDesconhecido(frase){
  for(const trecho of frase.toLowerCase().normalize('NFC').split(RE_NEGATION_CLAUSE_BREAK)){
    const t=trecho.replace(/^(?:[\s!.?]*(?:por\s+(?:favor|gentileza|obséquio)|por|favor|ei|olá|você|boneco|se)(?!\p{L}))+[\s!.?]*/u,'');
    const movimento=t.match(/^[\s!.?]*(?:ir|vai|vá)(?!\p{L})(?:\s+(?:se\s+)?(?!por\b)(\p{L}+(?:ando|endo|indo|ar|er|ir|or))(?!\p{L}))?/u);
    const verbo=movimento ? movimento[1] ?? 'ir' : t.match(/^[\s!.?]*(\p{L}+)/u)?.[1];
    if(!verbo) continue;
    const normalizado=norm(verbo);
    if(/^(?:nao|sem|nem|nunca)$/.test(normalizado) || PADROES_VERBO.some(([re])=>re.test(normalizado))) continue;
    if(/(?:ando|endo|indo)$/u.test(verbo)) return verbo.slice(0,-3)+'r';
    if(/(?:ar|er|ir|or)$/u.test(verbo)) return verbo;
    if(/(?:[^aeiouáéíóúãõ]e|oe)$/u.test(verbo)) return verbo.replace(/nce$/u,'nçe').slice(0,-1)+'ar';
    if(/[ae]$/u.test(verbo)) return verbo+'r';
    return verbo;
  }
  return '';
}

// "pula 3" vira três ações de pular: o executor só sabe executar uma por vez.
function expandirImpulsos(plano){
  const out = [];
  for(const a of plano){
    const n = a.repetir || 1;
    for(let k=0;k<n;k++){
      const c = {...a, repetir:1};
      if(n > 1) c.preenchido = `repetição ${k+1} de ${n}`;
      out.push(c);
    }
  }
  return out;
}

// A LLM erra número com frequência: troca 7 por 8, ou descarta a contagem e põe
// um alvo no lugar. Reconciliamos as contagens com o texto cru, sem substituir
// condições de passos que o modelo já declarou, salvo um ordinal que marca o salto.
const RE_PULAR = RE_VERBO.find(([,v])=>v==='pular')[0];
const RE_ORDINAL_COMMAND_BREAK = new RegExp(';+|'+SEQUENCIA.source+'|'+RE_PULAR.source);
const RE_SALTO_ORDINAL = RE_PASSO_ORDINAL.source +
  '(?=,?\\s+(?:(?:da|de) um[a]? )?' + RE_PULAR.source + ')';
const UNIDADE_CAMBALHOTA = new RegExp('^(?:'+CAMBALHOTA+'|pirueta|mortal)');
const RE_CONTAGEM = new RegExp(
  '(\\d+(?:[.,]\\d+)?|' + Object.keys(NUMEXT).join('|') + ')\\s*' +
  '(passos?|passadas?|bra[cç]adas?|segundos?|'+CAMBALHOTA+'\\b|piruetas?|morta(?:l|is)\\b(?! carpad[oa]s?\\b)|pulos?|saltos?|vezes|vez)|' +
  RE_SALTO_ORDINAL,
  'gi');
const RE_STEP_CLAUSE_BREAK = new RegExp(RE_CLAUSE_BREAK.source +
  '|\\be\\s+(?=' + [...RE_VERBO.map(([re])=>re.source),'(?:da|de|faca|faz)\\b'].join('|') + ')','g');
const RE_COUNT_ONLY_PREFIX = /^(?:(?:so|somente|apenas|por|durante|exatamente)\b\s*)*$/;
const isStepVerb = verbo => verbo==='correr' || verbo==='andar';

function findCountVerb(text, last=true){
  const movimentos=ocultarChegada(text);
  let result=null;
  for(const [re,verbo] of RE_VERBO)
    for(const match of movimentos.matchAll(new RegExp(re.source,'g')))
      if(!result || (last ? match.index>result.index : match.index<result.index))
        result={verbo,index:match.index,end:match.index+match[0].length};
  return result;
}

function stepCountContext(text,start,end){
  const prefix=text.slice(0,start),clauses=[];
  let offset=0;
  for(const delimiter of prefix.matchAll(RE_STEP_CLAUSE_BREAK)){
    clauses.push(prefix.slice(offset,delimiter.index));
    offset=delimiter.index+delimiter[0].length;
  }
  const before=prefix.slice(offset).trim();
  const leading=findCountVerb(before);
  if(isStepVerb(leading?.verbo)) return {verbo:leading.verbo,end};

  const after=text.slice(end).split(RE_STEP_CLAUSE_BREAK,1)[0];
  const trailing=findCountVerb(after,false);
  if(isStepVerb(trailing?.verbo)) return {verbo:trailing.verbo,end:end+trailing.end};

  if(RE_COUNT_ONLY_PREFIX.test(before)){
    for(let i=clauses.length-1;i>=0;i--){
      const previous=findCountVerb(clauses[i]);
      if(previous) return {verbo:isStepVerb(previous.verbo) ? previous.verbo : null,end};
    }
  }
  return {verbo:null,end};
}

function contagensDaFrase(f){
  const out = [];
  const normalized=norm(f);
  const text=normalized.replace(RE_PROPOSITO,match=>' '.repeat(match.length));
  const stepText=text.replace(/(\d),(\d)/g,'$1.$2');
  for(const m of text.matchAll(RE_CONTAGEM)){
    const prefix=text.slice(0,m.index);
    const clausePrefix=prefix.split(RE_NEGATION_CLAUSE_BREAK).at(-1);
    const negado=[...(clausePrefix+m[0]).matchAll(RE_VERBO_NEGADO)].findLast(match=>match.index<clausePrefix.length);
    if(negado && negado.index>(findCountVerb(clausePrefix)?.index ?? -1)) continue;
    const ordinal = m[3];
    const n = ordinal ? ORDINAIS[ordinal] : /^\d/.test(m[1]) ? Number(m[1].replace(',','.')) : NUMEXT[m[1]];
    const u = ordinal ? 'passos' : m[2];
    let tipo;
    if(/^passo|^passada/.test(u))            tipo = 'passos';
    else if(/^brac/.test(u))                 tipo = 'bracadas';
    else if(/^segundo/.test(u))              tipo = 'tempo';
    else if(UNIDADE_CAMBALHOTA.test(u))      tipo = 'rep:cambalhota';
    else if(/^pulo|^salto/.test(u))          tipo = 'rep:pular';
    else                                     tipo = 'rep:*';
    if(n > 0){
      // Bind a number to the verb the player attached it to, not merely to
      // the first compatible action emitted by the model.
      const end=m.index+m[0].length;
      if(tipo==='passos'){
        const context=stepCountContext(stepText,m.index,end);
        const sourceIndex=context.verbo ? parse(normalized.slice(0,context.end)).plano.length-1 : -1;
        const trechoOrdinal=ordinal ? stepText.slice(0,m.index).split(RE_ORDINAL_COMMAND_BREAK).at(-1) : '';
        out.push({n,tipo,verbo:context.verbo,sourceIndex,ordinal,trechoOrdinal});
        continue;
      }
      const verbo=tipo==='rep:pular' ? 'pular' : tipo==='rep:cambalhota' ? 'cambalhota'
        : findCountVerb(prefix)?.verbo ?? null;
      const sourceIndex=parse(normalized.slice(0,end)).plano.length-1;
      out.push({n,tipo,verbo,sourceIndex});
    }
  }
  return out;
}

function combina(a, c){
  if(c.verbo && c.verbo!==a.verbo) return false;
  if(c.tipo.startsWith('rep:')){
    if(!IMPULSIVOS.has(a.verbo)) return false;
    return c.tipo === 'rep:*' || c.tipo === 'rep:' + a.verbo;
  }
  if(IMPULSIVOS.has(a.verbo)) return false;
  if(a.verbo === 'parar' || a.verbo === 'agachar') return c.tipo === 'tempo';
  return true;
}

function gruposPorVerbo(actions){
  const out=[];
  actions.forEach((action,index)=>{
    const previous=out.at(-1);
    if(previous?.verbo===action.verbo) previous.items.push({action,index});
    else out.push({verbo:action.verbo,items:[{action,index}]});
  });
  return out;
}

const slotsComTempo = (nums, source) => new Set(nums
  .filter(c=>c.tipo==='tempo' && c.verbo===source[c.sourceIndex]?.verbo).map(c=>c.sourceIndex));

function casarContagens(plano, frase, collapseRepetitions=true, nums=contagensDaFrase(frase)){
  if(nums.some(c=>c.n>MAX_QUANTITY)) throw Error('Contagens podem ter até 60 unidades');
  if(!nums.length) return plano;
  const source=parse(frase).plano;
  const timedSlots=slotsComTempo(nums,source);

  const applyCount=(a,c)=>{
    if(collapseRepetitions && a.ate_tipo==='passos' && !c.ordinal) return a;
    if(c.tipo.startsWith('rep:')){
      a.ate_tipo='imediato'; a.ate_alvo=null;
      a.repetir=c.n;
      return a;
    }
    const tipo=a.verbo==='rastejar' && c.tipo==='passos' ? 'bracadas'
      : (a.verbo==='correr'||a.verbo==='andar') && c.tipo==='bracadas' ? 'passos' : c.tipo;
    if(tipo==='passos' && timedSlots.has(c.sourceIndex)) return a;
    if(a.ate_tipo!==tipo || a.ate_quantidade!==c.n)
      a.corrigida='contagem explícita: '+c.n+' '+c.tipo;
    a.ate_tipo=tipo;a.ate_quantidade=c.n;a.ate_alvo=null;
    return a;
  };
  if(!collapseRepetitions){
    // The fallback already has source-order slots: never merge them.
    for(const c of nums){
      const a=plano[c.sourceIndex];
      if(a && combina(a,c)) applyCount(a,c);
    }
    return plano;
  }

  const sourceGroups=gruposPorVerbo(source),emittedGroups=gruposPorVerbo(plano),out=[];
  // The model can recognize instructions outside the fallback vocabulary.
  // Never collapse its groups across a pause or another action absent from
  // the source parser. Match step actions by occurrence when none are missing
  // or added for that verb.
  if(sourceGroups.map(g=>g.verbo).join('|')!==emittedGroups.map(g=>g.verbo).join('|')){
    const matched=new Map();
    for(const verbo of ['correr','andar']){
      const sourceSlots=source.map((a,i)=>a.verbo===verbo ? i : -1).filter(i=>i>=0);
      const modelSlots=plano.map((a,i)=>a.verbo===verbo ? i : -1).filter(i=>i>=0);
      if(sourceSlots.length!==modelSlots.length) continue;
      sourceSlots.forEach((sourceIndex,i)=>matched.set(sourceIndex,modelSlots[i]));
    }
    const actions=plano.slice();
    for(const c of nums){
      if(c.tipo!=='passos' || source[c.sourceIndex]?.verbo!==c.verbo) continue;
      const index=matched.get(c.sourceIndex);
      if(index!==undefined) actions[index]=applyCount({...actions[index]},c);
    }
    return actions;
  }
  let cursor=0;
  for(const emitted of emittedGroups){
    const match=sourceGroups.findIndex((group,index)=>index>=cursor && group.verbo===emitted.verbo);
    if(match<0){out.push(...emitted.items.map(x=>x.action));continue;}
    cursor=match+1;
    const requested=sourceGroups[match];
    const counts=nums.filter(c=>requested.items.some(item=>item.index===c.sourceIndex));
    if(IMPULSIVOS.has(emitted.verbo) && counts.some(c=>c.tipo.startsWith('rep:'))){
      // Reconcile a whole consecutive impulse group against source slots.
      // Explicit counts and separate uncounted orders both retain their place;
      // surplus model lines are consumed, not left behind as extra jumps.
      let modifierCursor=0;
      requested.items.forEach((item,slot)=>{
        const count=counts.find(c=>c.sourceIndex===item.index && combina(item.action,c));
        let template=emitted.items[Math.min(slot,emitted.items.length-1)].action;
        if(requested.items.length>1 && emitted.items.length!==requested.items.length){
          // Expanded/surplus output has no stable positional slot mapping.
          // Select only an actually emitted matching modifier; if unavailable,
          // reject this ambiguous AI plan and let the deterministic fallback run.
          const matching=emitted.items.findIndex((candidate,index)=>index>=modifierCursor &&
            candidate.action.intensidade===item.action.intensidade &&
            candidate.action.equilibrio===item.action.equilibrio);
          if(matching<0) throw Error('Não foi possível reconciliar os modificadores das repetições');
          modifierCursor=matching;
          template=emitted.items[matching].action;
        }
        const a={...template,repetir:count?.n || 1};
        if(count){
          applyCount(a,count);
          a.corrigida='repetições explícitas: '+count.n;
        }
        out.push(a);
      });
    }else{
      const actions=emitted.items.map(x=>({...x.action}));
      for(const c of counts){
        if(c.ordinal && requested.items.length!==actions.length) continue;
        const slot=requested.items.findIndex(item=>item.index===c.sourceIndex);
        const a=actions[Math.min(slot,actions.length-1)];
        if(a && combina(a,c)) applyCount(a,c);
      }
      out.push(...actions);
    }
  }
  return out;
}

function reduzirAcoesExcedentes(plano, base, nums){
  const source=base.plano;
  const requested=gruposPorVerbo(source), emitted=gruposPorVerbo(plano);
  const targetSlots=new Set(base.alvosExplicitos);
  const finish=requested.at(-1);
  const missingFinish=requested.length===emitted.length+1 && emitted.at(-1)?.verbo==='pular' &&
    finish.verbo===emitted.at(-2)?.verbo && finish.items.length===1 && targetSlots.has(finish.items[0].index);
  if((!missingFinish && requested.length!==emitted.length) ||
     emitted.some((g,i)=>g.verbo!==requested[i].verbo)) return plano;
  const countSlots=new Set(nums.filter(c=>!c.tipo.startsWith('rep:') &&
    source[c.sourceIndex] && combina(source[c.sourceIndex],c)).map(c=>c.sourceIndex));
  const timedSlots=slotsComTempo(nums,source);
  let mixedBeforeJump=false;
  const candidates=emitted.map(({items},i)=>{
    const actions=items.map(item=>item.action);
    const slots=requested[i].items, first=actions[0];
    const impulsivo=IMPULSIVOS.has(first.verbo);
    const semCondicao=impulsivo ? 'imediato' : 'sempre';
    if(impulsivo && slots.length===1 && actions.length>1 && targetSlots.has(slots[0].index)){
      const alvo=slots[0].action.ate_alvo;
      if(actions.every(a=>a.intensidade===first.intensidade && a.equilibrio===first.equilibrio &&
        a.repetir===1 && (a.ate_tipo==='imediato' || (a.ate_tipo==='alvo' && a.ate_alvo===alvo))))
        return [first];
    }
    if(actions.length<=slots.length || first.ate_tipo!==semCondicao ||
       first.ate_quantidade!=null || first.ate_alvo!=null || first.repetir!==1 ||
       !slots.every(({index})=>countSlots.has(index) || targetSlots.has(index))) return null;
    const fields=Object.entries(first);
    const igual = a=>fields.every(([k,v])=>a[k]===v);
    if(actions.every(igual)) return actions.slice(0,slots.length);

    const [{index,action}]=slots, last=actions.at(-1);
    const ordinal = slots.length===1 && !timedSlots.has(index) && nums.find(c=>c.ordinal && c.tipo==='passos' &&
      c.sourceIndex===index && c.verbo===action.verbo && action.ate_tipo==='passos' &&
      c.n===action.ate_quantidade);
    if(!ordinal) return null;
    const terminal = (last.ate_tipo==='alvo' && last.ate_alvo && last.ate_quantidade==null &&
      !alvoExplicitoEm(ordinal.trechoOrdinal,last.ate_alvo)) ||
      (last.ate_tipo==='passos' && last.ate_quantidade===action.ate_quantidade && last.ate_alvo==null);
    if(terminal &&
       igual({...last,ate_tipo:'sempre',ate_quantidade:null,ate_alvo:null}) && actions.slice(0,-1).every(igual)){
      if(i===emitted.length-2) mixedBeforeJump=true;
      return [first];
    }
    return null;
  });
  if(missingFinish && (!mixedBeforeJump ||
     emitted.some((g,i)=>i!==emitted.length-2 && g.items.length!==requested[i].items.length))) return plano;
  const actions=emitted.flatMap(({items,verbo},i)=>{
    const needsTarget=requested[i].items.some(({index})=>!countSlots.has(index));
    const targetsMatch=!needsTarget || emitted.every((g,j)=>g.verbo!==verbo ||
      !!candidates[j] || g.items.length===requested[j].items.length);
    return candidates[i] && targetsMatch ? candidates[i] : items.map(item=>item.action);
  });
  if(missingFinish) actions.push(finish.items[0].action);
  return actions;
}

function alinharImpulsosContados(plano, source, nums){
  const requested=gruposPorVerbo(source), emitted=gruposPorVerbo(plano);
  const emittedVerbs=new Set(emitted.map(g=>g.verbo));
  const temPulo=source.some(a=>a.verbo==='pular');
  let cursor=0;
  const repaired=[];
  for(const {verbo,items} of requested){
    const contado=IMPULSIVOS.has(verbo) && items.every(({action,index})=>
      nums.some(c=>c.sourceIndex===index && c.tipo.startsWith('rep:') && combina(action,c)));
    if(contado && verbo==='cambalhota' && !temPulo &&
       emitted[cursor]?.verbo==='pular' && emitted[cursor+1]?.verbo===verbo) cursor++;
    if(emitted[cursor]?.verbo===verbo){
      repaired.push(...emitted[cursor++].items.map(({action})=>action));
    }else if(contado && !emittedVerbs.has(verbo)){
      repaired.push(...items.map(({action})=>action));
    }else{
      return plano;
    }
  }
  return cursor===emitted.length ? repaired : plano;
}

function reconciliarPlano(plano, frase, base){
  const nums=contagensDaFrase(frase);
  const continuo=base.continuoAteChegada;
  if(continuo>=0 && !nums.some(c=>c.sourceIndex===continuo && combina(base.plano[continuo],c))){
    base={...base,alvosExplicitos:[...base.alvosExplicitos,continuo]};
  }
  const movimentosNegados=new Set([...norm(frase).replace(RE_PROPOSITO,' ').matchAll(RE_VERBO_NEGADO)]
    .filter(([trecho])=>RE_NEGACAO_ISOLADA.test(trecho))
    .map(([trecho])=>findCountVerb(trecho.replace(RE_NEGACAO_ISOLADA,''))?.verbo));
  for(const {verbo} of base.plano) movimentosNegados.delete(verbo);
  const reduced=reduzirAcoesExcedentes(plano.filter(a=>!movimentosNegados.has(a.verbo)),base,nums);
  const actions=casarContagens(alinharImpulsosContados(reduced,base.plano,nums),frase,true,nums);
  if(!base.alvosExplicitos.length) return actions;
  const slots=(list,verbo)=>list.flatMap((a,i)=>a.verbo===verbo ? [i] : []);
  const out=actions.slice();
  for(const i of base.alvosExplicitos){
    const {verbo,ate_alvo}=base.plano[i];
    if(nums.some(c=>c.sourceIndex===i && (
      (c.tipo==='tempo' && c.verbo===verbo) ||
      (c.tipo.startsWith('rep:') && combina(base.plano[i],c))))) continue;
    const source=slots(base.plano,verbo), emitted=slots(actions,verbo);
    if(source.length!==emitted.length) continue;
    const index=emitted[source.indexOf(i)], action=actions[index];
    if(action.ate_tipo==='alvo' && action.ate_alvo===ate_alvo) continue;
    out[index]={...action,ate_tipo:'alvo',ate_alvo,ate_quantidade:null,
      repetir:IMPULSIVOS.has(verbo) ? 1 : action.repetir,corrigida:'alvo explícito: '+ate_alvo};
  }
  return out;
}

function descAte(a){
  switch(a.ate_tipo){
    case 'passos':   return `passos:${a.ate_quantidade}`;
    case 'bracadas': return `braçadas:${a.ate_quantidade}`;
    case 'tempo':    return `tempo:${a.ate_quantidade}s`;
    case 'alvo':     return `alvo:${a.ate_alvo}`;
    case 'imediato': return 'imediato';
    default:         return 'sempre';
  }
}

function normalizePlan(input){
  if(!Array.isArray(input) || input.length > MAX_ACTIONS) throw Error('O plano pode ter até 12 ações');
  const checked = input.map(raw => {
    if(!raw || typeof raw !== 'object' || !VERBOS.includes(raw.verbo)) throw Error('Ação inválida');
    for(const field of ['ate_quantidade','repetir']){
      if(raw[field] != null && (!Number.isFinite(raw[field]) || raw[field] < 0 || raw[field] > MAX_QUANTITY))
        throw Error('Contagens devem estar entre 1 e 60');
    }
    const a=acao(raw.verbo,raw.intensidade,raw.equilibrio,raw.ate_tipo,
      raw.ate_quantidade,raw.ate_alvo === 'nenhum' ? null : raw.ate_alvo);
    a.corrigida = a.corrigida || raw.corrigida || null;
    if(raw.preenchido) a.preenchido=raw.preenchido;
    const repetir = raw.repetir ?? a.repetir;
    if(!Number.isInteger(repetir) || repetir < 1) throw Error('Repetição inválida');
    a.repetir = IMPULSIVOS.has(a.verbo) && a.ate_tipo==='alvo' ? 1 : repetir;
    if(['passos','bracadas'].includes(a.ate_tipo) && !Number.isInteger(a.ate_quantidade))
      throw Error('Ciclos exigem contagens inteiras');
    if(!IMPULSIVOS.has(a.verbo) && a.ate_tipo==='imediato'){
      a.ate_tipo='tempo'; a.ate_quantidade=.5; a.corrigida='imediato em ação contínua → pausa curta';
    }
    if(!['passos','bracadas','tempo'].includes(a.ate_tipo)) a.ate_quantidade=null;
    if(a.ate_tipo!=='alvo') a.ate_alvo=null;
    return a;
  });
  const out=expandirImpulsos(checked);
  if(out.length > MAX_ACTIONS) throw Error('O plano expandido pode ter até 12 ações');
  return out;
}
function compileDeterministic(frase){
  if(typeof frase!=='string' || frase.length > MAX_INPUT) throw Error('A ordem pode ter até 1000 caracteres');
  const {plano,descartes}=parse(frase);
  return {plano:normalizePlan(casarContagens(plano,frase,false)),descartes,
    ...(!plano.length && {verboDesconhecido:inferirVerboDesconhecido(frase)})};
}
return {acao,parse,parsePlano,normalizePlan,compileDeterministic,casarContagens,reconciliarPlano,expandirImpulsos,descAte,
  schemaFor,SYSTEM_BASE,daIA,norm,parseVerboDesconhecido,inferirVerboDesconhecido};
}
