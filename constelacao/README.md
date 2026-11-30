# Constelação de Skills

Mapa 3D das tuas skills **reais**. Mostra:
- cada skill como um agente, agrupado por assunto;
- as ligações entre skills que formam uma função (ex.: Prospeção → Propostas → Acompanhamento);
- as skills que **ainda não existem**, como agentes transparentes;
- quanto falta para cada função estar pronta, e qual é a próxima skill que compensa criar.

```
SKILL.md reais ─┐
.claude/agents ─┼─► npm run catalogo ─► catalogo.gerado.json ─┐
instaladas ─────┤   (valida tudo)                             ├─► Worker ─► /api/catalogo ─► 3D
constelacao.yaml┘                                             │
                         D1: funções e pedidos criados na app ┘   + histórico diário (cron)
```

## Como as skills entram no mapa

| Origem | Onde vive | Estado no mapa |
|---|---|---|
| As tuas skills | `skills/<id>/SKILL.md` | ativa |
| Subagentes do projeto | `../.claude/agents/*.md` | ativa |
| Skills instaladas no Claude | `skills-instaladas.json` (`npm run sync:instaladas`) | ativa |
| Skills por criar | `em_falta` em `constelacao.yaml` | transparente |
| Skills identificadas na app | D1 (`pedidos`) | transparente |

**Para ativar uma skill em falta:** no mapa, abre o agente transparente e carrega em **⤓ Esqueleto SKILL.md**, ou copia o pedido para o `skill-creator`. Guarda o ficheiro em `skills/<id>/SKILL.md`, completa-o e corre `npm run catalogo` (ou publica). O agente ganha cor sozinho, e um pedido feito na app com o mesmo id passa a ativo automaticamente.

O formato é o das Agent Skills: a mesma pasta funciona como skill no Claude Code (`~/.claude/skills/`) ou no claude.ai. O bloco `metadata` (assunto, entradas, saídas) só é usado aqui.

## Comandos (dentro de `constelacao/`)

| Objetivo | Comando |
|---|---|
| Instalar | `npm ci` |
| Atualizar a lista de skills instaladas (corre no teu computador) | `npm run sync:instaladas` |
| Compilar e validar o catálogo | `npm run catalogo` |
| Desenvolvimento local (http://localhost:8787) | `npm run dev -- --var DEV_MODE:1` |
| Tipos / testes | `npx tsc -b` / `npm test` |
| Validar a publicação sem publicar | `npm run check` |

## Publicar (Cloudflare)

1. **Base de dados:** `npx wrangler d1 create constelacao`. Cola o `database_id` em `wrangler.jsonc` e depois corre `npm run db:migrar`.
2. **Cloudflare Access** (painel Zero Trust → Access → Applications → Self-hosted):
   - domínio: o da app (domínio próprio, e/ou o `*.workers.dev`, ativando o Access nas definições do Worker);
   - política: *Allow* só para o teu email;
   - copia o **Application Audience (AUD) Tag** e o domínio da equipa (`<equipa>.cloudflareaccess.com`).
3. Em `wrangler.jsonc` → `vars`: `ACCESS_TEAM_DOMAIN` e `ACCESS_AUD`. Não são segredos.
4. **Auditoria de segurança**, mostrar o resultado e só depois `npm run deploy`.

## Segurança

- **Autenticação:** a API recusa tudo (403) sem um JWT do Access válido. O Worker verifica a assinatura RS256 com as chaves públicas da equipa, além do emissor, da audiência e da validade. Se o Access não estiver configurado, **falha fechada**. `DEV_MODE=1` só funciona em `localhost`.
- **Escritas** (`POST`/`DELETE`): `Origin` igual ao da app (contra CSRF), 30 por minuto por utilizador, só `application/json`, corpo até 4 KB, campos validados um a um, ids gerados pelo servidor, máximo de 200 funções e 200 pedidos.
- **Frontend:** CSP estrita (sem inline e sem CDN: o Three.js vai no bundle). Todo o texto vindo da API é escapado. As cores passam por validação `#rrggbb`.
- **Dados:** a D1 guarda só nomes de funções e skills e o email de quem as criou. Os logs nunca registam dados do utilizador.
- `skills-instaladas.json` guarda só o id e o início da descrição de cada skill instalada, nunca o conteúdo.
