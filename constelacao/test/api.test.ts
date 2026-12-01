import { SELF, env, createScheduledController, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import worker from "../worker/index";
import type { RespostaCatalogo, PontoHistorico } from "../shared/tipos";

const LOCAL = "http://localhost";

function escrever(caminho: string, corpo: unknown, extra: Record<string, string> = {}, metodo = "POST") {
	return SELF.fetch(`${LOCAL}${caminho}`, {
		method: metodo,
		headers: { Origin: LOCAL, "Content-Type": "application/json", ...extra },
		body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
	});
}
async function catalogo(): Promise<RespostaCatalogo> {
	return (await (await SELF.fetch(`${LOCAL}/api/catalogo`)).json()) as RespostaCatalogo;
}

describe("acesso", () => {
	it("recusa a API sem identidade num domínio real (falha fechada sem Access configurado)", async () => {
		const res = await SELF.fetch("https://constelacao.example.com/api/catalogo");
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({ error: "Acesso negado" });
	});

	it("DEV_MODE só funciona em localhost", async () => {
		const ctx = createExecutionContext();
		const res = await worker.fetch!(new Request("https://constelacao.example.com/api/catalogo") as never, { ...env, DEV_MODE: "1" });
		await waitOnExecutionContext(ctx);
		expect(res.status).toBe(403);
		const local = await worker.fetch!(new Request("http://127.0.0.1:8787/api/catalogo") as never, { ...env, DEV_MODE: "1" });
		expect(local.status).toBe(200);
		const semDev = await worker.fetch!(new Request("http://localhost/api/catalogo") as never, { ...env, DEV_MODE: undefined });
		expect(semDev.status).toBe(403);
	});

	it("recusa um JWT forjado mesmo com o Access configurado", async () => {
		const ctx = createExecutionContext();
		const req = new Request("https://constelacao.example.com/api/catalogo", {
			headers: { "Cf-Access-Jwt-Assertion": "eyJhbGciOiJub25lIn0.eyJlbWFpbCI6ImFAYi5jIn0." },
		});
		const res = await worker.fetch!(req as never, { ...env, ACCESS_TEAM_DOMAIN: "equipa.cloudflareaccess.com", ACCESS_AUD: "a".repeat(64) });
		await waitOnExecutionContext(ctx);
		expect(res.status).toBe(403);
	});

	it("as respostas da API têm cabeçalhos de segurança", async () => {
		const res = await SELF.fetch(`${LOCAL}/api/catalogo`);
		expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
		expect(res.headers.get("Cache-Control")).toBe("no-store");
		expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
	});
});

describe("catálogo", () => {
	it("junta skills reais e em falta, e as funções do YAML", async () => {
		const c = await catalogo();
		expect(c.utilizador).toBe("dev@localhost");
		expect(c.skills.some((s) => s.origem === "agente" && s.ativa)).toBe(true);
		expect(c.skills.some((s) => s.origem === "em-falta" && !s.ativa)).toBe(true);
		const ids = new Set(c.skills.map((s) => s.id));
		for (const f of c.funcoes) for (const p of f.passos) expect(ids.has(p)).toBe(true);
	});

	it("maturidade e custo: em falta = nível 0 sem custo; ativas com tokens; oficiais validadas", async () => {
		const c = await catalogo();
		for (const s of c.skills) {
			expect([0, 1, 2, 3]).toContain(s.nivel);
			if (!s.ativa) expect(s).toMatchObject({ nivel: 0, tokens: null, avaliacoes: 0 });
			else expect(s.tokens?.ativacao).toBeGreaterThan(0);
		}
		expect(c.skills.find((s) => s.id === "pdf")).toMatchObject({ oficial: true, nivel: 3 });
		const auditor = c.skills.find((s) => s.origem === "agente");
		expect(auditor?.nivel).toBe(1); // existe, mas ainda sem avaliações
	});

	it("rotas desconhecidas e métodos errados", async () => {
		expect((await SELF.fetch(`${LOCAL}/api/nada`)).status).toBe(404);
		expect((await SELF.fetch(`${LOCAL}/api/catalogo`, { method: "PUT" })).status).toBe(405);
		expect((await SELF.fetch(`${LOCAL}/api/catalogo/x/y`)).status).toBe(404);
	});
});

describe("escritas", () => {
	it("cria um pedido (agente transparente) e uma função que o usa; não deixa apagar o pedido em uso", async () => {
		const p = await escrever("/api/pedidos", { nome: "Análise de concorrência", dominio: "vendas" });
		expect(p.status).toBe(201);
		const { id: pid } = (await p.json()) as { id: string };
		expect(pid).toBe("analise-de-concorrencia");

		const f = await escrever("/api/funcoes", { nome: "Entrar num mercado novo", passos: ["deep-research", pid, "propostas"] });
		expect(f.status).toBe(201);
		const { id: fid } = (await f.json()) as { id: string };

		const c = await catalogo();
		expect(c.skills.find((s) => s.id === pid)).toMatchObject({ origem: "pedido", ativa: false });
		expect(c.funcoes.find((x) => x.id === fid)).toMatchObject({ personalizada: true, passos: ["deep-research", pid, "propostas"] });

		expect((await escrever(`/api/pedidos/${pid}`, undefined, {}, "DELETE")).status).toBe(409);
		expect((await escrever(`/api/funcoes/${fid}`, undefined, {}, "DELETE")).status).toBe(204);
		expect((await escrever(`/api/pedidos/${pid}`, undefined, {}, "DELETE")).status).toBe(204);
		expect((await escrever(`/api/funcoes/${fid}`, undefined, {}, "DELETE")).status).toBe(404);
	});

	it("só quem criou pode apagar (404 para os outros)", async () => {
		const f = await escrever("/api/funcoes", { nome: "Do dono", passos: ["deep-research", "pdf"] });
		const { id } = (await f.json()) as { id: string };
		const p = await escrever("/api/pedidos", { nome: "Skill do dono", dominio: "vendas" });
		const { id: pid } = (await p.json()) as { id: string };
		await env.DB.prepare("UPDATE funcoes SET criado_por = 'outra@pessoa.pt' WHERE id = ?").bind(id).run();
		await env.DB.prepare("UPDATE pedidos SET criado_por = 'outra@pessoa.pt' WHERE id = ?").bind(pid).run();
		expect((await escrever(`/api/funcoes/${id}`, undefined, {}, "DELETE")).status).toBe(404);
		expect((await escrever(`/api/pedidos/${pid}`, undefined, {}, "DELETE")).status).toBe(404);
	});

	it("o catálogo nunca expõe quem criou cada item", async () => {
		const txt = await (await SELF.fetch(`${LOCAL}/api/catalogo`)).text();
		expect(txt).not.toContain("criado_por");
		expect(txt).not.toContain("outra@pessoa.pt");
	});

	it("um pedido com nome repetido recebe um id novo", async () => {
		const a = (await (await escrever("/api/pedidos", { nome: "Prospeção", dominio: "vendas" })).json()) as { id: string };
		expect(a.id).toBe("prospecao-2"); // "prospecao" já existe no YAML
	});

	it("recusa Origin de outro site (CSRF)", async () => {
		const r = await escrever("/api/pedidos", { nome: "X y", dominio: "vendas" }, { Origin: "https://mau.example" });
		expect(r.status).toBe(403);
		const d = await escrever("/api/funcoes/00000000-0000-4000-8000-000000000000", undefined, { Origin: "https://mau.example" }, "DELETE");
		expect(d.status).toBe(403);
	});

	it("valida tipo, tamanho e campos", async () => {
		expect((await escrever("/api/pedidos", { nome: "Ok ok", dominio: "vendas" }, { "Content-Type": "text/plain" })).status).toBe(415);
		expect((await escrever("/api/pedidos", "x".repeat(5000))).status).toBe(413);
		expect((await escrever("/api/pedidos", "{nao json")).status).toBe(400);
		expect((await escrever("/api/pedidos", { nome: "Ok ok", dominio: "inexistente" })).status).toBe(400);
		expect((await escrever("/api/pedidos", { nome: "Ok ok", dominio: "vendas", admin: true })).status).toBe(400);
		expect((await escrever("/api/funcoes", { nome: "F", passos: ["deep-research"] })).status).toBe(400);
		expect((await escrever("/api/funcoes", { nome: "F", passos: ["deep-research", "nao-existe"] })).status).toBe(400);
		expect((await escrever("/api/funcoes", { nome: "F", passos: ["deep-research", "pdf", 3] })).status).toBe(400);
		expect((await escrever("/api/funcoes", { nome: "", passos: ["deep-research", "pdf"] })).status).toBe(400);
	});

	it("recusa caracteres invisíveis ou de formatação (bidi, tags, zero-width) nos nomes", async () => {
		for (const nome of ["Fecho\u{E0049}\u{E0047} mensal", "Fecho \u202Emensal", "Fecho\u200Bmensal"]) {
			expect((await escrever("/api/funcoes", { nome, passos: ["deep-research", "pdf"] })).status).toBe(400);
		}
		expect((await escrever("/api/pedidos", { nome: "Skill\u2066x", dominio: "vendas" })).status).toBe(400);
	});

	it("limpa caracteres de controlo nos nomes", async () => {
		const r = await escrever("/api/funcoes", { nome: "Linha\u0000um\nlinha dois", passos: ["deep-research", "pdf"] });
		const { id } = (await r.json()) as { id: string };
		const f = (await catalogo()).funcoes.find((x) => x.id === id);
		expect(f?.nome).toBe("Linha um linha dois");
	});
});

describe("histórico", () => {
	it("o cron e a consulta gravam uma fotografia diária", async () => {
		const ctx = createExecutionContext();
		await worker.scheduled!(createScheduledController() as never, env, ctx);
		await waitOnExecutionContext(ctx);
		const h = (await (await SELF.fetch(`${LOCAL}/api/historico`)).json()) as PontoHistorico[];
		expect(h.length).toBeGreaterThanOrEqual(1);
		const hoje = h.at(-1)!;
		expect(hoje.dia).toBe(new Date().toISOString().slice(0, 10));
		expect(hoje.prontidao).toBeGreaterThan(0);
		expect(hoje.prontidao).toBeLessThan(1);
	});
});
