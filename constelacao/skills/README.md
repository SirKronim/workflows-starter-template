# As tuas skills

Cada pasta aqui é uma skill **ativa** na constelação.

1. Copia `_modelo/` para uma pasta com o id da skill (ex.: `propostas/`).
2. Em `SKILL.md`, põe `name:` igual ao nome da pasta e escolhe o `dominio` (ver `constelacao.yaml`).
3. Corre `npm run catalogo`: o agente transparente com esse id ganha vida.

O formato é o das Agent Skills do Claude: a mesma pasta pode ser copiada para
`~/.claude/skills/` ou carregada no claude.ai e funciona como skill a sério.
O bloco `metadata` só é usado pela constelação; o Claude ignora-o.

Dica: usa a skill **skill-creator** para escrever e testar cada skill.

**Subir de maturidade** (o mapa mede-a sozinho):
1. Rascunho: o `SKILL.md` existe.
2. Avaliada: pelo menos 3 avaliações em `evals/evals.json`. Cria-as **antes** de escrever muito.
3. Validada: testada com Haiku, Sonnet e Opus (`metadata.testada_com: "haiku, sonnet, opus"`).
