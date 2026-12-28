<!-- fingerprint: 1714f9489815073e date: 2026-12-28 -->
# Auditoria de segurança: 2026-12-28 (após correções)

## Resumo

**A aplicação está pronta para publicar, com reservas menores.** Não encontrei problemas críticos ou altos, e nenhum problema permite aceder a instâncias de outra pessoa. O `pre-deploy-gate.sh` ainda se contorna: `npx wrangler@latest deploy` nem sequer é reconhecido como publicação. Recomendo corrigi-lo antes de publicar.

Dos 5 pontos anteriores, 3 estão resolvidos (1, 2 e 3), 1 continua aceite (4) e 1 está só parcialmente resolvido (5).

Auditoria feita só por leitura: não corri testes, build, `npm audit`, browser nem o hook. As conclusões sobre o hook vêm da leitura das expressões regulares e do parser de argumentos do wrangler instalado (4.136.1).

| Crítica | Alta | Média | Baixa | A verificar |
|---|---|---|---|---|
| 0 | 0 | 1 (processo) | 7 (6 novas ou residuais, 1 já aceite) | 5 |

## Estado dos 5 pontos anteriores

| # | Ponto | Estado | Confirmação no código |
|---|---|---|---|
| 1 | Sem reconexão do WebSocket | **Resolvido** | src/hooks/useWorkflowWebSocket.ts:134-144 (tentativas com espera), 187-192 (`wake`), src/App.tsx:205-211 (botão). Restam os casos-limite 3, 4 e 5 abaixo. |
| 2 | Resposta tardia da execução anterior | **Resolvido** | src/App.tsx:62, 86 e 100. O `catch` ignora execuções antigas e o caminho de sucesso não altera estado. |
| 3 | Mensagens sem validação | **Resolvido** | src/protocol.ts:17-53, usado em useWorkflowWebSocket.ts:172-173. A página já não fica em branco. Ver o residual 6. |
| 4 | Limpeza aproximada do DO | **Aceite, sem alterações** | worker/durable-object.ts:141-147, worker/index.ts:100-104 |
| 5 | Exceção `--dry-run` no gate | **Parcialmente resolvido** | `deploy --dry-run && deploy` já passa pelas verificações (pre-deploy-gate.sh:44-51). Restam os problemas 1 e 2. |

## Problemas

| # | Gravidade | Onde | Problema | Correção sugerida |
|---|---|---|---|---|
| 1 | Média (processo) | .claude/hooks/pre-deploy-gate.sh:26-29 | Formas comuns de publicar não são reconhecidas, por exemplo `npx wrangler@latest deploy`. | Alargar `deploy_re` e retirar as aspas antes de comparar. |
| 2 | Baixa (processo) | .claude/hooks/pre-deploy-gate.sh:23 e 34-41 | Publicações reais ainda passam como dry-run. | Só isentar uma lista fechada de comandos exatos. |
| 3 | Baixa (disponibilidade) | src/hooks/useWorkflowWebSocket.ts:174 | O contador de tentativas volta a 0 logo na primeira mensagem, o que permite um ciclo rápido de ligações. | Repor só depois de a ligação estar estável, por exemplo no primeiro `pong`. |
| 4 | Baixa (disponibilidade) | worker/durable-object.ts:68-70 | Ligações mortas ocupam os 5 lugares e podem impedir o dono de religar. | No limite, fechar a ligação mais antiga em vez de recusar a nova. |
| 5 | Baixa (interface) | src/hooks/useWorkflowWebSocket.ts:134-144 e 187-192 | Uma recusa definitiva (403) é tratada como falha de rede. | Esgotadas as tentativas, consultar `/api/workflow/status/:id`. |
| 6 | Baixa (estado bloqueado) | src/hooks/useWorkflowWebSocket.ts:171-173, src/App.tsx:36 e 213-215 | Mensagens incompatíveis são ignoradas em silêncio e o ecrã pode ficar preso em "A iniciar…". | Se a mensagem não for `pong` nem válida, passar a "lost" ou pedir para recarregar. |
| 7 | Baixa (estado bloqueado, código anterior) | worker/workflow.ts:27-33, worker/durable-object.ts:103-109 | Uma única falha de `updateStep` perde-se e a interface pode nunca terminar. | Repetir a notificação algumas vezes, ou pô-la num `step.do`. |
| 4 anterior | Baixa (já aceite) | worker/durable-object.ts:141-147 | Teto de 24 h aproximado e DO órfão se `create` falhar. | A do relatório anterior. |

