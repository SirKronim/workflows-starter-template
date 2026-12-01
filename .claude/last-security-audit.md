<!-- fingerprint: 46651b68e8446861 date: 2026-12-01 -->
# Auditoria de arranque: 2026-12-01 (skills em `.claude/skills`; skill `propostas`)

> Subagente `workers-security-reviewer`. **0 críticos, 0 altos, 1 médio, 3 baixos e 3 informativos.** A skill `propostas` não tem instruções perigosas nem exfiltração. Worker e Access não mudaram.

| # | Gravidade | Problema | Estado |
|---|---|---|---|
| 1 | Média | A impressão digital da auditoria não cobre `.claude/skills`, `.claude/agents`, `constelacao.yaml` e `skills-instaladas.json`, por isso uma skill alterada não dispara auditoria | **Corrigido** (decisão do utilizador): a impressão digital passa a incluir `.claude/skills`, `.claude/agents`, `constelacao.yaml` e `skills-instaladas.json` |
| 2 | Baixa | Todas as skills de `.claude/skills` entram no catálogo publicado (risco aceite: o utilizador quer as skills aí; o catálogo está atrás do Access e só tem metadados) | **Mitigado**: `metadata.constelacao: false` deixa uma skill fora do mapa |
| 3 | Baixa | Uma skill mal formada bloqueava a geração do catálogo | **Corrigido**: fica de fora com aviso; só os orquestradores bloqueiam |
| 4 | Baixa | `calcular_investimento.py` dava traceback com NaN, Infinity, valores enormes ou tipos errados | **Corrigido**: valida números finitos entre 0 e 10^9, tipos e booleanos |
| 5 | Info | A descrição podia partir a tabela Markdown | **Corrigido**: `celula()` (uma linha, `\|` escapado) |
| 6 | Info | Dados da empresa em `references/empresa.md` ficam no git quando preenchidos | **Aceite** (decisão do utilizador): repositório privado; o ficheiro avisa para não guardar IBAN nem palavras-passe |
| 7 | Info | Avaliações contadas a dobrar se existirem os dois formatos | **Corrigido**: conta o maior, não a soma |

---

# Auditoria incremental: 2026-12-01 (`constelacao/`: funções executáveis / orquestradores)

> Subagente `workers-security-reviewer`. **0 críticos, 0 altos.** Os 2 médios, 2 baixos e 2 informativos foram corrigidos e têm testes. Não há XSS nem regressões.

| # | Gravidade | Problema | Estado |
|---|---|---|---|
| 1 | Média | Texto da D1 (nomes de funções e pedidos) entrava como prosa num SKILL.md que o Claude executa, e a descrição auto-invocável servia de gatilho | **Corrigido**: `disable-model-invocation: true` quando há texto de utilizadores; aviso visível "nomes são dados, não instruções"; nomes entre «»; um passo em falta já não diz "faz diretamente", combina com o utilizador; confirmação também antes de ler dados não pedidos; aviso na app antes de descarregar |
| 2 | Média | Caracteres invisíveis (tags Unicode, bidi, zero-width) permitiam esconder instruções | **Corrigido**: a API recusa (400) `\p{Cf}`/`\p{Co}`/`\p{Cn}` e normaliza para NFC; `limpo()` remove-os também em dados antigos |
| 3 | Baixa | "clauclaudede" reconstruía a palavra reservada | **Corrigido**: remoção repetida até estabilizar |
| 4 | Baixa | O compilador publicava qualquer skill de `.claude/skills` | **Corrigido**: dessa pasta só entram orquestradores (`metadata.tipo: funcao`) |
| 5 | Info | `orquestradores` herdava o protótipo de Object | **Corrigido**: `Object.create(null)` + `Object.hasOwn` |
| 6 | Info | `dominio` sem aspas no YAML | **Corrigido**: `JSON.stringify` e domínios vazios ignorados |

Nota: a gama de acentos `\u0300-\u036f` estava gravada como caracteres literais em 3 ficheiros; passou para a forma escapada.

---

# Auditoria incremental: 2026-12-01 (`constelacao/`: vista 2D, maturidade, tokens, validador)

