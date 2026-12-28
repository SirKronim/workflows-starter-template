<!-- fingerprint: f633cd55571a1faf date: 2026-12-28 -->
# Auditoria de segurança: 2026-12-28

## Resumo

**Pronto para publicar, com reservas menores.** Não encontrei problemas críticos, altos ou médios. O novo frontend não introduz XSS, não viola a CSP (por leitura do código) e nunca envia uma aprovação para a instância errada. Há 5 pontos de gravidade baixa: 3 no frontend, 1 já conhecido e aceite no Durable Object e 1 no hook de publicação. Nenhum dá acesso a recursos de terceiros.

Auditoria feita só por leitura: não corri testes, build, `npm audit` nem browser. Li todo o `worker/`, `src/`, `public/_headers`, `wrangler.jsonc`, `index.html`, `package.json`, `.gitignore`, `vite.config.ts`, os testes e o `pre-deploy-gate.sh`.

| Crítica | Alta | Média | Baixa | A verificar |
|---|---|---|---|---|
| 0 | 0 | 0 | 5 (3 no frontend, 1 já aceite, 1 no hook) | 3 |

## Problemas

| # | Gravidade | Onde | Problema | Correção sugerida |
|---|-----------|------|----------|-------------------|
| 1 | Baixa (disponibilidade) | src/hooks/useWorkflowWebSocket.ts:103-111, src/App.tsx:33 e 182-199 | Sem reconexão: uma quebra do WebSocket durante a espera retira o botão "Aprovar" e a interface não tem forma de voltar à instância. | Reconectar ao mesmo `instanceId`, com espera crescente e um máximo de tentativas; ou botão "Voltar a ligar". |
| 2 | Baixa (corrida entre execuções) | src/App.tsx:76-94 | A falha tardia da aprovação da execução A altera `isApproving` e `problem` quando o ecrã já mostra a execução B. | Guardar a execução atual numa ref e ignorar respostas de execuções anteriores; ou `AbortController` cancelado em `handleStart`. |
| 3 | Baixa (robustez) | src/hooks/useWorkflowWebSocket.ts:116-124 | Só `data.type` é validado; o resto da mensagem entra no estado sem verificação. | Validar a forma da mensagem antes do `dispatch`. |
| 4 | Baixa (custo, já conhecido) | worker/durable-object.ts:141-147, worker/index.ts:100-104 | Teto de 24 h aproximado (até cerca de 26 h) e DO órfão se `create` falhar depois de `setOwner`. | `setAlarm(Math.min(agora + 2 h, createdAt + 24 h))` e limpeza no `catch`. |
| 5 | Baixa (processo, código não alterado) | .claude/hooks/pre-deploy-gate.sh:23-28 | Se `--dry-run` aparecer em qualquer parte do comando, o gate deixa passar tudo. | Analisar cada subcomando em separado (`&&`, `;`, `\|`) e só isentar o que tem `--dry-run`. |

## Detalhe

### 1. Sem reconexão do WebSocket (frontend)
- **Cenário:** o utilizador inicia um workflow e, durante os 60 min de espera, muda de rede ou suspende o portátil. O `onclose` põe a fase em `lost`, "Aprovar" dá lugar a "Nova execução" e a execução original fica parada até expirar. O cookie continua válido, mas a interface já não o usa. Cada recomeço cria mais uma instância e mais um DO, dentro do limite de 5/min.
- **Agravante:** o cliente nunca envia `ping`, embora o DO o suporte (worker/durable-object.ts:36-38). Ver "A verificar" 1.
- **Correção:** ao reconectar, o DO já envia o estado completo (worker/durable-object.ts:79), por isso não é preciso mudar o Worker. Limitar as tentativas, por causa do `API_LIMITER` (60/min) e do máximo de 5 ligações.

### 2. Resposta tardia da execução anterior (frontend)
- **Cenário:** o utilizador aprova A e a rede cai com o pedido pendente. O WebSocket fecha, a fase passa a `lost` e ele inicia B. Quando o pedido de A falha, o `catch` (linhas 90-93) executa `setIsApproving(false)` e `setProblem(...)`. Se B estiver à espera, aparece "A aprovação não foi enviada", que se refere a A. Se B já estava a ser aprovada, o botão reativa-se e permite um segundo envio para B.
- **Impacto limitado:** a aprovação **não vai para a instância errada**, porque o URL usa o `instanceId` capturado no clique (linha 82) e o servidor exige o cookie dessa instância. O segundo evento não tem efeito: o workflow tem um único `waitForEvent` (worker/workflow.ts:53).

### 3. Mensagens do WebSocket sem validação (frontend)
- **Cenário:** uma versão futura do Worker envia uma mensagem sem `stepStatuses` a um separador com o frontend antigo. O `Object.entries` do reducer (linha 39) lança um erro fora do `try/catch` do `onmessage`. Não há error boundary, por isso a página fica em branco. O Worker atual envia sempre a forma correta.
- **Não é explorável por terceiros:** a ligação é à mesma origem e exige a chave do dono. Também não há XSS: os textos dos passos vêm de tabelas fixas (`WORKFLOW_STEPS`, `STATUS_LABEL`) e o React faz o escape.
- **Correção:** confirmar que `workflowStatus` e cada estado de passo pertencem às listas conhecidas, que `stepStatuses` é um objeto e que `currentStep` é string ou `null`.

