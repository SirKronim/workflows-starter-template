/**
 * Constelação de Skills: API.
 *
 * Todas as rotas /api/* exigem identidade (Cloudflare Access). Ordem das
 * verificações: identidade → método → (escritas) Origin → rate limit →
 * Content-Type → tamanho do corpo → validação estrita.
 * Os ficheiros estáticos (public/) são servidos antes do Worker e não contêm dados.
 */
import { verificarJwt } from "./access";
import { catalogoCompleto, CATALOGO_BASE, fotografar, idDeNome, MAX_FUNCOES, MAX_PEDIDOS } from "./catalogo";
import { erro, json, lerCorpo, objetoCom, texto } from "./seguranca";
import { ID_SKILL_RE, type PontoHistorico } from "../shared/tipos";

const MAX_CORPO = 4096;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Quem está a fazer o pedido? null = recusar. */
export async function identificar(req: Request, env: Env, url: URL): Promise<string | null> {
	// Desenvolvimento local: só com DEV_MODE=1 (em .dev.vars) E num endereço local.
	if (env.DEV_MODE === "1" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
		return "dev@localhost";
	}
	const token = req.headers.get("Cf-Access-Jwt-Assertion");
	if (!token) return null;
	return verificarJwt(token, { equipa: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD });
}

async function lerJson(req: Request, url: URL, env: Env, quem: string): Promise<unknown | Response> {
	if (req.headers.get("Origin") !== url.origin) return erro("Origem não permitida", 403);
	const { success } = await env.WRITE_LIMITER.limit({ key: quem });
	if (!success) return erro("Demasiados pedidos. Tenta daqui a um minuto.", 429);
	if (!(req.headers.get("Content-Type") ?? "").toLowerCase().startsWith("application/json")) {
		return erro("Content-Type tem de ser application/json", 415);
	}
	const corpo = await lerCorpo(req, MAX_CORPO);
	if (corpo === null) return erro("Pedido demasiado grande", 413);
	try {
		return JSON.parse(corpo);
	} catch {
		return erro("JSON inválido", 400);
	}
}

/** Só para DELETE: Origin + rate limit, sem corpo. */
async function verificarEscrita(req: Request, url: URL, env: Env, quem: string): Promise<Response | null> {
	if (req.headers.get("Origin") !== url.origin) return erro("Origem não permitida", 403);
	const { success } = await env.WRITE_LIMITER.limit({ key: quem });
	return success ? null : erro("Demasiados pedidos. Tenta daqui a um minuto.", 429);
}

async function criarFuncao(req: Request, url: URL, env: Env, quem: string): Promise<Response> {
	const v = await lerJson(req, url, env, quem);
	if (v instanceof Response) return v;
	const o = objetoCom(v, ["nome", "palavras", "passos"]);
	const nome = texto(o?.nome, 1, 60);
	const palavras = o?.palavras === undefined ? "" : texto(o.palavras, 0, 200);
	const passos = o?.passos;
	if (!o || nome === null || palavras === null || !Array.isArray(passos) || passos.length < 2 || passos.length > 20) {
		return erro("Dados inválidos: nome (1–60), palavras (até 200) e 2 a 20 passos", 400);
	}
	const cat = await catalogoCompleto(env.DB);
	const existentes = new Set(cat.skills.map((s) => s.id));
	if (!passos.every((p): p is string => typeof p === "string" && ID_SKILL_RE.test(p) && existentes.has(p))) {
		return erro("Há passos que não existem no catálogo", 400);
	}
	if (cat.funcoes.filter((f) => f.personalizada).length >= MAX_FUNCOES) return erro("Limite de funções atingido", 409);

	const id = crypto.randomUUID();
	await env.DB.prepare("INSERT INTO funcoes (id, nome, palavras, passos, criado_por, criado_em) VALUES (?, ?, ?, ?, ?, ?)")
		.bind(id, nome, palavras, JSON.stringify(passos), quem, new Date().toISOString())
		.run();
	await fotografar(env.DB);
	return json({ id }, 201);
}

