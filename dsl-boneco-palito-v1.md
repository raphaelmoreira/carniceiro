# DSL v1 — Boneco de Palito

Contrato entre a LLM e o motor de física. A LLM é **tradutora**, nunca solucionadora.

---

## 1. Princípio inegociável

A LLM converte linguagem em intenção motora. Ela **não** calcula, não corrige, não otimiza e não compensa. Toda a competência física fica no motor; toda a incompetência fica no boneco.

Consequências diretas, que valem como regra de implementação:

- Cláusulas de propósito ("pra não cair no espinho", "porque tem uma bola de pedra atrás") são **descartadas**.
- A LLM recebe apenas um **manifesto de nomes** da fase. Nunca coordenadas, distâncias ou alturas.
- Repetição e ritmo são **desenrolados** pela LLM em array plano. Não existe primitiva de loop.
- Parâmetros são **enums discretos**. Nunca floats.

Se em algum momento a LLM conseguir resolver a fase raciocinando, uma dessas quatro regras foi violada.

---

## 2. Formato do plano

Array plano de ações. Sem aninhamento, sem `oneOf`, sem recursão — modelo pequeno erra em estrutura aninhada.

```json
[
  {
    "verbo": "correr",
    "intensidade": "normal",
    "equilibrio": "normal",
    "ate_tipo": "passos",
    "ate_quantidade": 4,
    "ate_alvo": null
  },
  {
    "verbo": "pular",
    "intensidade": "forte",
    "equilibrio": "normal",
    "ate_tipo": "imediato",
    "ate_quantidade": null,
    "ate_alvo": null
  }
]
```

Todos os campos sempre presentes, `null` quando não se aplica. Campo ausente é erro de schema; campo nulo é normal.

---

## 3. Vocabulário

### 3.1 Verbos (v1)

| Verbo | Classe | `ate` |
|---|---|---|
| `correr` | contínuo | obrigatório |
| `andar` | contínuo | obrigatório |
| `rastejar` | contínuo | obrigatório |
| `agachar` | contínuo | obrigatório |
| `parar` | contínuo | obrigatório |
| `pular` | impulsivo | `imediato` ou `alvo` |
| `cambalhota` | impulsivo | `imediato` ou `alvo` |

Com `imediato`, o impulsivo termina no primeiro pouso. Com `alvo`, o executor
repete o impulso a cada pouso até chegar à zona nomeada ou esgotar o prazo.

### 3.2 `intensidade`

`fraco` · `normal` · `forte` · `maximo`

Mapeia velocidade e força alvo. "devagarinho" → `fraco`. "com força", "alto" → `forte`. "muito rápido", "igual um doido", "corre tudo" → `maximo`.

### 3.3 `equilibrio`

`descuidado` · `normal` · `firme`

Ganho do controlador PD nas juntas. Quanto o boneco se importa em não cair. `descuidado` não significa lento, significa que ele desiste de se corrigir.

### 3.4 Acoplamento (o motor de comédia)

O executor aplica um **teto de equilíbrio em função da intensidade**, sobrescrevendo o que a LLM pediu:

| `intensidade` | teto de `equilibrio` |
|---|---|
| `fraco` | `firme` |
| `normal` | `firme` |
| `forte` | `normal` |
| `maximo` | `descuidado` (forçado) |

É aqui que "corre igual um doido" vira desastre garantido e reproduzível. Sem esse acoplamento os dois eixos são independentes e o jogo vira otimização trivial.

### 3.5 `ate_tipo`

| Valor | Campo usado | Semântica |
|---|---|---|
| `passos` | `ate_quantidade` | N eventos de footfall |
| `bracadas` | `ate_quantidade` | N ciclos de rastejo |
| `tempo` | `ate_quantidade` | N segundos |
| `alvo` | `ate_alvo` | entrou na zona nomeada |
| `sempre` | — | até o fim da fase ou morte |
| `imediato` | — | ação impulsiva |

### 3.6 `ate_alvo`

Enum **gerado por fase** a partir do manifesto. A fase declara suas entidades nomeadas e o schema JSON é montado em runtime com esse enum. Alvo fora do manifesto vira erro de schema, não plano quebrado — validação de graça.

Exemplo de manifesto da fase 1: `["chegada"]`. Fase 5: `["parede", "bandeira", "buraco"]`.

---

## 4. Execução

**Fire-and-forget.** O jogador narra, aperta play e assiste. Sem intervenção.

**Toda ação do plano executa.** Nenhuma ação é consumida sem aparecer na tela. Isso impõe três garantias no executor: uma ação impulsiva só fecha depois que o impulso realmente disparou (se o boneco estava quicando, o executor tenta de novo em vez de descartar a ordem); toda ação tem piso de duração, porque condição já verdadeira no primeiro frame fecharia instantaneamente e encavalaria na seguinte; e contagem em verbo impulsivo (`pula 3 vezes`) vira N ações repetidas, não uma ação com condição impossível.

