# CLAUDE.md: Constelação de Skills

Subprojeto independente (tem o seu próprio `package.json`; os comandos correm dentro de `constelacao/`). Ver `README.md`.

## Regras
- **Fonte da verdade:** skills ativas = ficheiros reais (`../.claude/skills/*/SKILL.md`, `../.claude/agents/*.md`, `skills-instaladas.json`). Nunca marcar uma skill como ativa no YAML nem na D1.
- Ao criar uma skill: `../.claude/skills/<id>/SKILL.md` (raiz do repo, onde o Claude Code a carrega; modelo em `modelos/SKILL.md`) com `name` = nome da pasta, `metadata.dominio` existente; depois `npm run catalogo` (falha com mensagens claras se algo estiver errado). Preferir a skill `skill-creator`.
- `worker/catalogo.gerado.json` e `public/app.js` são **gerados** (gitignored). Não editar.
- `shared/tipos.ts` é usado pelo Worker e pelo frontend: cálculos de prontidão, maturidade e orçamento só aí.
- Orquestradores (funções executáveis): `shared/orquestrador.ts`, testado em `test/orquestrador.test.ts` contra o validador oficial. Skills com `metadata.tipo: funcao` não são agentes, marcam a função como `executavel`.
- Regras de qualidade das skills: `scripts/analisar-skill.mjs` (testes em `scripts/analisar-skill.test.mjs`, `node --test`). Maturidade é **medida** (evals + `metadata.testada_com`); só `oficial: true` no YAML a declara.
- Após mudar `wrangler.jsonc`: `npm run cf-typegen`. Nova tabela/coluna: nova migração em `migrations/`.
- Versões exatas (sem `^`/`~`). `.npmrc` tem `legacy-peer-deps=true` (necessário para `@cloudflare/vitest-pool-workers`).

## Segurança
- Todas as rotas `/api/*` passam por `identificar()` (JWT do Cloudflare Access; falha fechada). Escritas: Origin → rate limit → Content-Type → tamanho → validação estrita. Erros sempre `{ error: "..." }` sem detalhes internos.
- Frontend: CSP sem inline. Não usar `style="..."` no HTML gerado (usar `data-cor`/`data-w` + `pintar()`), não usar CDNs, escapar tudo com `esc()`.
- Ao alterar rotas, acrescentar testes em `test/api.test.ts`.
- **Nunca publicar** sem auditoria de segurança, mostrar o resultado ao utilizador e ter a aprovação explícita dele.
