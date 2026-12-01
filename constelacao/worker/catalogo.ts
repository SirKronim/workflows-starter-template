/**
 * Catálogo final = catálogo compilado (skills reais + constelacao.yaml)
 *                + pedidos e funções criados na app (D1).
 */
import base from "./catalogo.gerado.json";
import { type Catalogo, type Funcao, type Skill, resumo } from "../shared/tipos";

/** Campos de uma skill que ainda não existe (nível 0, sem custo nem avaliações). */
const SEM_QUALIDADE = { nivel: 0, avaliacoes: 0, modelos: [], tokens: null, avisos: [], oficial: false } as const satisfies Partial<Skill>;

export const CATALOGO_BASE = base as Catalogo;
export const MAX_FUNCOES = 200;
export const MAX_PEDIDOS = 200;

interface LinhaFuncao { id: string; nome: string; palavras: string; passos: string }
interface LinhaPedido { id: string; nome: string; dominio: string }

export async function catalogoCompleto(db: D1Database): Promise<Catalogo> {
	const [fs, ps] = await db.batch([
		db.prepare("SELECT id, nome, palavras, passos FROM funcoes ORDER BY criado_em"),
		db.prepare("SELECT id, nome, dominio FROM pedidos ORDER BY criado_em"),
	]);
	const skills = new Map<string, Skill>(CATALOGO_BASE.skills.map((s) => [s.id, s]));
	const dominios = new Set(CATALOGO_BASE.dominios.map((d) => d.id));
	const omissao = CATALOGO_BASE.dominios.at(-1)?.id ?? "ferramentas";

	// Um pedido cuja skill já existe (SKILL.md criado entretanto) é ignorado: "graduou-se".
	for (const p of (ps?.results ?? []) as unknown as LinhaPedido[]) {
		if (skills.has(p.id)) continue;
		skills.set(p.id, {
			id: p.id, nome: p.nome, dominio: dominios.has(p.dominio) ? p.dominio : omissao,
			ativa: false, origem: "pedido", descricao: "Identificada na app. Ainda por definir.", entradas: "", saidas: "", ...SEM_QUALIDADE, modelos: [], avisos: [],
		});
	}

	const funcoes: Funcao[] = [...CATALOGO_BASE.funcoes];
	for (const f of (fs?.results ?? []) as unknown as LinhaFuncao[]) {
		let passos: string[] = [];
		try {
			const v: unknown = JSON.parse(f.passos);
			if (Array.isArray(v)) passos = v.filter((x): x is string => typeof x === "string");
		} catch { /* linha corrompida: fica sem passos */ }
		// Passo que deixou de existir (ex.: retirado do YAML): mostrado como skill em falta
		for (const id of passos) {
			if (!skills.has(id)) {
				skills.set(id, { id, nome: id, dominio: omissao, ativa: false, origem: "em-falta", descricao: "Já não está no catálogo.", entradas: "", saidas: "", ...SEM_QUALIDADE, modelos: [], avisos: [] });
			}
		}
		funcoes.push({ id: f.id, nome: f.nome, palavras: f.palavras, passos, personalizada: true, executavel: CATALOGO_BASE.orquestradores?.[f.id] ?? null });
	}

	// orquestradores não sai na resposta: já está aplicado em cada função (executavel)
	return { geradoEm: CATALOGO_BASE.geradoEm, dominios: CATALOGO_BASE.dominios, skills: [...skills.values()], funcoes };
}

/** Grava (ou atualiza) a fotografia de hoje da prontidão. */
export async function fotografar(db: D1Database, hoje = new Date()): Promise<void> {
	const r = resumo(await catalogoCompleto(db));
	await db
		.prepare(
			`INSERT INTO historico (dia, prontidao, ativas, em_falta, funcoes_prontas, funcoes_total)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
			 ON CONFLICT(dia) DO UPDATE SET prontidao = ?2, ativas = ?3, em_falta = ?4, funcoes_prontas = ?5, funcoes_total = ?6`,
		)
		.bind(hoje.toISOString().slice(0, 10), r.prontidaoMedia, r.ativas, r.emFalta, r.funcoesProntas, r.funcoesTotal)
		.run();
}

/** id em kebab-case a partir de um nome ("Análise de concorrência" → "analise-de-concorrencia"). */
export function idDeNome(nome: string): string {
	const s = nome.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 56).replace(/-+$/, "");
	return s || "skill";
}
