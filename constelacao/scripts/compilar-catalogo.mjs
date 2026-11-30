/**
 * Compila o catálogo da constelação a partir das skills REAIS:
 *   - constelacao/skills/<id>/SKILL.md   → origem "propria"
 *   - .claude/agents/*.md                → origem "agente"
 *   - skills-instaladas.json             → origem "instalada"
 *   - constelacao.yaml (em_falta)        → origem "em-falta" (agentes transparentes)
 * e grava worker/catalogo.gerado.json (incluído no Worker).
 *
 * Falha (código 1) se houver erros: ids inválidos, assuntos inexistentes,
 * funções com passos que não existem em lado nenhum.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { lerFrontmatter, resumir } from "./frontmatter.mjs";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const COR_RE = /^#[0-9a-f]{6}$/i;
const erros = [];
const avisos = [];
const txt = (v, max) => resumir(typeof v === "string" ? v : "", max);

const cfg = parse(await readFile(join(RAIZ, "constelacao.yaml"), "utf8")) ?? {};
const dominios = (cfg.dominios ?? []).map((d) => ({ id: String(d.id), nome: txt(d.nome, 40), cor: String(d.cor) }));
for (const d of dominios) {
	if (!ID_RE.test(d.id)) erros.push(`Assunto com id inválido: "${d.id}"`);
	if (!COR_RE.test(d.cor)) erros.push(`Assunto ${d.id}: cor inválida "${d.cor}" (usar #rrggbb)`);
}
const domIds = new Set(dominios.map((d) => d.id));
const domOmissao = cfg.dominio_por_omissao ?? dominios.at(-1)?.id;
if (!domIds.has(domOmissao)) erros.push(`dominio_por_omissao "${domOmissao}" não existe`);
const mapa = cfg.mapeamento ?? {};

const skills = new Map();
function registar(s, ficheiro) {
	if (!ID_RE.test(s.id)) return erros.push(`${ficheiro}: id "${s.id}" inválido (minúsculas, números e hífenes)`);
	if (!domIds.has(s.dominio)) return erros.push(`${ficheiro}: assunto "${s.dominio}" não existe em constelacao.yaml`);
	const prioridade = { propria: 3, agente: 2, instalada: 1 };
	const atual = skills.get(s.id);
	if (atual) {
		if (prioridade[atual.origem] >= prioridade[s.origem]) return;
		avisos.push(`"${s.id}" existe como ${atual.origem} e ${s.origem}: fica a versão ${s.origem}`);
	}
	skills.set(s.id, s);
}

function deMapa(id, base) {
	const m = mapa[id] ?? {};
	return {
		nome: txt(m.titulo, 60) || base.nome,
		dominio: m.dominio ?? base.dominio ?? domOmissao,
		descricao: txt(m.descricao, 300) || base.descricao,
		entradas: txt(m.entradas, 80) || base.entradas || "",
		saidas: txt(m.saidas, 80) || base.saidas || "",
	};
}

// 1. Skills instaladas no Claude
try {
	const inst = JSON.parse(await readFile(join(RAIZ, "skills-instaladas.json"), "utf8"));
	for (const i of inst) {
		registar({ id: i.id, ativa: true, origem: "instalada", ...deMapa(i.id, { nome: i.id, descricao: txt(i.descricao, 300) }) }, "skills-instaladas.json");
	}
} catch (e) {
	if (e.code !== "ENOENT") erros.push(`skills-instaladas.json: ${e.message}`);
}

// 2. Subagentes do projeto (.claude/agents/*.md, na raiz do repositório)
const pastaAgentes = join(RAIZ, "..", ".claude", "agents");
for (const f of await listar(pastaAgentes)) {
	if (!f.endsWith(".md")) continue;
	try {
		const fm = lerFrontmatter(await readFile(join(pastaAgentes, f), "utf8"), f);
		registar({ id: String(fm.name), ativa: true, origem: "agente", ...deMapa(String(fm.name), { nome: String(fm.name), descricao: txt(fm.description, 300) }) }, `.claude/agents/${f}`);
	} catch (e) { erros.push(e.message); }
}

// 3. As tuas skills (constelacao/skills/<id>/SKILL.md). Pastas começadas por _ ou . são ignoradas.
const pastaSkills = join(RAIZ, "skills");
for (const d of await listar(pastaSkills, true)) {
	if (d.startsWith("_") || d.startsWith(".")) continue;
	const f = join("skills", d, "SKILL.md");
	let fm;
	try { fm = lerFrontmatter(await readFile(join(RAIZ, f), "utf8"), f); }
	catch (e) { erros.push(e.code === "ENOENT" ? `${f}: não existe (cada pasta em skills/ precisa de um SKILL.md)` : e.message); continue; }
	const meta = fm.metadata ?? {};
	if (fm.name !== d) erros.push(`${f}: "name: ${fm.name}" devia ser igual ao nome da pasta ("${d}")`);
	if (!fm.description) erros.push(`${f}: falta "description"`);
	registar({
		id: String(fm.name), ativa: true, origem: "propria",
		nome: txt(meta.titulo, 60) || String(fm.name),
		dominio: meta.dominio ?? domOmissao,
		descricao: txt(fm.description, 300),
		entradas: txt(meta.entradas, 80), saidas: txt(meta.saidas, 80),
	}, f);
}

// 4. Skills em falta declaradas no YAML
for (const [id, m] of Object.entries(cfg.em_falta ?? {})) {
	if (skills.has(id)) { avisos.push(`"${id}" já existe (${skills.get(id).origem}): podes apagá-la de em_falta`); continue; }
	registar({
		id, ativa: false, origem: "em-falta",
		nome: txt(m?.titulo, 60) || id, dominio: m?.dominio ?? domOmissao,
		descricao: txt(m?.descricao, 300), entradas: txt(m?.entradas, 80), saidas: txt(m?.saidas, 80),
	}, `constelacao.yaml (em_falta.${id})`);
}

// 5. Funções
const funcIds = new Set();
const funcoes = (cfg.funcoes ?? []).map((f) => {
	const id = String(f.id);
	if (!ID_RE.test(id)) erros.push(`Função com id inválido: "${id}"`);
	if (funcIds.has(id)) erros.push(`Função repetida: "${id}"`);
	funcIds.add(id);
	const passos = (f.passos ?? []).map(String);
	if (passos.length < 2) erros.push(`Função ${id}: precisa de pelo menos 2 passos`);
	for (const p of passos) if (!skills.has(p)) erros.push(`Função ${id}: o passo "${p}" não existe. Cria skills/${p}/SKILL.md ou declara-o em em_falta.`);
	return { id, nome: txt(f.nome, 60), palavras: txt(f.palavras, 200), passos, personalizada: false };
});

const usadas = new Set(funcoes.flatMap((f) => f.passos));
const soltas = [...skills.values()].filter((s) => s.ativa && !usadas.has(s.id) && s.dominio !== domOmissao).map((s) => s.id);
if (soltas.length) avisos.push(`Skills ativas fora de qualquer função: ${soltas.join(", ")}`);

for (const a of avisos) console.warn("⚠", a);
if (erros.length) {
	for (const e of erros) console.error("✗", e);
	console.error(`\n${erros.length} erro(s): catálogo NÃO gerado.`);
	process.exit(1);
}

const lista = [...skills.values()].sort((a, b) => a.dominio.localeCompare(b.dominio) || a.nome.localeCompare(b.nome, "pt"));
const catalogo = { geradoEm: new Date().toISOString(), dominios, skills: lista, funcoes };
await writeFile(join(RAIZ, "worker", "catalogo.gerado.json"), JSON.stringify(catalogo, null, "\t") + "\n");

const conta = (o) => lista.filter((s) => s.origem === o).length;
console.log(`✓ Catálogo: ${lista.length} skills (${conta("propria")} próprias, ${conta("agente")} agentes, ${conta("instalada")} instaladas, ${conta("em-falta")} em falta) e ${funcoes.length} funções`);

async function listar(dir, soPastas = false) {
	try {
		const e = await readdir(dir, { withFileTypes: true });
		return e.filter((x) => (soPastas ? x.isDirectory() : x.isFile())).map((x) => x.name);
	} catch { return []; }
}
