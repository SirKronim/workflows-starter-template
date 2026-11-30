/**
 * Regista as skills instaladas no Claude (por omissão em ~/.claude/skills).
 * Guarda só o id e um resumo da descrição em skills-instaladas.json:
 * nunca copia o conteúdo das skills.
 *
 * Uso: npm run sync:instaladas [-- <pasta> ...]
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { lerFrontmatter, resumir } from "./frontmatter.mjs";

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

const encontradas = new Map();
for (const pasta of pastas) {
	for (const f of await procurar(pasta)) {
		try {
			const fm = lerFrontmatter(await readFile(f, "utf8"), f);
			if (typeof fm.name !== "string") continue;
			encontradas.set(fm.name, { id: fm.name, descricao: resumir(fm.description, 240) });
		} catch (e) {
			console.warn("⚠", e.message);
		}
	}
}

const lista = [...encontradas.values()].sort((a, b) => a.id.localeCompare(b.id));
await writeFile(new URL("../skills-instaladas.json", import.meta.url), JSON.stringify(lista, null, "\t") + "\n");
console.log(`✓ ${lista.length} skills instaladas registadas em skills-instaladas.json`);
