/**
 * Regista as skills instaladas no Claude (por omissão em ~/.claude/skills).
 * Guarda só metadados: id, resumo da descrição, custo em tokens, avaliações e
 * modelos testados. Nunca copia o conteúdo das skills.
 *
 * Uso: npm run sync:instaladas [-- <pasta> ...]
 */
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { lerFrontmatter, resumir } from "./frontmatter.mjs";
import { contarAvaliacoes, custoTokens, modelosTestados } from "./analisar-skill.mjs";

const pastas = process.argv.slice(2).length ? process.argv.slice(2) : [join(homedir(), ".claude", "skills")];

async function procurar(dir, nivel = 0, out = []) {
	if (nivel > 4) return out;
	let entradas;
	try { entradas = await readdir(dir, { withFileTypes: true }); } catch { return out; }
	for (const e of entradas) {
		if (e.name === "node_modules") continue;
		const p = join(dir, e.name);
		if (e.isDirectory()) await procurar(p, nivel + 1, out);
		else if (e.name === "SKILL.md") out.push(p);
	}
	return out;
}

async function avaliacoes(pasta) {
	let json;
	try {
		const f = join(pasta, "evals", "evals.json");
		if ((await stat(f)).size <= 1_000_000) json = JSON.parse(await readFile(f, "utf8")); // só se usa a contagem
	} catch { /* sem evals.json */ }
	let ficheiros = [];
	let casos = [];
	try {
		const e = await readdir(join(pasta, "evals"), { withFileTypes: true });
		ficheiros = e.filter((x) => x.isFile()).map((x) => x.name);
		casos = e.filter((x) => x.isDirectory() && existsSync(join(pasta, "evals", x.name, "case.yaml"))).map((x) => x.name);
	} catch { /* sem pasta evals */ }
	return contarAvaliacoes(json, ficheiros, casos);
}

const encontradas = new Map();
for (const pasta of pastas) {
	for (const f of await procurar(pasta)) {
		try {
			const texto = await readFile(f, "utf8");
			const fm = lerFrontmatter(texto, f);
			if (typeof fm.name !== "string") continue;
			encontradas.set(fm.name, {
				id: fm.name,
				descricao: resumir(fm.description, 240),
				tokens: custoTokens(fm, texto),
				avaliacoes: await avaliacoes(dirname(f)),
				modelos: modelosTestados(fm.metadata?.testada_com),
			});
		} catch (e) {
			console.warn("⚠", e.message);
		}
	}
}

const lista = [...encontradas.values()].sort((a, b) => a.id.localeCompare(b.id));
await writeFile(new URL("../skills-instaladas.json", import.meta.url), JSON.stringify(lista, null, "\t") + "\n");
console.log(`✓ ${lista.length} skills instaladas registadas em skills-instaladas.json`);
