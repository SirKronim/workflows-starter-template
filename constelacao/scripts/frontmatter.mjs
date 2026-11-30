import { parse } from "yaml";

/** Lê o bloco YAML entre os dois primeiros "---" de um ficheiro Markdown. */
export function lerFrontmatter(texto, ficheiro) {
	const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(texto);
	if (!m) throw new Error(`${ficheiro}: falta o cabeçalho YAML (---)`);
	const dados = parse(m[1]);
	if (!dados || typeof dados !== "object") throw new Error(`${ficheiro}: cabeçalho YAML inválido`);
	return dados;
}

/** Corta um texto no limite de caracteres, sem partir palavras. */
export function resumir(texto, max) {
	const t = String(texto ?? "").replace(/\s+/g, " ").trim();
	if (t.length <= max) return t;
	return t.slice(0, t.lastIndexOf(" ", max - 1)).replace(/[,.;:]$/, "") + "…";
}