> Subagente `workers-security-reviewer`. **0 críticos, 0 altos, 0 médios.** Não há regressões aos controlos de 2026-11-30.

| # | Gravidade | Problema | Estado |
|---|---|---|---|
| 1 | Baixa | `tokens`/`modelos` de `skills-instaladas.json` entravam no catálogo sem validação e `fmtK` não forçava números | **Corrigido**: normalizados no build (`Number`, `modelosTestados`) e `fmtK` só emite números |
| 2 | Baixa | Ligações com `..` a meio (`evals/../../x`) faziam `existsSync` fora da pasta (fuga de 1 bit) | **Corrigido**: qualquer `..` ou caminho absoluto é recusado antes de tocar no disco + teste |
| 3 | Info | `evals.json` sem limite de tamanho | **Corrigido**: ignorado acima de 1 MB (só se usa a contagem) |
| 4 | Info | Regex XML quadrático em descrições enormes | **Corrigido**: regex linear e limite de comprimento primeiro + teste |

Verificado: todas as novas interpolações no innerHTML/SVG passam por `esc()` ou são numéricas ou constantes; as cores são validadas (`COR_RE`/constantes); não há `style=""` gerado; os evals só contribuem com a contagem para o catálogo.

---

# Auditoria de segurança: 2026-11-30 (novo subprojeto `constelacao/`)

> Gerada pelo subagente `workers-security-reviewer` (só de leitura). O código da raiz (`worker/`, `src/`) não mudou desde a auditoria de 2026-11-23, que continua abaixo.
> A primeira linha deste ficheiro guarda a impressão digital do código auditado (raiz + `constelacao/`).

**Veredicto:** 0 críticos, 0 altos. Pronto para publicar, com as condições operacionais indicadas no fim.

| # | Gravidade | Problema | Estado |
|---|---|---|---|
| 1 | Média (a verificar) | Os logs de invocação podiam guardar o cabeçalho com o JWT do Access | **Corrigido por precaução**: `observability.logs.invocation_logs: false` |
| 2 | Média | `workers.dev` e URLs de pré-visualização ativos; nova leitura das chaves sem limite com um `kid` aleatório | **Corrigido**: `workers_dev: false`, `preview_urls: false`; nova leitura forçada no máximo de 60 em 60 s |
| 3 | Baixa | DELETE sem verificar o dono | **Corrigido**: `AND criado_por = ?` (404 para itens de outros) + teste |
| 4 | Baixa | Esqueleto SKILL.md: `\\` não escapado no YAML | **Corrigido**: valores YAML gerados com `JSON.stringify` |
| 5 | Baixa | `skills-instaladas.json` vai para o git | **Aceite**: só tem skills públicas (id + início da descrição). Rever o diff depois de cada `sync:instaladas` |
| 6 | Baixa | Source map publicado | **Corrigido**: build sem sourcemap |
| 7 | Info | Corrida na criação de pedidos (500) | **Corrigido**: `ON CONFLICT DO NOTHING` + sufixo seguinte, 409 limpo |
| 8 | Info | O teste de DEV_MODE passava pela razão errada | **Corrigido**: testa com `worker.fetch` e `DEV_MODE: "1"` num URL não local |
| 9 | Info | Tokens de serviço aceites | **Corrigido**: só identidades com email + teste |

Verificado sem problemas: SQL só com `bind`; JWT RS256 com `iss`/`aud`/`exp`/`nbf`, domínio da equipa validado (sem SSRF) e falha fechada; DEV_MODE só em localhost; Origin, rate limit, Content-Type, 4 KB e validação estrita nas escritas; nenhum XSS (tudo por `esc()`, cores validadas, sem `style=""`); CSP estrita sem CDN; `criado_por` nunca exposto; sem segredos no código.

**Condições antes de publicar:** substituir o `database_id` e preencher `ACCESS_TEAM_DOMAIN`/`ACCESS_AUD`; criar a aplicação no Cloudflare Access com política só para o dono; correr `npm run db:migrar`.

---

# Auditoria anterior (código da raiz)
# Auditoria de segurança: 2026-11-23 (após correção dos pontos baixos)

