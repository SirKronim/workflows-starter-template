# Passagem da sessão na nuvem para o computador

Ramo: `claude/relaxed-hopper-4s8eph`. Sessão na nuvem de 30/11 a 01/12/2026. Tudo o que está descrito aqui está commitado e enviado para o GitHub.

## 1. Objetivo do utilizador

Ver as skills que tem, **agrupadas por assunto e como agentes 3D**, e as ligações entre elas que formam uma **função de negócio** (ex.: prospeção → propostas → acompanhamento de clientes). Concretamente:
- escolher ou montar um **caminho** (uma sequência de skills predefinida) para fazer uma função;
- ao pedir uma função, ver a **sequência recomendada**;
- se faltarem skills, ver o **agente transparente**, que é trabalho a fazer: definir essa skill.

Pediu para ser surpreendido. Escolheu a solução **B+C**: uma app Cloudflare (Worker + D1 + Access) **ligada às skills reais**, em vez de um catálogo inventado.

## 2. Preferências do utilizador (além das que já estão no CLAUDE.md)

- PT-PT; 55 anos, Portugal; autodidata; gosta de análise de dados, finanças e dashboards *high-end*. Apps elegantes, práticas, seguras e fiáveis.
- **Antes de publicar qualquer app:** auditoria de segurança, mostrar o resultado e só publicar com aprovação explícita. **Nada foi publicado.**
- Prefere trabalhar **no PC com Remote Control**. A sessão na nuvem foi aberta assim, não foi uma escolha dele. A pasta "00 - AI" do PC_NFS não estava disponível para sessões na nuvem (provavelmente a app Claude no PC precisa de atualização).
- Decisões que tomou:
  - **Skills todas em `.claude/skills/`** (raiz), para o Claude Code as carregar e a Constelação as mostrar.
  - **Propostas:** consultoria; entrega em **Word (.docx)**; preços **sem IVA + IVA 23% à parte**.
  - **Sem taxa diária:** a proposta leva uma **estimativa (600 €/dia)** marcada como pressuposto, em vez de ficar sem preço.
  - **A impressão digital da auditoria cobre `.claude/skills` e `.claude/agents`.**
  - **Dados da empresa** (`propostas/references/empresa.md`) ficam no git, porque o repositório é privado.

## 3. O que foi desenvolvido

### 3.1 Protótipo: `prototipos/constelacao-skills.html`
Página única (Three.js por CDN) com um catálogo de exemplo. É a primeira versão visual; ficou como referência.

### 3.2 App: `constelacao/` (subprojeto independente, tem `README.md` e `CLAUDE.md` próprios)
- **Compilador do catálogo** (`scripts/compilar-catalogo.mjs`, corre com `npm run catalogo`). Junta as skills **reais**:
  - `.claude/skills/*/SKILL.md` → origem "propria";
  - `.claude/agents/*.md` → "agente";
  - `skills-instaladas.json` → "instalada" (gerado por `npm run sync:instaladas` a partir de `~/.claude/skills`: **corre no PC**, para apanhar as skills reais do utilizador);
  - `constelacao.yaml` → assuntos, mapeamento das instaladas, skills **em falta** (os agentes transparentes) e **funções**.

  Gera `worker/catalogo.gerado.json` (gitignored).
- **Validador oficial de skills** (`scripts/analisar-skill.mjs`, com testes `node --test`). Aplica as regras da Anthropic:
  - `name`: até 64 caracteres, kebab-case, igual à pasta, sem `claude`/`anthropic`, sem XML;
  - `description`: até 1024 caracteres, diz QUANDO usar, escrita na 3.ª pessoa;
  - SKILL.md com menos de 500 linhas; referências a um só nível.

  Uma skill mal formada é ignorada com aviso; só os orquestradores bloqueiam o catálogo. `metadata.constelacao: false` deixa uma skill fora do mapa.
- **Maturidade medida em 4 níveis:**
  - 0 em falta;
  - 1 rascunho;
  - 2 avaliada: 3 ou mais avaliações (pastas `evals/<caso>/case.yaml` do skill-creator, ou `evals.json`);
  - 3 validada: avaliada e com `metadata.testada_com: "haiku, sonnet, opus"`.

  As skills oficiais são marcadas `oficial: true` no YAML.
- **Custo em tokens** por skill (estimativa de ~4 caracteres por token) e **orçamento de contexto**.
- **Worker** (`worker/`):
  - API `/api/catalogo`, `/api/historico`, `POST/DELETE /api/funcoes` e `/api/pedidos`;
  - **JWT do Cloudflare Access** verificado no Worker (RS256, iss/aud/exp; falha fechada; `DEV_MODE=1` só em localhost);
  - escritas com Origin, rate limit (30/min por utilizador), JSON até 4 KB, validação estrita, recusa de caracteres invisíveis, só o dono apaga;
  - D1 com funções e pedidos criados na app e um **histórico diário** de prontidão (cron);
  - `workers_dev`/`preview_urls` desligados; `invocation_logs` desligado.
- **Frontend** (`src/app.ts`, bundle esbuild, Three.js incluído e não por CDN, CSP estrita sem inline):
  - constelação 3D com agentes por assunto e agentes transparentes;
  - pesquisa "O que queres fazer?";
  - **funções e caminhos** com cometas, voo pelo caminho e modo **Montar caminho**;
  - **Plano de construção**: criar (por impacto), avaliar e orçamento de contexto;
  - **◐ Maturidade**: mapa de calor;
  - **◧ 2D**: vista em linha de metro;
  - **▶ funções executáveis**;
  - esqueleto SKILL.md e pedido para o skill-creator.
