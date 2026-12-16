# Carniceiro · One Prompt Man

**[Jogar no navegador](https://raphaelmoreira.github.io/carniceiro/)**

Jogo 2D onde o jogador descreve, em poucas palavras, o que um boneco de palito deve
fazer para atravessar a fase. Uma LLM traduz a frase em um plano de ações, e um
ragdoll com física determinística tenta executar — geralmente mal.

## Rodar

Abra `index.html`. Não tem build, não tem dependência, não tem servidor.

Para o reconhecimento de voz, sirva por HTTPS ou `http://localhost`:

```
python3 -m http.server 8080
```

`file://` funciona para tudo menos voz.

## Publicação

O GitHub Pages serve o jogo em HTTPS, como o
[Caranga Web do g-RIA](https://raphaelmoreira.github.io/g-ria/).
O workflow `.github/workflows/pages.yml` verifica a sintaxe do JavaScript e
publica apenas `index.html` e `.nojekyll` a cada push na branch `main`.
Pull requests fazem a verificação e o empacotamento sem alterar o site público.

Em **Settings → Pages**, a origem deve ser **GitHub Actions**.
Não há backend, chaves de API ou build: o modelo continua rodando localmente
no Chrome do jogador. Sem um modelo disponível, selecione **determinístico**
no topo do jogo para experimentar.

## Arquivos

| arquivo | papel |
|---|---|
| `index.html` | o jogo inteiro, arquivo único |
| `dsl-boneco-palito-v1.md` | especificação da DSL |
| `sim.js` | mesma física, headless, roda em Node |
| `solve.js` · `reach.js` | varreduras que usam o harness |

O harness existe para responder "esta fase continua vencível?" em dois segundos,
sem abrir navegador. Use depois de qualquer ajuste de física:

```
node solve.js
```

## Requisitos de navegador

O modelo local é o Gemini Nano, exposto pelo Prompt API do Chrome. Precisa de
Chrome 148+ desktop, GPU com mais de 4 GB de VRAM ou 16 GB de RAM, e ~22 GB de
disco livre para um modelo de ~4 GB.

Sem isso, o jogo cai no compilador determinístico e continua jogável com
vocabulário mais restrito. O seletor no topo permite forçar cada modo.

## Arquitetura

```
frase → compilador → plano de ações → executor → ragdoll
```

O compilador tem três camadas, nesta ordem de autoridade:

**LLM** decide a estrutura: quais verbos, em que ordem, com que intensidade, e o
que na frase é ruído a descartar.

**Extração determinística** decide os números. Contagens explícitas são lidas do
texto cru por regex e sobrescrevem o que a LLM disse. Essa divisão existe porque
a LLM errou número de quatro formas distintas em teste: trocou 7 por 8 copiando
um exemplo do prompt, inventou contagem onde não havia, descartou contagem em
favor de um alvo, e emitiu N linhas quando o validador já ia expandir.

**Validador** garante que o plano é executável. Coage valor fora de enum, converte
condição impossível (`passos` em `rastejar` vira `bracadas`, `alvo` em `parar`
vira pausa) e marca no painel o que corrigiu.

A saída da LLM não é JSON. É uma linha por ação:

```
correr 8p
pular forte
correr chegada
```

JSON custava ~50 tokens por ação contra ~10 desta forma. Como a latência do Nano
é dominada por decodificação, encurtar a saída levou a compilação de 206s para
menos de 5s. `responseConstraint` foi descartado: aborta acima de 45s nessa classe
de modelo.

## Decisões de design

**A LLM traduz, não resolve.** Cláusulas de propósito ("pra não cair no espinho")
são descartadas. Se a LLM pudesse usá-las para calibrar a força do pulo, o jogo se
resolveria sozinho. Pelo mesmo motivo ela recebe apenas os *nomes* dos alvos da
fase, nunca coordenadas.

**Cada verbo novo custa comédia.** "Mortal carpado triplo" é engraçado porque só
existe `cambalhota` e a LLM precisa aproximar. Adicionar o verbo mata a piada.
A expansão do vocabulário não é ganho puro.

**Fire-and-forget.** O jogador narra, assiste e não interfere. A habilidade mora
no planejamento, e o resultado é um clipe fechado.

**Determinismo.** Mesma frase, mesmo desastre. Física com passo fixo e semente
fixa, temperatura zero, cache de plano por frase. Sem isso o jogador não aprende
e a fase vira sorteio.

**Toda ação executa.** Nenhuma ação é consumida sem aparecer na tela. O jogador
escreveu N ordens e precisa ver N ordens, senão não consegue atribuir o fracasso
à própria frase.

**Divergência resolve por timeout, não por reinício.** Quando o boneco tropeça e
a condição nunca dispara, a ação expira e o plano segue. É assim que ele continua
cumprindo ordens obsoletas de bruços.

**Acoplamento intensidade/equilíbrio.** Pedir velocidade máxima rebaixa o
equilíbrio à força. É o que faz "corre que nem doido" virar desastre previsível
em vez de simplesmente mais rápido.

## Orçamento de palavras

Cada fase tem um teto, derivado da própria fase:

```
orçamento = 4 + 4 × obstáculos + folga
```

Absoluto não significa nada — 20 é folgado numa fase de um obstáculo e impossível
numa de três. Só a `folga` se ajusta: 10 ou mais para tutorial, 5 para normal,
1 para difícil.

O limite virou otimização de performance por acidente: frase curta gera plano
curto, e a latência caiu junto.

## Vocabulário atual

Sete verbos: `correr` `andar` `parar` `agachar` `rastejar` `pular` `cambalhota`

Dois modificadores: `intensidade` (fraco/normal/forte/maximo) e `equilibrio`
(descuidado/normal/firme), acoplados.

Seis condições: `passos:N` `bracadas:N` `tempo:N` `alvo:nome` `sempre` `imediato`

## Pontos abertos

**O validador não tem teste.** Depois que `responseConstraint` se mostrou inviável
no Nano, ele virou a única garantia de que o plano é executável — e continua
espalhado dentro de `acao()` sem suíte.

**Verbo secundário herda premissa do `correr`.** Aconteceu três vezes: `andar` com
razão de levantamento errada, `rastejar` sem ciclo nas mãos, `agachar` exigindo
estar de pé para conseguir parar. Ao abrir o v2, revisar o que cada verbo novo
está herdando sem querer.

**Latência inviabiliza as fases cronometradas.** Com 2 a 5 segundos por frase nova,
o desenho turn-based funciona, mas cronômetro para pensar não. É limitação do
modelo, não da arquitetura: `compileWithModelReal` é a única função a trocar.

**Chrome pode trocar o modelo sem aviso.** A doc avisa que o tamanho do Nano varia
entre atualizações, e a saída não é determinística entre versões. O cache de plano
congela a interpretação de frases já resolvidas; a física garante o resto.

**v2 e v3 do vocabulário.** `agarrar`, `escalar`, `escorregar` exigem criar e
destruir constraints no ragdoll em runtime. `voadora` e condições sobre terceiros
exigem que as condições observem outros corpos. Ver a nota sobre custo de comédia
antes de abrir qualquer um dos dois.