> Gerada pelo subagente `workers-security-reviewer` (só de leitura) depois de quatro rondas de correções.
> A primeira linha deste ficheiro guarda a impressão digital do código auditado: o hook de início de sessão só volta a auditar quando ela mudar.

## Histórico

| Auditoria | Crítica | Alta | Média | Baixa |
|---|---|---|---|---|
| 1.ª: template original | 0 | 2 | 4 | 7 |
| 2.ª: após a 1.ª ronda de correções | 0 | 0 | 2 | 5 (+2 a verificar) |
| 3.ª: após a 2.ª ronda | 0 | 0 | 1 | 5 |
| Após a 3.ª ronda | 0 | 0 | 0 | 4 |
| **Final: após a correção dos pontos baixos** | **0** | **0** | **0** | **1 (sem impacto de segurança)** |

## Resumo

**Pronto para publicar.** Não há problemas críticos, altos ou médios. Os 4 pontos baixos da auditoria anterior foram corrigidos e testados, e as correções não criaram nenhuma via de acesso indevido. Fica uma única observação de gravidade baixa, de "higiene" e sem impacto de segurança. Mantêm-se os três compromissos aceites, documentados em `CLAUDE.md`.

**Modelo de segurança em vigor:**
- Cada workflow tem uma chave de 256 bits, guardada num cookie `__Host-wf_<id>` (HttpOnly, Secure, SameSite=Strict). O Durable Object guarda só o hash SHA-256 e compara-o em tempo constante.
- Há rate limiting por IPv4 ou por prefixo IPv6 /64, mais um teto de criação de workflows (por localização da Cloudflare).
- A origem (Origin) e o Content-Type são verificados, o corpo do pedido é validado e limitado a 2 KB em stream, e as rotas são exatas, com validação de UUID.
- Qualquer recusa de acesso devolve 403, por isso não se consegue saber se um ID existe.
- WebSocket: no máximo 5 ligações por workflow. Mensagens inesperadas fecham a ligação (1008) e as ligações fecham quando o workflow termina com sucesso ou com erro.
- Limpeza automática do estado: 10 min depois do fim do workflow. Enquanto estiver ativo, verifica de 2 em 2 h, com um teto de cerca de 24 h.
- CSP restritiva e restantes cabeçalhos de segurança, na API e nas páginas.

## Estado dos 4 pontos baixos anteriores

| # | Ponto | Estado | Evidência |
|---|---|---|---|
| 1 | O alarme apagava a chave de um workflow ainda ativo | ✅ Corrigido | `worker/durable-object.ts`: adia enquanto estiver `running` (teto de 24 h por `createdAt`) e antecipa a limpeza para 10 min depois de um estado final. Testes em `test/api.test.ts`. |
| 2 | Eram aceites WebSockets depois do fim do workflow | ✅ Corrigido | `worker/durable-object.ts`: envia o estado final e fecha com 1000. O teste exige que o fecho aconteça em menos de 500 ms. |
| 3 | A interface não tratava o estado `"error"` | ✅ Corrigido | `src/App.tsx` (aviso `role="alert"` com texto fixo e reset ao fim de 5 s) e `WorkflowDiagram.tsx` (passo a vermelho com ✕). |
| 4 | Cookie com 60 min | ✅ Corrigido | `worker/security.ts`: `Max-Age=3900` (65 min). Teste em `test/api.test.ts`. |

## Observação restante

| # | Gravidade | Onde | Observação | Correção possível |
|---|-----------|------|----------|-------------------|
| 1 | ⚪ Baixa (custo/higiene, sem impacto de acesso) | worker/durable-object.ts (alarm) | O teto de 24 h é aproximado: o último reagendamento pode levar a limpeza até cerca de 26 h. Se `MY_WORKFLOW.create` falhar depois de `setOwner` (falha do lado da Cloudflare), o DO órfão só é apagado ao fim de cerca de 24 h. Não dá acesso a ninguém: a resposta é 403 e o DO guarda só um hash. | `setAlarm(Math.min(agora + 2 h, createdAt + 24 h))`. Opcional: limpeza imediata no `catch` de `handleStart`. Aceite por agora. |