- **Funções executáveis** (`shared/orquestrador.ts`). Gera um SKILL.md orquestrador: checklist, verificação por passo, confirmação antes de ações externas e aviso de que os nomes são dados e não instruções. Quando há texto vindo da app, leva `disable-model-invocation: true`. Instalado em `.claude/skills/funcao-*/`, o compilador marca a função como ▶.
- **Testes:** 27 em vitest (API, Access, orquestrador) e 7 do validador. Os 28 da raiz continuam a passar; a raiz ignora `constelacao/`.

### 3.3 "Sequências" (funções)
Uma **função** é uma sequência ordenada de skills que entrega um resultado de negócio. Há duas origens:
- **base:** em `constelacao.yaml` → `funcoes:`, com id, nome, palavras-chave e passos (ids de skills, ativas ou em falta);
- **criadas na app:** botão "＋ Montar caminho", guardadas na D1.

Para cada função calcula-se a **prontidão** (% de passos com skill ativa). O **Plano de construção** ordena as skills em falta por quantas funções ficam completas.

Há 10 funções base:

| Função | Prontidão |
|---|---|
| Relatório de pesquisa | 100%, ▶ executável |
| Apresentação a cliente | 100% |
| Conquistar um novo cliente | 40% |
| Publicar uma app segura | 67% |
| Fidelizar a carteira | — |
| Do contrato ao dinheiro | — |
| Dashboard de vendas | — |
| Carteira de investimentos | — |
| Campanha de captação | — |
| Fecho mensal | — |

As funções sem número dependem sobretudo das skills de negócio em falta.

### 3.4 Skills em `.claude/skills/`
- `funcao-relatorio-de-pesquisa/`: orquestrador **gerado** (Pesquisa aprofundada → Docs → PDF). Para o atualizar, gera-se de novo a partir da app.
- `propostas/`: **primeira skill de negócio**, em nível **Validada**:
  - `SKILL.md`;
  - `references/estrutura.md`, `precos.md` e `empresa.md` (**por preencher**: taxa diária e contactos);
  - `scripts/calcular_investimento.py` (Decimal, formato `7 800,00 €`, opcionais fora do total, entradas validadas);
  - `evals/`: 3 casos. Passaram 100% em Haiku, Sonnet e Opus. Sem a skill, o Opus também passa os critérios; a skill acrescenta consistência, contas pelo script e nada inventado.
- O modelo de skill está em `constelacao/modelos/SKILL.md`, fora de `.claude/skills` para não ser carregado.

### 3.5 Segurança
Seis auditorias com o subagente `workers-security-reviewer`. Todas deram 0 críticos e 0 altos; os médios e baixos foram corrigidos e têm testes. O histórico está em `.claude/last-security-audit.md`.

## 4. Pedidos em aberto ou a meio

1. **Preencher `propostas/references/empresa.md`**: taxa diária, nome, NIF, contactos. O utilizador ainda não deu estes dados.
2. **Tornar "Apresentação a cliente" executável** (▶): proposto, ainda não pedido.
3. **Criar a próxima skill do Plano de construção**, com o mesmo processo do skill-creator (avaliações e depois Haiku, Sonnet e Opus).
4. **Correr `npm run sync:instaladas` no PC** (dentro de `constelacao/`), para o mapa mostrar as skills reais do utilizador e não só as deste contentor.
5. **Publicar** (só com auditoria + aprovação):
   - `wrangler d1 create constelacao` e colar o `database_id`;
   - criar a aplicação no Cloudflare Access (só o dono) e preencher `ACCESS_TEAM_DOMAIN`/`ACCESS_AUD`;
   - `npm run db:migrar`.
6. **Do benchmark, falta o ponto 7:** "atividade real", com um hook a registar que skills o Claude usa. Ficou para o fim, por implicar guardar dados de uso.
7. **Opcional:** otimizar a descrição da skill `propostas` com o script `run_loop` do skill-creator. Precisa de `claude -p`, ou seja, do PC.

## 5. Problemas conhecidos e notas

- O `npm install` em `constelacao/` precisa de `legacy-peer-deps` (já está no `.npmrc`).
- Nos testes, o Haiku tentou por duas vezes usar ferramentas de sessões (enviar uma mensagem, arquivar). Ambas as tentativas foram recusadas pelas permissões e não tiveram efeito. Convém manter as permissões restritas quando se usa o Haiku.
- `.dev.vars*` são de leitura proibida. Em desenvolvimento local usa-se `npm run dev -- --var DEV_MODE:1`.
- Os critérios atuais da `propostas` não distinguem "com skill" de "sem skill". Na próxima versão, acrescentar critérios mais exigentes (uso de `empresa.md`, nome do ficheiro, consistência entre o texto e a tabela).
- Os resultados das avaliações (viewer, docx gerados) ficaram no scratchpad da nuvem e **não** estão no repositório. Não são necessários.

## 6. Próximos passos sugeridos

1. Atualizar a app Claude no PC e, em `constelacao/`, correr `npm ci && npm run sync:instaladas && npm run dev -- --var DEV_MODE:1`.
2. Preencher `empresa.md` e testar a skill `propostas` com um caso real.
3. Escolher a próxima skill no Plano de construção.
4. Quando quiser publicar: auditoria, aprovação, depois D1 + Access + deploy.
