/**
 * Tipos e cálculos partilhados pelo Worker e pelo frontend.
 */

export interface Dominio {
	id: string;
	nome: string;
	cor: string; // #rrggbb
}

/**
 * De onde vem a skill:
 * - propria: SKILL.md em .claude/skills/ (raiz do repositório)
 * - agente: subagente em .claude/agents/
 * - instalada: skill instalada no Claude (skills-instaladas.json)
 * - em-falta: declarada em constelacao.yaml, ainda sem SKILL.md
 * - pedido: identificada na app, guardada na D1
 */
export type Origem = "propria" | "agente" | "instalada" | "em-falta" | "pedido";

export interface Skill {
	id: string;
	nome: string;
	dominio: string;
	ativa: boolean;
	origem: Origem;
	descricao: string;
	entradas: string;
	saidas: string;
	/** 0 em falta · 1 rascunho · 2 avaliada (≥ 3 avaliações) · 3 validada (avaliada e testada nos 3 modelos) */
	nivel: Nivel;
	avaliacoes: number;
	/** Testada com que modelos (haiku, sonnet, opus) */
	modelos: string[];
	/** Estimativa: "sempre" = nome+descrição (sempre no contexto); "ativacao" = SKILL.md completo */
	tokens: { sempre: number; ativacao: number } | null;
	/** Avisos de qualidade pelas regras oficiais */
	avisos: string[];
	/** Maturidade declarada (skills oficiais), não medida */
	oficial: boolean;
}

export type Nivel = 0 | 1 | 2 | 3;
export const NIVEIS = ["Em falta", "Rascunho", "Avaliada", "Validada"] as const;

export interface Funcao {
	id: string;
	nome: string;
	palavras: string;
	passos: string[];
	personalizada: boolean;
	/** id da skill orquestradora instalada (metadata.funcao), se a função já for executável */
	executavel: string | null;
}

export interface Catalogo {
	geradoEm: string;
	dominios: Dominio[];
	skills: Skill[];
	funcoes: Funcao[];
	/** id da função → id da skill orquestradora (inclui funções criadas na app) */
	orquestradores?: Record<string, string>;
}

export interface PontoHistorico {
	dia: string;
	prontidao: number;
	ativas: number;
	em_falta: number;
	funcoes_prontas: number;
	funcoes_total: number;
}

export interface RespostaCatalogo extends Catalogo {
	utilizador: string;
}

/** Fração (0..1) dos passos de uma função que já têm skill ativa. */
export function prontidao(f: Funcao, porId: Map<string, Skill>): number {
	if (f.passos.length === 0) return 0;
	const ativos = f.passos.filter((id) => porId.get(id)?.ativa).length;
	return ativos / f.passos.length;
}

export function resumo(c: Pick<Catalogo, "skills" | "funcoes">) {
	const porId = new Map(c.skills.map((s) => [s.id, s]));
	const ativas = c.skills.filter((s) => s.ativa).length;
	const rs = c.funcoes.map((f) => prontidao(f, porId));
	return {
		ativas,
		emFalta: c.skills.length - ativas,
		funcoesProntas: rs.filter((r) => r === 1).length,
		funcoesTotal: c.funcoes.length,
		prontidaoMedia: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 0,
		maturidadeMedia: maturidadeMedia(c),
	};
}

/** Maturidade média (0..1) das skills que entram em pelo menos uma função. */
export function maturidadeMedia(c: Pick<Catalogo, "skills" | "funcoes">): number {
	const usadas = new Set(c.funcoes.flatMap((f) => f.passos));
	const ss = c.skills.filter((s) => usadas.has(s.id));
	return ss.length ? ss.reduce((a, s) => a + s.nivel, 0) / (ss.length * 3) : 0;
}

/** Skills ativas que ainda não estão validadas, pela ordem de impacto (funções em que entram). */
export function porAvaliar(c: Pick<Catalogo, "skills" | "funcoes">) {
	return c.skills
		.filter((s) => s.ativa && s.nivel < 3)
		.map((s) => ({ skill: s, funcoes: c.funcoes.filter((f) => f.passos.includes(s.id)).length }))
		.filter((x) => x.funcoes > 0)
		.sort((a, b) => b.funcoes - a.funcoes || a.skill.nivel - b.skill.nivel);
}

/** Orçamento de contexto: tokens que as descrições ocupam sempre, e as skills mais pesadas. */
export function orcamentoContexto(c: Pick<Catalogo, "skills">) {
	const com = c.skills.filter((s) => s.ativa && s.tokens);
	return {
		sempre: com.reduce((a, s) => a + (s.tokens?.sempre ?? 0), 0),
		maisPesadas: [...com].sort((a, b) => (b.tokens?.ativacao ?? 0) - (a.tokens?.ativacao ?? 0)).slice(0, 5),
	};
}

/** Skills em falta ordenadas pelo impacto: quantas funções ficam completas só com ela. */
export function rankingLacunas(c: Pick<Catalogo, "skills" | "funcoes">) {
	const porId = new Map(c.skills.map((s) => [s.id, s]));
	return c.skills
		.filter((s) => !s.ativa)
		.map((s) => {
			const funcoes = c.funcoes.filter((f) => f.passos.includes(s.id));
			const desbloqueia = funcoes.filter((f) =>
				f.passos.every((id) => id === s.id || porId.get(id)?.ativa),
			).length;
			// "Aproxima": soma do ganho de prontidão em todas as funções onde entra
			const ganho = funcoes.reduce(
				(a, f) => a + f.passos.filter((id) => id === s.id).length / f.passos.length,
				0,
			);
			return { skill: s, funcoes, desbloqueia, ganho };
		})
		.sort((a, b) => b.desbloqueia - a.desbloqueia || b.ganho - a.ganho);
}

export const ID_SKILL_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
