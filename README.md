# One Prompt Man

![One Prompt Man](assets/one-prompt-man.svg)

**[Jogar no navegador](https://raphaelmoreira.github.io/one-prompt-man/)**

Jogo 2D onde o jogador descreve, em poucas palavras, o que um boneco de palito deve
fazer para atravessar a fase. Uma LLM traduz a frase em um plano de ações, e um
ragdoll com física determinística tenta executar — geralmente mal.

## Rodar

Não tem build nem dependências de projeto. Sirva os módulos ES por HTTP:

```
python3 -m http.server 8080
```

Abra `http://localhost:8080`. `file://` não carrega módulos ES; IA e voz exigem contexto seguro (localhost ou HTTPS).

## Publicação

O GitHub Pages serve o jogo em HTTPS, como o
[Caranga Web do g-RIA](https://raphaelmoreira.github.io/g-ria/).
O workflow `.github/workflows/pages.yml` verifica a sintaxe do JavaScript e
publica `index.html`, os módulos JavaScript e `.nojekyll` a cada push na branch `main`.
Pull requests fazem a verificação e o empacotamento sem alterar o site público.

Em **Settings → Pages**, a origem deve ser **GitHub Actions**.
Não há backend, chaves de API ou build: o modelo continua rodando localmente
no navegador do jogador. Sem um modelo disponível, o modo automático usa o
compilador determinístico. No **Modo blueprint**, também é possível forçar o compilador determinístico.

## Identidade visual

O logo vetorial está em `assets/one-prompt-man.svg`, o símbolo/ícone em `assets/icon.svg` e a imagem de compartilhamento em `assets/social-card.png`. Os SVGs usam contornos, sem fontes ou serviços externos.

## Arquivos

| arquivo | papel |
|---|---|
| `index.html` | estrutura e estilos dos modos jogador e blueprint |
| `app.js` | Canvas, controles, IA local e voz |
| `engine.js` | único motor Verlet, eventos e executor, sem DOM |
| `clock.js` | acumulador de 60 Hz independente do render |
| `plan.js` | contrato canônico, parser, validação e transporte da IA |
| `levels.js` | fases versionadas, geometria e exemplos vencedores |
| `dsl-boneco-palito-v1.md` | especificação da DSL |
| `sim.js` | mesma física, headless, roda em Node |
| `solve.js` · `reach.js` | varreduras que usam o harness |

O harness existe para responder "esta fase continua vencível?" em dois segundos,
sem abrir navegador. Use depois de qualquer ajuste de física:

```
node solve.js
```

## Requisitos de navegador

O jogo detecta a **Prompt API (`LanguageModel`)**, não apenas o nome ou a versão do
navegador. Chrome e Edge usam essa mesma interface, mas fornecem modelos diferentes.

| Navegador | IA local |
|---|---|
| Chrome desktop 148+ | Gemini Nano. Exige sistema compatível, 22 GB livres e GPU com mais de 4 GB de VRAM, ou CPU com 16 GB de RAM e 4 núcleos. |
| Edge | Modelo local fornecido pela Microsoft (atualmente Aion Instruct). A API ainda é uma prévia: para teste no próprio computador, Edge 158+, habilitar **Prompt API** em `edge://flags` e reiniciar. Linux exige Edge 159+. Confira também **Configurações → Copilot e IA → IA no dispositivo**. |

No Edge, oferecer IA a outros visitantes sem habilitação manual depende de
registrar um **origin trial** da Microsoft e instalar seu token no site; este
repositório não inclui token. O modelo do Edge tem requisitos próprios de sistema,
GPU e disco. Nos dois navegadores, políticas administrativas ou configurações
podem impedir o uso; a versão sozinha não comprova suporte.

### Ativar no Chrome

1. Atualize o Chrome desktop e abra o [jogo em HTTPS](https://raphaelmoreira.github.io/one-prompt-man/).
   Em dispositivos compatíveis, a Prompt API básica está disponível desde o
   Chrome 148 sem token de origin trial ou flags adicionais.
2. Se o diagnóstico mostrar **API ausente**, abra `chrome://flags` e procure
   **Prompt API for Gemini Nano** (`chrome://flags/#prompt-api-for-gemini-nano`).
   Se essa flag existir na sua versão/canal, selecione **Enabled** e clique em
   **Relaunch** para reiniciar o navegador.
3. Se a flag não existir ou a API continuar ausente, confira os requisitos acima
   e `chrome://on-device-internals`; a ausência da flag não significa que a API
   precise dela em versões atuais. Políticas podem ser consultadas em
   `chrome://policy`.
4. Volte ao jogo e siga **Confirmar e baixar o modelo**, abaixo.

### Ativar no Edge

1. Atualize o Edge desktop para a versão 158 ou posterior (159+ no Linux).
2. Abra `edge://flags` e procure **Prompt API**.
3. Na flag **Prompt API**, selecione **Enabled** e clique em **Restart** para
   reiniciar o Edge.
4. Confira **Configurações → Copilot e IA → IA no dispositivo**: a opção deve estar
   habilitada. Em `edge://on-device-internals`, confira o estado do modelo e
   **Device performance class**; a documentação exige **Medium** ou superior.
5. Reabra o [jogo em HTTPS](https://raphaelmoreira.github.io/one-prompt-man/) e siga a
   confirmação abaixo.

O autor do projeto confirmou o funcionamento no Edge 159 em Windows após ativar
a flag. **Esse caminho não exige token**: habilita o recurso somente no navegador
em que a flag foi alterada, não para todos os visitantes do site. A ativação no
Chrome do autor ainda não foi confirmada.

### Confirmar e baixar o modelo

1. No modo blueprint, abra **Como jogar → Verificar de novo** e depois **Diagnosticar**.
   O diagnóstico deve deixar de mostrar `LanguageModel: AUSENTE`.
2. Se o modelo estiver **não baixado**, clique em **Baixar modelo** e aguarde o
   download; se estiver **baixando…**, aguarde até ficar **pronto**.
3. Se a API existir, mas o modelo estiver **indisponível neste dispositivo**,
   confira hardware, espaço livre, rede sem limite de dados e políticas do
   navegador. Ativar a flag não elimina esses requisitos.
4. Com o modelo pronto, envie uma ordem e confira que o jogo usou a IA local,
   não apenas o compilador determinístico; o modo automático pode usar o fallback
   quando a IA não responde ou retorna um plano inválido.

**API ausente não significa modelo não baixado.** Sem `LanguageModel`, o site não
pode iniciar o download. A ajuda desabilita esse botão e o diagnóstico distingue
API ausente, modelo indisponível, download pendente, contexto inseguro e falha de
verificação. Uma verificação sem resposta expira após 5 segundos. Diagnosticar
não cria sessões nem dispara downloads; o botão de download requer um clique.

Use **Como jogar → Diagnosticar** no modo blueprint para obter navegador, plataforma, origem, contexto
seguro e estado da API. Para investigar o modelo, abra `chrome://on-device-internals`
ou `edge://on-device-internals`. O site não consegue confirmar sozinho o canal,
as políticas administrativas ou o motivo exato de uma API ausente.

Referências oficiais: [Chrome](https://developer.chrome.com/docs/ai/prompt-api) e
[Microsoft Edge](https://learn.microsoft.com/en-us/microsoft-edge/web-ai/prompt-api).

Sem isso, o jogo cai no compilador determinístico e continua jogável com
vocabulário mais restrito. O seletor no topo permite forçar cada modo. A adaptação
de interface não garante inferência real em dispositivos sem suporte; voz tem
permissões e disponibilidade próprias.

## Verificação da integração

Sem dependências, com Node.js 22+:

```
npm run check
npm test
```

A suíte cobre motor compartilhado, determinismo a 30/60/120 Hz, condições, impulsos repetidos, validação de planos e uma frase vencedora dentro do orçamento de cada fase. As regressões de IA usam API simulada, não inferência real. Ajudam a verificar
os estados, downloads e fallback sem exigir um modelo instalado na máquina de CI.
Também verificam a instalação de pacotes de voz: indicador indeterminado e tempo
decorrido durante a espera, conclusão, falha e proteção contra downloads duplicados.
`SpeechRecognition.install()` não fornece porcentagem de download; por isso a
barra de voz mostra atividade, não uma estimativa de quanto falta.

## Jogador e blueprint

A URL padrão abre a experiência do jogador no visual blueprint azul, com
papel quadriculado, traços claros e cena com marcos nomeados e rastro,
objetivo, ordem, resultado e controles. **O que ele entendeu** mostra o plano aceito
em linguagem simples e acompanha cada ação, sem expor diagnósticos técnicos.
O campo começa vazio: exemplos prontos ficam somente no blueprint.
[Modo blueprint](https://raphaelmoreira.github.io/one-prompt-man/?mode=blueprint)
preserva o plano compilado, os ajustes, os exemplos, o rastro, as zonas e diagnósticos.
O botão alterna a visão sem reiniciar a tentativa: não há uma segunda versão do jogo.

Edite a geometria e o exemplo em `levels.js`: ambas as visões e o simulador Node
consomem os mesmos dados. `npm test` exige que cada exemplo vença pelo parser
determinístico e caiba no orçamento. `node solve.js` e `node reach.js` continuam
disponíveis como diagnósticos (não substituem os testes).

## Contrato e repetição

Todas as fontes passam pelo mesmo normalizador final: até 1000 caracteres,
12 ações depois de expandir repetições, 60 unidades por condição, ciclos inteiros,
segundos decimais, alvos do manifesto e condições compatíveis com cada verbo.
No transporte da IA, `0`/`nenhum` significam ausência; no plano canônico,
campos que não se aplicam são `null`. Ajustes aparecem no blueprint.

A física avança em ticks de 1/60 s, com até oito ticks de recuperação por frame.
Abas ocultas pausam; o relógio descarta o intervalo oculto ao voltar.
Cada tentativa começa do zero. A sessão aquecida da IA é clonada por ordem
quando possível; sem clone ela é consumida e destruída após uma chamada.
Criação e inferência têm prazo; cancelar não executa fallback, e respostas
antigas não iniciam tentativas em outra fase. O cache inclui manifesto e modo
de saída. O diagnóstico guarda plano aceito, versão do motor e ID/versão da fase
para repetir a simulação sem consultar a IA.

O download da IA é opcional e nunca bloqueia o jogo. A disponibilidade da API não
garante qualidade em português; inferência real no hardware do jogador continua
sendo uma verificação separada. Ao usar voz sem pacote local, o navegador pode
enviar áudio ao serviço de reconhecimento dele; essa condição aparece junto do botão.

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

A saída padrão da LLM não é JSON. É uma linha por ação:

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