O jogador escreveu N ordens e precisa ver N ordens acontecerem. Sem isso ele não consegue atribuir o fracasso à própria frase, que é a base do aprendizado.

**Divergência resolve por timeout.** Cada ação tem um limite (default 8s). Se a condição de término não disparar nesse prazo, o executor avança para a próxima ação do plano de qualquer forma.

Isso é deliberado: quando o boneco tropeça na segunda passada, a condição "quarta passada" nunca dispara. Com timeout, ele levanta o resto do plano de bruços e tenta correr até a bandeira arrastado. É o comportamento assinatura do jogo, não um bug.

**Determinismo.** Fixed timestep, seed fixa na física, temperatura 0 na LLM. Mesma frase produz o mesmo desastre. Sem isso não existe aprendizado e a fase vira caça-níquel.

---

## 5. Eventos que o motor precisa expor

Sem esses eventos as condições da seção 3.5 não existem:

- `passo` — a perna **completando o balanço e plantando no ciclo da marcha**, com o tronco dentro de ±1,0 rad e algum pé no chão. Não é contato de pé: contato depende de atrito e ruído, então um boneco caído quicando alimenta o contador, e um pé que raspa sem descolar não alimenta. Nos dois casos o número diverge do que está na tela. O jogador conta pernas, então o motor conta pernas.
- `bracada` — ciclo completo de rastejo
- `pouso` — conclui um impulso
- `queda` — tronco tocou o solo (alimenta timeout e feedback)
- `alvo_alcancado(nome)` — trigger zone nomeada
- tempo decorrido por ação

Apoio e balanço precisam ser a mesma coisa para a pose, para o atrito e para a contagem. Quando a pose e o atrito discordam sobre qual pé está plantado, o pé de apoio varre para frente e empurra o quadril para trás — o boneco anda de costas sem nenhum erro numérico envolvido.

---

## 6. Pipeline

```
frase → LLM + responseConstraint(schema da fase) → validação → plano
                              ↓ sem modelo / inválido
                     parser determinístico (rede de segurança) → plano
```

**A LLM é a camada principal, não o fallback.** O parser cobria as frases já escritas e quebrava em qualquer variação natural: "na quarta passada" funcionava, "no quinto passo" não — muda artigo, gênero e substantivo. Artigo, pronome, sinônimo e ordem formam espaço infinito, e regex é a ferramenta errada. Pior: o parser ainda extraía os verbos e devolvia um plano com cara de válido, só que sem a condição, e o boneco corria sem limite até morrer.

O parser continua útil onde não há modelo disponível, e como baseline para medir quanto a LLM está agregando.

---

## 7. Suíte de aceitação

Três frases reais. O v1 está pronto quando as três compilam corretamente.

**T1** — *"Sai correndo e na quarta passada, pula alto e dá uma cambalhota aérea pra não cair no espinho. depois siga correndo até a chegada"*

```
correr    / normal / normal / passos:4
pular     / forte  / normal / imediato
cambalhota/ normal / normal / imediato
correr    / normal / normal / alvo:chegada
```
Descarta: "pra não cair no espinho".

**T2** — *"corra muito rápido porque tem uma bola de pedra correndo atrás de você"*

```
correr / maximo / descuidado (forçado) / sempre
```
Descarta: toda a oração causal. É o caso de teste de ruído puro.

**T3** — *"corra até chegar na parede, siga reto andando e parando a cada 2 segundos, pra desviar de 4 lanças. depois, corra tudo pra direita até chegar na bandeira"*

```
correr / normal / normal / alvo:parede
andar  / normal / normal / tempo:2   ┐
parar  / normal / normal / tempo:2   ├ desenrolado 4x
                                     ┘
correr / maximo / descuidado / alvo:bandeira
```

---

## 8. Fora do escopo (documentado para depois)

**v2 — interação com objeto.** `agarrar`, `escalar`, `escorregar`. Custo alto e de natureza diferente: exige criar e destruir constraints no ragdoll em runtime. Desbloqueia frases com corda, escada e escorrega.

**v3 — entidades.** `voadora`, alvo do tipo entidade, e condições sobre terceiros (`quando ele cair`). Exige que o vocabulário de condições passe a observar outros corpos, não só o boneco.

**Feedback de propósito.** Guardar a cláusula descartada e conferir no replay: *"você queria evitar o espinho. Você não evitou."* Puramente aditivo, não mexe no schema.

**Eixos de modificação extras.** `postura` (hoje embutida nos verbos) e `estilo` ("igual soldado", "igual doido") como bias cosmético de pose.