async function criarPedido(req: Request, url: URL, env: Env, quem: string): Promise<Response> {
	const v = await lerJson(req, url, env, quem);
	if (v instanceof Response) return v;
	const o = objetoCom(v, ["nome", "dominio"]);
	const nome = texto(o?.nome, 2, 60);
	const dominio = o?.dominio;
	if (!o || nome === null || typeof dominio !== "string" || !CATALOGO_BASE.dominios.some((d) => d.id === dominio)) {
		return erro("Dados inválidos: nome (2–60) e um assunto existente", 400);
	}
	const cat = await catalogoCompleto(env.DB);
	if (cat.skills.filter((s) => s.origem === "pedido").length >= MAX_PEDIDOS) return erro("Limite de pedidos atingido", 409);

	const usados = new Set(cat.skills.map((s) => s.id));
	const base = idDeNome(nome);
	// Dois pedidos simultâneos com o mesmo nome: o segundo tenta o sufixo seguinte, sem erro 500
	for (let n = 1, tentativas = 0; tentativas < 5; n++) {
		const id = n === 1 ? base : `${base}-${n}`;
		if (usados.has(id)) continue;
		tentativas++;
		const r = await env.DB.prepare(
			"INSERT INTO pedidos (id, nome, dominio, criado_por, criado_em) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
		).bind(id, nome, dominio, quem, new Date().toISOString()).run();
		if (r.meta.changes) {
			await fotografar(env.DB);
			return json({ id }, 201);
		}
	}
	return erro("Não foi possível criar o pedido. Tenta de novo.", 409);
}

async function apagarFuncao(id: string, env: Env, quem: string): Promise<Response> {
	if (!UUID_RE.test(id)) return erro("Função não encontrada", 404);
	// Só quem a criou a pode apagar (404 também para as dos outros: não revela que existe)
	const r = await env.DB.prepare("DELETE FROM funcoes WHERE id = ? AND criado_por = ?").bind(id, quem).run();
	if (!r.meta.changes) return erro("Função não encontrada", 404);
	await fotografar(env.DB);
	return new Response(null, { status: 204 });
}

async function apagarPedido(id: string, env: Env, quem: string): Promise<Response> {
	if (!ID_SKILL_RE.test(id)) return erro("Pedido não encontrado", 404);
	const cat = await catalogoCompleto(env.DB);
	if (cat.funcoes.some((f) => f.personalizada && f.passos.includes(id))) {
		return erro("Esta skill está a ser usada numa função. Apaga primeiro a função.", 409);
	}
	const r = await env.DB.prepare("DELETE FROM pedidos WHERE id = ? AND criado_por = ?").bind(id, quem).run();
	if (!r.meta.changes) return erro("Pedido não encontrado", 404);
	await fotografar(env.DB);
	return new Response(null, { status: 204 });
}

async function historico(env: Env): Promise<Response> {
	const hoje = new Date().toISOString().slice(0, 10);
	const existe = await env.DB.prepare("SELECT 1 FROM historico WHERE dia = ?").bind(hoje).first();
	if (!existe) await fotografar(env.DB);
	const { results } = await env.DB.prepare(
		"SELECT dia, prontidao, ativas, em_falta, funcoes_prontas, funcoes_total FROM historico ORDER BY dia DESC LIMIT 365",
	).all<PontoHistorico>();
	return json(results.reverse());
}

export default {
	async fetch(req, env): Promise<Response> {
		const url = new URL(req.url);
		if (!url.pathname.startsWith("/api/")) return erro("Não encontrado", 404);

		const quem = await identificar(req, env, url);
		if (!quem) return erro("Acesso negado", 403);

		const [, , recurso, id, ...resto] = url.pathname.split("/");
		if (resto.length) return erro("Não encontrado", 404);

		try {
			switch (`${req.method} ${recurso}${id === undefined ? "" : "/:id"}`) {
				case "GET catalogo":
					return json({ ...(await catalogoCompleto(env.DB)), utilizador: quem });
				case "GET historico":
					return await historico(env);
				case "POST funcoes":
					return await criarFuncao(req, url, env, quem);
				case "POST pedidos":
					return await criarPedido(req, url, env, quem);
				case "DELETE funcoes/:id":
				case "DELETE pedidos/:id": {
					const bloqueio = await verificarEscrita(req, url, env, quem);
					if (bloqueio) return bloqueio;
					return recurso === "funcoes" ? await apagarFuncao(id ?? "", env, quem) : await apagarPedido(id ?? "", env, quem);
				}
			}
			const conhecida = ["catalogo", "historico", "funcoes", "pedidos"].includes(recurso ?? "");
			return conhecida ? erro("Método não permitido", 405) : erro("Não encontrado", 404);
		} catch {
			console.error("Erro interno na rota", recurso); // nunca registar dados do utilizador
			return erro("Erro interno", 500);
		}
	},

	async scheduled(_evento, env, ctx) {
		ctx.waitUntil(fotografar(env.DB));
	},
} satisfies ExportedHandler<Env>;
