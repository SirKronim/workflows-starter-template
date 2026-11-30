-- Funções (sequências de skills) criadas na app.
-- As funções base vêm de constelacao.yaml e não ficam aqui.
CREATE TABLE funcoes (
	id TEXT PRIMARY KEY,
	nome TEXT NOT NULL,
	palavras TEXT NOT NULL DEFAULT '',
	passos TEXT NOT NULL,            -- JSON: ["skill-a","skill-b",...]
	criado_por TEXT NOT NULL,
	criado_em TEXT NOT NULL
);

-- Skills que ainda não existem, identificadas na app (agentes transparentes).
-- Deixam de ser "pedidos" quando aparece um SKILL.md com o mesmo id.
CREATE TABLE pedidos (
	id TEXT PRIMARY KEY,
	nome TEXT NOT NULL,
	dominio TEXT NOT NULL,
	criado_por TEXT NOT NULL,
	criado_em TEXT NOT NULL
);

-- Uma linha por dia: evolução da prontidão.
CREATE TABLE historico (
	dia TEXT PRIMARY KEY,            -- AAAA-MM-DD (UTC)
	prontidao REAL NOT NULL,         -- 0..1, média das funções
	ativas INTEGER NOT NULL,
	em_falta INTEGER NOT NULL,
	funcoes_prontas INTEGER NOT NULL,
	funcoes_total INTEGER NOT NULL
);
