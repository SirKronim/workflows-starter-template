import { test } from "node:test";
import assert from "node:assert/strict";
import { validarSkill, contarAvaliacoes, modelosTestados, maturidade, custoTokens } from "./analisar-skill.mjs";

const boa = {
	fm: { name: "propostas", description: "Gera propostas comerciais estruturadas. Usar quando o utilizador pedir uma proposta ou orçamento." },
	corpo: "# Propostas\n\nVer [modelo](reference/modelo.md).",
	pasta: "propostas",
	existe: (c) => c === "reference/modelo.md",
};

test("uma skill bem escrita passa sem erros nem avisos", () => {
	assert.deepEqual(validarSkill(boa), { erros: [], avisos: [] });
});

test("regras oficiais do name", () => {
	const v = (name) => validarSkill({ ...boa, fm: { ...boa.fm, name }, pasta: name }).erros;
	assert.ok(v("a".repeat(65)).some((e) => e.includes("máximo 64")));
	assert.ok(v("Propostas").some((e) => e.includes("minúsculas")));
	assert.ok(v("-propostas").some((e) => e.includes("hífen")));
	assert.ok(v("claude-helper").some((e) => e.includes('"claude"')));
	assert.ok(v("anthropic-x").some((e) => e.includes('"anthropic"')));
	assert.ok(validarSkill({ ...boa, pasta: "outra" }).erros.some((e) => e.includes("nome da pasta")));
});

test("regras oficiais da description", () => {
	const v = (description) => validarSkill({ ...boa, fm: { ...boa.fm, description } });
	assert.ok(v("x".repeat(1025)).erros.some((e) => e.includes("máximo 1024")));
	assert.ok(v("Gera <b>propostas</b>. Usar quando pedido.").erros.some((e) => e.includes("XML")));
	assert.ok(v("").erros.some((e) => e.includes("falta o campo description")));
	assert.ok(v("Gera propostas comerciais estruturadas com preço e prazos.").avisos.some((a) => a.includes("QUANDO")));
	assert.ok(v("Posso ajudar com propostas. Usar quando for preciso uma proposta.").avisos.some((a) => a.includes("3.ª pessoa")));
	assert.ok(v("Propostas. Usar quando.").avisos.some((a) => a.includes("vaga")));
});

test("tamanho e referências", () => {
	const longo = validarSkill({ ...boa, corpo: "x\n".repeat(600) });
	assert.ok(longo.avisos.some((a) => a.includes("500")));
	const refs = validarSkill({ ...boa, corpo: "[a](falta.md) [b](ref/sub/fundo.md) [c](..\\win.md) [d](https://x.pt) [e](#sec) [f](../fora.md)", existe: () => false });
	assert.ok(refs.avisos.some((a) => a.includes("ligação partida: falta.md")));
	assert.ok(refs.avisos.some((a) => a.includes("mais de um nível")));
	assert.ok(refs.avisos.some((a) => a.includes('usa "/"')));
	assert.ok(refs.avisos.some((a) => a.includes("sai da pasta")));
	assert.ok(!refs.avisos.some((a) => a.includes("https") || a.includes("#sec")));
	// travessia: nunca chega a perguntar ao disco
	const vistos = [];
	const trav = validarSkill({ ...boa, corpo: "[a](evals/../../../x) [b](/etc/passwd) [c](./a/../..)", existe: (c) => (vistos.push(c), false) });
	assert.equal(trav.avisos.filter((a) => a.includes("sai da pasta")).length, 3);
	assert.deepEqual(vistos, []);
});

test("avaliações, modelos e maturidade", () => {
	assert.equal(contarAvaliacoes({ evals: [{}, {}, {}] }), 3);
	assert.equal(contarAvaliacoes([{}, {}]), 2);
	assert.equal(contarAvaliacoes(undefined, ["a.json", "b.md", "nota.txt", "evals.json"]), 2);
	// formato atual: pastas por caso (+ entradas antigas, se existirem)
	assert.equal(contarAvaliacoes(undefined, [], ["caso-a", "caso-b", "caso-c"]), 3);
	assert.equal(contarAvaliacoes({ evals: [{}] }, [], ["caso-a", "caso-b"]), 2);
	assert.equal(contarAvaliacoes({ evals: [{}, {}, {}] }, [], ["caso-a"]), 3);
	assert.deepEqual(modelosTestados("Haiku, Sonnet 5.5, opus"), ["haiku", "sonnet", "opus"]);
	assert.deepEqual(modelosTestados(["sonnet"]), ["sonnet"]);
	assert.equal(maturidade({ ativa: false, avaliacoes: 9, modelos: [] }), 0);
	assert.equal(maturidade({ ativa: true, avaliacoes: 2, modelos: ["haiku", "sonnet", "opus"] }), 1);
	assert.equal(maturidade({ ativa: true, avaliacoes: 3, modelos: ["sonnet"] }), 2);
	assert.equal(maturidade({ ativa: true, avaliacoes: 3, modelos: ["haiku", "sonnet", "opus"] }), 3);
});

test("regex XML é linear numa description enorme", () => {
	const t = Date.now();
	validarSkill({ ...boa, fm: { ...boa.fm, description: "<a".repeat(50_000) } });
	assert.ok(Date.now() - t < 200);
});

test("custo em tokens: descrição sempre carregada vs ficheiro completo", () => {
	const c = custoTokens({ name: "abc", description: "x".repeat(400) }, "y".repeat(8000));
	assert.equal(c.sempre, 101);
	assert.equal(c.ativacao, 2000);
});