## Detalhe

### 1. O gate não reconhece formas comuns de publicação
- **Causa:** `deploy_re` exige um espaço logo a seguir a `wrangler` e a palavra `deploy` sem aspas. Sem correspondência, o hook sai com 0 (linhas 27-29).
- **Formas que passam:**
  - `npx wrangler@latest deploy` ou `npx wrangler@4 deploy`
  - `node node_modules/wrangler/bin/wrangler.js deploy`
  - `npx wrangler2 deploy` (binário incluído no pacote)
  - `npx wrangler "deploy"`
  - `npm run-script deploy`, `npm run -s deploy`, `npm --prefix . run deploy`
- **Cenário:** o agente usa `npx wrangler@latest deploy`, uma forma habitual. A versão vai para produção sem lint, testes, `npm audit` nem o pedido de confirmação do hook.
- **Atenuante:** nenhum destes comandos está pré-aprovado em `.claude/settings.json`, por isso as permissões normais ainda se aplicam. O código anterior já tinha esta falha, mas o relatório anterior não a apontou.
- **Correção:** aceitar `wrangler2?(@versão|\.js)?` e opções entre `npm`, `run`/`run-script` e `deploy`. Comparar com o comando sem aspas. Um filtro de texto nunca cobre tudo (scripts, variáveis): a barreira mais forte é não dar ao ambiente do agente credenciais de publicação.