### 4. Limpeza aproximada do DO (já aceite na auditoria anterior)
- **Cenário:** uma falha da Cloudflare em `MY_WORKFLOW.create` deixa um DO só com um hash e uma data durante cerca de 24 h. Não dá acesso a ninguém: a resposta é 403.
- **Correção:** a da tabela. Pode continuar aceite.

### 5. Exceção `--dry-run` demasiado larga no gate
- **Cenário:** `wrangler deploy --dry-run && wrangler deploy`, num só comando, corresponde à exceção. A publicação real segue sem lint, testes nem o pedido de confirmação do hook. Não afeta a app publicada, mas contorna a regra de aprovação do projeto.
- **Correção:** a da tabela.

## A verificar (não confirmado)

1. **Ligação inativa durante a espera:** não há tráfego da aplicação até à aprovação. Não confirmei se a Cloudflare ou um proxy intermédio fecha a ligação por inatividade antes dos 60 min. Se fechar, o ponto 1 passa a afetar esperas normais. Teste: deixar uma execução publicada em espera 10 a 15 min.
2. **Logs da Cloudflare:** confirmar no painel se os Workers Logs guardam o cabeçalho `Cookie` (já listado em CLAUDE.md).
3. **CSP no browser:** a auditoria anterior registou zero violações, mas com o frontend antigo. Repetir com o build atual e a consola aberta.

## Pontos pedidos em especial

- **XSS:** sem `dangerouslySetInnerHTML`, `innerHTML` ou `eval`. `CodeDisplay.tsx` realça uma constante fixa através de elementos React.
- **CSP:**
  - Os dois `style={...}` de `RouteArc.tsx:45` e `61` são aplicados pelo react-dom através do CSSOM (confirmado em `react-dom-client.production.js:1277-1289`), que `style-src 'self'` permite.
  - `strokeDasharray` e `transform` nos SVG são atributos de apresentação, não estilos inline.
  - O favicon `data:` está coberto por `img-src`. Não há fontes, imagens ou scripts externos: `Inter` só é usada se estiver instalada no dispositivo.
  - Os shaders WebGL são constantes e não precisam de `unsafe-eval`.
- **Instância errada e corridas:** `handleStart` põe `instanceId` a `null` antes de criar a nova, o que repõe o estado, e a flag `active` ignora mensagens de ligações substituídas. A exceção é o ponto 2.
- **Aprovação duplicada:** o botão fica desativado durante o envio e assim continua depois do sucesso. Repetir após uma resposta perdida pode enviar um segundo evento, sem efeito.
- **Fugas de recursos:** WebSocket, `setInterval`, `requestAnimationFrame`, observers e listener são todos limpos. Em WebGL, os dois shaders não são libertados com `deleteShader` (PlanetScene.tsx:112-126) e não há tratamento de `webglcontextlost`. É só higiene, porque o componente fica montado durante toda a vida da página.
- **Nomes dos passos:** coincidem em worker/workflow.ts:38-67, worker/durable-object.ts:53-56 e src/types.ts:63-84.
- **Prazo de 60 min:** coincide em src/App.tsx:14 e worker/workflow.ts:55. O cookie dura 65 min. A contagem no ecrã é aproximada, porque parte do relógio do browser.

## Verificado sem problemas

- **Autenticação e autorização:** `status`, `event` e `/ws` exigem a chave da instância (worker/index.ts:225-259).
- **Abuso e custos:** rate limiting antes de criar recursos. Um ID inventado em `/ws` não cria um DO.
- **Validação de entrada:** corpo limitado a 2 KB, campos em lista fechada, UUID validado.
- **WebSockets e DO no servidor:** `Origin` verificado, 5 ligações no máximo, mensagens inesperadas fecham a ligação. O cliente não acede aos métodos RPC.
- **Workflows:** o não-determinismo está dentro de `step.do` e o log só regista `approved` e o resultado do passo 1.
- **Segredos:** nenhum encontrado. `.dev.vars*` e `.env*` estão no `.gitignore`.
- **Respostas e erros:** genéricos, sem detalhes internos.
- **Cabeçalhos e CORS:** presentes na API e nas páginas. Sem CORS.
- **Frontend:** `encodeURIComponent` nos URLs e `rel="noopener noreferrer"` no link externo.
- **Configuração:** `compatibility_date` 2026-08-01. Não há ficheiros `.map` em `dist/client`.

## Compromissos já aceites em CLAUDE.md (não contados como problemas)

- Acumulação de cookies por instância até 65 min.
- 5 inícios/min por IPv4 em redes com NAT partilhado.
- Contadores de rate limiting por localização da Cloudflare (documentado como característica).

## Veredicto

**Pronto a publicar do ponto de vista da segurança.** Nenhum ponto é bloqueante. Recomendo corrigir os pontos 1 e 2 primeiro, porque afetam o uso real da aprovação, e o 5 para o gate cumprir a sua função. Antes de publicar faltam lint, typecheck, testes e `npm audit` (corridos pelo gate) e a aprovação explícita do utilizador.

## Verificações complementares (sessão principal, no mesmo código)

- Lint, typecheck, build e 28 testes: sem falhas.
- `npm audit --omit=dev`: 0 vulnerabilidades.
- CSP no browser ("A verificar" 3): fluxo completo com o build de produção e a CSP ativa, em computador e iPhone 13 emulado, sem violações na consola.
