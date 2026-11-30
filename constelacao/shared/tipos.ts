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
 * - propria: SKILL.md em constelacao/skills/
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
}

export interface Funcao {
	id: string;
	nome: string;
	palavras: string;
	passos: string[];
	personalizada: boolean;
}

export interface Catalogo {
	geradoEm: string;
	dominios: Dominio[];
	skills: Skill[];
	funcoes: Funcao[];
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