### 2. Publicações reais que ainda passam como dry-run
- **Formas confirmadas:**
  - `wrangler deploy --dry-run --dry-run false`: a expressão da linha 37 aceita qualquer texto depois de `--dry-run -`. No parser do wrangler, o último valor de uma opção booleana ganha (cli.js:60914 e 61381-61384), logo publica.
  - `wrangler deploy --dry-run --dryRun=false`: `dryRun` é um nome alternativo de `dry-run` (cli.js:61114-61118) e o filtro da linha 36 só procura `dry-run=`.
  - `wrangler deploy > --dry-run`: é um redirecionamento para um ficheiro com esse nome. O hook não separa nem recusa `>`.
  - `wrangler deploy --name x\` seguido de uma linha que começa por `--dry-run`, sem espaço: a shell junta tudo em `x--dry-run`, mas a linha 23 põe um espaço no meio.
- **Cenário:** um comando gerado com uma destas formas publica sem verificações. São formas pouco naturais, daí a gravidade baixa.
- **Correção:** isentar só correspondências exatas, como `(npx )?wrangler deploy --dry-run` e `npm run deploy -- --dry-run`, com uma lista curta de opções. Recusar `<`, `>` e `\`. Na linha 23, juntar as linhas sem espaço.

### 3. Ciclo rápido de ligações
- **Cenário:** um proxy ou uma rede instável deixa passar o estado inicial e corta a ligação a seguir. Cada ciclo repõe `attempt = 0`, por isso a espera é sempre de 500 ms. Isso dá até cerca de 100 tentativas por minuto e esgota o `API_LIMITER` (60/min). A aprovação do próprio utilizador passa a receber 429, tal como outros clientes no mesmo IPv4.
- **Limite do impacto:** com 429 a espera volta a crescer. Cada tentativa aceite gasta um `MY_WORKFLOW.get` e chamadas ao DO, sempre dentro dos 60/min.
- **Correção:** a da tabela, com uma pequena variação aleatória na espera.

### 4. Ligações mortas ocupam os 5 lugares
- **Cenário:** numa viagem, o utilizador muda de rede várias vezes durante a espera. O fecho enviado pelo cliente não chega ao servidor e cada religação ocupa mais um lugar. Com 5 ligações ainda registadas, a seguinte recebe 429 e a interface acaba em "lost", com a aprovação pendente.
- **Não confirmado:** quanto tempo a Cloudflare demora a retirar uma ligação morta de `getWebSockets()`.
- **Correção:** a da tabela. Quem chega a este ponto já provou ser o dono. `getWebSocketAutoResponseTimestamp` permite escolher a ligação sem `ping` recente.

### 5. Recusa definitiva tratada como falha de rede
- **Cenário:** o portátil fica suspenso 2 h. A aprovação expirou, o DO foi limpo e o cookie caducou. Ao voltar, a interface tenta 9 vezes em cerca de 60 s e mostra "Volta a ligar para a retomar", o que já não é possível. Cada regresso ao separador recomeça o ciclo.
- **Entretanto:** "Aprovar" continua ativo, falha com 403 e mostra "Tenta de novo". "Nova execução" só aparece no fim das tentativas.
- **Impacto:** sem risco de segurança. Os pedidos sem cookie são recusados antes de tocar no DO.
- **Correção:** com 403, mostrar "Esta execução já não está disponível" e parar as tentativas automáticas.

### 6. Versão incompatível do servidor
- **Cenário:** alguém tem a página antiga aberta e é publicada uma versão com um passo renomeado. Ao iniciar, `parseUpdate` devolve `null` para todas as mensagens. O `ping` mantém a ligação viva, por isso nunca há nova tentativa nem "lost". O botão fica desativado em "A iniciar…" até recarregar.
- **Variante:** se acontecer numa religação, o ecrã fica em "A religar".

### 7. Notificação perdida entre o workflow e o DO
- **Cenário:** `updateStep("wait for approval", "waiting")` falha por um erro passageiro e o `catch` ignora-o. A interface fica em "A decorrer…", sem botão "Aprovar", e o workflow expira ao fim de 60 min.
- **Variante:** se falhar um `completed`, `allCompleted` nunca é verdadeiro. As ligações ficam abertas e o DO só é limpo pelo teto de 24 h.

## Observação: impressão digital da auditoria

`.claude/hooks/audit-fingerprint.sh:8` não inclui `public/`, `vite.config.ts` nem `.claude/hooks/`. Enfraquecer a CSP em `public/_headers` ou alterar o gate não desencadeia nova auditoria. O CLAUDE.md documenta esta lista, por isso não a conto como problema, mas recomendo acrescentar os três caminhos.

## Pontos pedidos em especial

- **Tempestades de ligações:** sem problema no caso normal. São no máximo 9 tentativas em cerca de 60 s por separador. A exceção é o problema 3. Cada mudança de separador durante uma espera provoca uma tentativa imediata, limitada pelo ritmo humano e pelo `API_LIMITER`.
- **Ligações órfãs no cliente:** nenhuma. `release()` corre antes de cada `connect` e na limpeza do efeito, e os eventos de ligações antigas são ignorados (`socket !== ws`). No servidor, ver o problema 4.
- **Fugas de timers:** nenhuma. O timer de espera, o do ping e os dois listeners são limpos (linhas 126-132 e 197-201).
- **Corridas:** `wake` durante uma espera cancela o timer pendente através de `release()`. O estado é reposto antes de ligar a uma nova instância (linhas 109-113). Não encontrei forma de aprovar a instância errada.
- **Ping e fecho 1008:** compatíveis. O cliente envia exatamente `"ping"`, igual ao par de `setWebSocketAutoResponse` (worker/durable-object.ts:36-38), por isso não chega a `webSocketMessage`. O `"pong"` conta como sinal de vida e é descartado. Falta um teste em `test/api.test.ts` que o garanta.
- **Fim normal:** o estado final chega antes do fecho, `finished` fica verdadeiro e não há religação.
- **Botão "Voltar a ligar":** funciona, mas não dá sinal imediato, porque a fase só muda com a primeira resposta ou falha. Cada clique repetido abandona a tentativa anterior e gasta mais um pedido.

## A verificar (não confirmado)

1. Tempo que a Cloudflare demora a libertar uma ligação morta (problema 4).
2. Ligação mantida durante uma espera longa em produção, agora com o ping de 30 s.
3. Se os Workers Logs guardam o cabeçalho `Cookie` (já listado em CLAUDE.md).
4. CSP no browser com o build atual. Pela leitura, as alterações não acrescentam recursos externos nem scripts inline.
5. `wrangler deploy -- --dry-run`: o hook isenta-o, mas o wrangler não o lê como opção. Não confirmei se publica ou se dá erro.

## Verificado sem problemas

- **Autenticação e autorização:** `status`, `event` e `/ws` exigem a chave da instância (worker/index.ts:225-259).
- **Abuso e custos:** rate limiting antes de criar recursos. Um ID inventado em `/ws` não cria um DO.
- **Validação de entrada:** UUID validado, corpo limitado a 2 KB e campos em lista fechada.
- **WebSockets no servidor:** `Origin` verificado, mensagens inesperadas fecham a ligação e os métodos RPC não estão expostos.
- **Workflows:** o não-determinismo está dentro de `step.do` e o texto livre não é registado.
- **Segredos:** nenhum encontrado no código lido. `.dev.vars*` e `.env*` estão no `.gitignore`.
- **Respostas e erros:** genéricos, sem detalhes internos.
- **Cabeçalhos e CORS:** presentes na API e em `public/_headers`. Sem CORS.
- **Frontend:** sem `dangerouslySetInnerHTML` nem `eval`. Usa `encodeURIComponent` nos URLs e `rel="noopener noreferrer"` no link externo.
- **Configuração:** `compatibility_date` 2026-08-01, versões exatas em `package.json`, sem ficheiros `.map` em `dist`. O `wrangler.json` gerado publica só `dist/client`.

Mantêm-se os compromissos aceites em CLAUDE.md: acumulação de cookies até 65 min e 5 inícios/min por IPv4 partilhado.

## Veredicto

**Aplicação: pronta para publicar do ponto de vista da segurança.** Os problemas 3 a 7 afetam a disponibilidade e a interface em casos-limite e podem ficar para depois.

**Processo de publicação: corrigir primeiro os problemas 1 e 2**, para o gate cumprir a sua função. Se publicarem antes disso, usem exatamente `npm run deploy`, que o hook interceta.

Continuam a ser necessários lint, typecheck, testes, `npm audit` e a aprovação explícita do utilizador.

Ficheiros principais:
- /home/user/workflows-starter-template/.claude/hooks/pre-deploy-gate.sh
- /home/user/workflows-starter-template/.claude/hooks/audit-fingerprint.sh
- /home/user/workflows-starter-template/src/hooks/useWorkflowWebSocket.ts
- /home/user/workflows-starter-template/src/protocol.ts
- /home/user/workflows-starter-template/src/App.tsx
- /home/user/workflows-starter-template/worker/durable-object.ts
- /home/user/workflows-starter-template/worker/workflow.ts

---

# Adenda à auditoria de segurança: 2026-12-28

Verificação só por leitura: não executei o hook nem os testes.

## Estado

| # | Problema | Estado | Confirmação |
|---|---|---|---|
| 1 | O gate não reconhecia formas comuns de publicação | **Resolvido para todas as formas reportadas**, mas a reescrita abriu duas falhas novas (N1 e N2) | pre-deploy-gate.sh:28-29 e 38. `wrangler@latest`, `wrangler.js`, `wrangler2`, `"deploy"`, `run-script`, `run -s` e `--prefix .` são agora detetados. |
| 2 | Publicações reais aceites como dry-run | **Resolvido** | pre-deploy-gate.sh:33 e 40. As quatro formas reportadas deixam de estar isentas, tal como `wrangler deploy -- --dry-run`. Não encontrei outra publicação real que corresponda à isenção. |
| 3 | Ciclo rápido de ligações | **Resolvido** | useWorkflowWebSocket.ts:174-177. Se a rede cortar logo após o estado inicial, são no máximo 9 tentativas em cerca de 60 s e depois "lost". |

Sobre o 3: não encontrei problemas novos. O `ping` só é enviado 30 s após a ligação, por isso 9 quedas seguidas com menos de 30 s de ligação cada levam a "lost". É aceitável, porque existe o botão "Voltar a ligar" e o regresso ao separador recomeça as tentativas.

## Problemas novos

Ambos são regressões: a versão anterior do hook apanhava estes comandos. As permissões normais continuam a aplicar-se.

### N1. Redirecionamento colado a `deploy` (Baixa, processo)
- **Onde:** .claude/hooks/pre-deploy-gate.sh:28-29
- **Causa:** a expressão exige agora um espaço ou o fim da linha a seguir a `deploy`.
- **Cenário:** `npm run deploy>deploy.log 2>&1` ou `npx wrangler deploy>/dev/null` publicam sem verificações nem o pedido de confirmação do hook. Com espaço antes de `>`, o hook deteta.
- **Correção:** trocar `([[:space:]]|$)` por `([[:space:]<>]|$)` nas duas linhas.

### N2. Substituição de comandos ou separador entre aspas a meio (Baixa, processo)
- **Onde:** .claude/hooks/pre-deploy-gate.sh:36-42
- **Causa:** o comando é partido em `;&|()` e crases, mesmo dentro de aspas ou de `$(...)`. `npm` e `deploy` ficam em partes diferentes e nenhuma corresponde. A versão anterior testava primeiro o comando inteiro.
- **Cenário:** `npm --prefix "$(git rev-parse --show-toplevel)" run deploy` ou `wrangler --env $(cat env.txt) deploy` publicam sem verificações.
- **Correção:** retirar só as partes isentas, juntar as restantes com espaços e testar também esse texto com `deploy_re`. Testar apenas "o comando inteiro corresponde e nenhuma parte foi reconhecida" não chega, porque um dry-run no mesmo comando esconderia a publicação. Pode haver mais falsos positivos, que só custam uma verificação extra.

**Limite menor:** `wrangler versions --name x upload`, com opções entre `versions` e `upload`, também não é detetado (linha 28). É pouco natural e já acontecia antes. Resolve-se permitindo opções nesse ponto.

Recomendo um pequeno teste do hook com uma lista de comandos que devem ser detetados e outra dos isentos, para evitar novas regressões.

## Veredicto

**Aplicação: pronta para publicar do ponto de vista da segurança.** Os problemas 2 e 3 estão fechados.

**Gate: claramente melhor, com duas correções pequenas recomendadas (N1 e N2).** Não bloqueiam a publicação se for usado exatamente `npm run deploy`, que o hook deteta. Continua a ser necessária a aprovação explícita do utilizador.

Ficheiros:
- /home/user/workflows-starter-template/.claude/hooks/pre-deploy-gate.sh
- /home/user/workflows-starter-template/src/hooks/useWorkflowWebSocket.ts

---

# Verificações depois da adenda

Feitas pela sessão principal, não pelo auditor:

- **N1, N2 e o limite de `wrangler versions`**: corrigidos em `pre-deploy-gate.sh` depois da adenda. O auditor não voltou a ler esta última alteração. Foi testada com 45 comandos (publicações, dry-runs e comandos inofensivos), todos com o resultado esperado.
- **Lint, typecheck e testes**: sem erros, 39 de 39 testes. `npm audit --omit=dev`: 0 vulnerabilidades.
- **Browser** (versão de produção, CSP ativa): fluxo completo em desktop e iPhone 13 emulado, quedas de rede, limite de tentativas e ligação morta em silêncio.

**Em aberto:** os problemas 4 a 7 do relatório, todos de gravidade baixa, e o ponto 4 anterior, já aceite.
