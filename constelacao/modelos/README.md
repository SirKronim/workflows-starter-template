# Modelo de skill

As tuas skills vivem em `.claude/skills/<id>/` na **raiz do repositório**: o Claude Code carrega-as e a constelação mostra-as como ativas. Este modelo fica aqui, fora dessa pasta, para não ser carregado como skill.

1. Copia `modelos/SKILL.md` para `.claude/skills/<id>/SKILL.md` (ex.: `.claude/skills/propostas/`).
2. Em `SKILL.md`, põe `name:` igual ao nome da pasta e escolhe o `dominio` (ver `constelacao.yaml`).
3. Corre `npm run catalogo`: o agente transparente com esse id ganha vida.

O formato é o das Agent Skills: a mesma pasta também funciona em `~/.claude/skills/` (pessoal) ou carregada no claude.ai.
O bloco `metadata` só é usado pela constelação; o Claude ignora-o.

Dica: usa a skill **skill-creator** para escrever e testar cada skill.

**Subir de maturidade** (o mapa mede-a sozinho):
1. Rascunho: o `SKILL.md` existe.
2. Avaliada: pelo menos 3 avaliações em `evals/evals.json`. Cria-as **antes** de escrever muito.
3. Validada: testada com Haiku, Sonnet e Opus (`metadata.testada_com: "haiku, sonnet, opus"`).
