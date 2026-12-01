/**
 * Análise de uma skill: validação pelas regras oficiais, maturidade e custo em tokens.
 * Funções puras (sem acesso ao disco), testadas em analisar-skill.test.mjs.
 *
 * Regras: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices
 */

export const LIMITES = { nome: 64, descricao: 1024, linhas: 500, tokensAtivacao: 5000 };

const NOME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const XML_RE = /<\/?[a-z!][^<>]*>/i;
const RESERVADAS = ["anthropic", "claude"];
const GENERICOS = new Set(["helper", "helpers", "utils", "tools", "documents", "data", "files", "misc"]);
const QUANDO_RE = /\b(quando|usar|use|utilizar|when|sempre que)\b/i;
const PESSOA_RE = /\b(eu |posso|podes|vou |ajudo-te|ajudar-te|I can|I will|you can|let me)\b/i;
const MODELOS = ["haiku", "sonnet", "opus"];

/** Estimativa simples: ~4 caracteres por token (é uma ordem de grandeza, não uma contagem exata). */
export const estimarTokens = (texto) => Math.ceil(String(texto ?? "").length / 4);

export function custoTokens(fm, textoCompleto) {
	return {
		sempre: estimarTokens(`${fm?.name ?? ""} ${fm?.description ?? ""}`), // nível 1: sempre no contexto
		ativacao: estimarTokens(textoCompleto), // nível 2: quando a skill é acionada
	};
}

/**
 * @param {{ fm: Record<string, unknown>, corpo: string, pasta: string, existe: (caminho: string) => boolean }} s
 * @returns {{ erros: string[], avisos: string[] }}
 */
export function validarSkill({ fm, corpo, pasta, existe }) {
	const erros = [];
	const avisos = [];
	const nome = fm?.name;
	const desc = fm?.description;

	if (typeof nome !== "string" || !nome) erros.push("falta o campo name");
	else {
		if (nome.length > LIMITES.nome) erros.push(`name tem ${nome.length} caracteres (máximo ${LIMITES.nome})`);
		if (!NOME_RE.test(nome)) erros.push("name só pode ter minúsculas, números e hífenes simples (sem hífen no início ou no fim)");
		for (const r of RESERVADAS) if (nome.includes(r)) erros.push(`name não pode conter a palavra reservada "${r}"`);
		if (XML_RE.test(nome)) erros.push("name não pode ter etiquetas XML");
		if (nome !== pasta) erros.push(`name ("${nome}") devia ser igual ao nome da pasta ("${pasta}")`);
		if (GENERICOS.has(nome)) avisos.push(`nome demasiado genérico ("${nome}"): diz o que a skill faz`);
	}

	if (typeof desc !== "string" || !desc.trim()) erros.push("falta o campo description");
	else {
		if (desc.length > LIMITES.descricao) erros.push(`description tem ${desc.length} caracteres (máximo ${LIMITES.descricao})`);
		else if (XML_RE.test(desc)) erros.push("description não pode ter etiquetas XML");
		if (!QUANDO_RE.test(desc)) avisos.push("a description deve dizer QUANDO usar a skill (ex.: \"Usar quando…\")");
		if (PESSOA_RE.test(desc)) avisos.push("escreve a description na 3.ª pessoa (\"Gera propostas…\", não \"Posso…\" nem \"Podes…\")");
		if (desc.trim().length < 40) avisos.push("description demasiado vaga: diz o que faz e com que gatilhos");
	}

	const linhas = String(corpo ?? "").split("\n").length;
	if (linhas > LIMITES.linhas) avisos.push(`SKILL.md tem ${linhas} linhas: mantém abaixo de ${LIMITES.linhas} e passa o detalhe para ficheiros de referência`);

	// Ligações relativas a ficheiros: devem existir, estar a um só nível e usar "/"
	for (const [, alvo] of String(corpo ?? "").matchAll(/\]\(([^)\s]+)\)/g)) {
		if (/^(https?:|mailto:|#)/i.test(alvo)) continue;
		if (alvo.includes("\\")) { avisos.push(`usa "/" nos caminhos, não "\\" (${alvo})`); continue; }
		const caminho = alvo.split("#")[0].replace(/^\.\//, "");
		// Qualquer ".." ou caminho absoluto sai da pasta: recusar ANTES de tocar no disco
		if (caminho.startsWith("/") || caminho.split("/").includes("..")) { avisos.push(`a ligação ${alvo} sai da pasta da skill`); continue; }
		if (caminho.split("/").length > 2) avisos.push(`a referência ${alvo} está a mais de um nível do SKILL.md`);
		if (!existe(caminho)) avisos.push(`ligação partida: ${alvo} não existe`);
	}
	return { erros, avisos };
}

/**
 * Número de avaliações, nos formatos do skill-creator:
 * - atual: uma pasta por caso em evals/<caso>/ (com case.yaml): `pastasCaso`
 * - antigo: entradas em evals/evals.json; ou, sem nenhum dos dois, ficheiros soltos em evals/
 */
export function contarAvaliacoes(evalsJson, ficheirosEvals, pastasCaso = []) {
	let antigo = 0;
	if (evalsJson !== undefined) {
		const v = Array.isArray(evalsJson) ? evalsJson : evalsJson?.evals;
		if (Array.isArray(v)) antigo = v.length;
	} else if (!pastasCaso.length) {
		antigo = (ficheirosEvals ?? []).filter((f) => /\.(json|md|ya?ml)$/i.test(f) && f !== "evals.json").length;
	}
	// Com os dois formatos, o mesmo teste pode estar nos dois: conta o maior, não a soma
	return Math.max(pastasCaso.length, antigo);
}

/** Modelos declarados em metadata.testada_com ("haiku, sonnet, opus" ou lista). */
export function modelosTestados(v) {
	const lista = Array.isArray(v) ? v : String(v ?? "").split(/[,;\s]+/);
	return MODELOS.filter((m) => lista.some((x) => String(x).toLowerCase().includes(m)));
}

/**
 * Maturidade (0–3):
 * 0 em falta · 1 rascunho (existe, < 3 avaliações) · 2 avaliada (≥ 3 avaliações)
 * 3 validada (≥ 3 avaliações e testada com Haiku, Sonnet e Opus), como pedem as boas práticas.
 */
export function maturidade({ ativa, avaliacoes, modelos }) {
	if (!ativa) return 0;
	if (avaliacoes < 3) return 1;
	return modelos.length === MODELOS.length ? 3 : 2;
}