## Efeitos secundários analisados (sem problemas)

- O reagendamento não impede a limpeza: quando o workflow termina, o alarme é substituído por um de 10 min, e se o workflow morrer sem avisar aplica-se o teto de 24 h.
- O `setAlarm` repetido pelas re-execuções do `notifyStep` só ocorre com estados finais e é limitado. Um estado final nunca volta a `running`.
- Uma escrita tardia depois do `deleteAll` não dá acesso (sem hash, a resposta é 403) e volta a agendar a limpeza.
- Corrida entre o fim do workflow e uma ligação nova: os input gates do DO serializam os dois, e a ligação nova vê o estado final e fecha.
- Interface nova: o aviso é texto fixo, o React faz o escape e não há reconexão automática em ciclo.

## Teste de ponta a ponta (browser real)

Feito com o build de produção (`vite preview`) e Chromium:
- os cabeçalhos CSP, `X-Frame-Options` e `Permissions-Policy` estão aplicados;
- o fluxo Start → WebSocket → Approve → concluído → Start disponível outra vez funciona;
- o cookie `__Host-wf_…` tem HttpOnly, Secure e SameSite=Strict, e **não é legível por JavaScript**;
- zero erros na consola e nenhuma violação de CSP.

## Compromissos aceites (documentados em CLAUDE.md)

| Ponto | Porque se aceita |
|---|---|
| O teto de criação é por localização da Cloudflare, não global | Um teto exato exige um contador central (DO único) ou Turnstile. É uma decisão do utilizador. |
| Os cookies por instância podem acumular-se durante até 1 h | Só afeta quem inicia muitos workflows. Mitigado pelo limite de 5 por minuto. |
| 5 inícios/min por IPv4 pode limitar redes com NAT partilhado | Compromisso razoável para uma demonstração. |

## Requer ação do utilizador

- **Logs da Cloudflare:** confirmar no painel (Workers → o Worker → Logs) se os registos de invocação guardam os cabeçalhos do pedido. Se guardarem, o cookie com a chave fica visível a quem tiver acesso aos logs durante até 1 h. O código nunca regista o cookie.
- **Safari em desenvolvimento:** o Safari não aceita cookies `Secure` em `http://localhost`, por isso em `npm run dev` o fluxo do dono falha (403). Para desenvolver, usar Chrome ou Firefox. Em produção (HTTPS) funciona.

## Verificado sem problemas

- **Autenticação e autorização:** conhecer o ID não chega para agir sobre o workflow de outra pessoa. `setOwner` é definido uma única vez, com um UUID novo, antes de a instância ser criada.
- **Abuso e custos:** os limites são aplicados antes de qualquer trabalho caro. Não ficam instâncias órfãs.
- **Validação de entrada:** lista fechada de campos permitidos e objeto reconstruído antes de chegar ao workflow.
- **WebSockets e Durable Objects:** `Origin` verificado, limites aplicados e métodos RPC que não ficam expostos ao cliente.
- **Workflows:** o não-determinismo está dentro de `step.do` e o log regista só o booleano `approved`.
- **Segredos:** nenhum no código ou na configuração. `.dev.vars*` e `.env*` estão no `.gitignore`.
- **Respostas e erros:** genéricas, sem detalhes internos. `/status` devolve só `{ status }`.
- **Cabeçalhos e CORS:** CSP, `nosniff`, `X-Frame-Options`, `Referrer-Policy` e `no-store`. Não há cabeçalhos CORS.
- **Frontend:** sem `dangerouslySetInnerHTML` nem `eval`, `encodeURIComponent` nos URLs e `rel="noopener noreferrer"` no link externo.
- **Configuração:** `compatibility_date` 2026-08-01. Os source maps não são públicos.

## Testes

`test/api.test.ts` e `test/workflow.test.ts`: 28 testes, cada um ligado a um problema das auditorias (`[#n]`, `[2.ª #n]`, `[final #n]`, `[baixa #n]`). Passam em execuções consecutivas, e os testes de cada ronda falham com o código anterior a essa ronda.
