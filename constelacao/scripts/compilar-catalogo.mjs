/**
 * Compila o catálogo da constelação a partir das skills REAIS:
 *   - .claude/skills/<id>/SKILL.md (raiz) → origem "propria" (as tuas skills, carregadas pelo Claude Code)
 *   - .claude/agents/*.md                → origem "agente"
 *   - skills-instaladas.json             → origem "instalada"
 *   - constelacao.yaml (em_falta)        → origem "em-falta" (agentes transparentes)
 * e grava worker/catalogo.gerado.json (incluído no Worker).
 *
 * Falha (código 1) se houver erros: ids inválidos, assuntos inexistentes,
 * funções com passos que não existem em lado nenhum.
 */
import { existsSync } from "node:fs";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { lerFrontmatter, resumir } from "./frontmatter.mjs";
import { contarAvaliacoes, custoTokens, LIMITES, maturidade, modelosTestados, validarSkill } from "./analisar-skill.mjs";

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

/** Campos de maturidade e custo comuns a todas as skills ativas. */
function qualidade(id, { tokens = null, avaliacoes = 0, modelos = [], avisos = [] }) {
	const oficial = mapa[id]?.oficial === true;
	const extra = [...avisos];
	if (tokens && tokens.ativacao > LIMITES.tokensAtivacao) {
		extra.push(`~${tokens.ativacao} tokens ao ativar (recomendado: menos de ${LIMITES.tokensAtivacao}); passa detalhe para ficheiros de referência`);
	}
	return { tokens, avaliacoes, modelos, avisos: extra, oficial, nivel: oficial ? 3 : maturidade({ ativa: true, avaliacoes, modelos }) };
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
		registar({
			id: i.id, ativa: true, origem: "instalada", ...deMapa(i.id, { nome: i.id, descricao: txt(i.descricao, 300) }),
			...qualidade(i.id, {
				// skills-instaladas.json está no git: normalizar tudo (só números e nomes de modelos conhecidos)
				tokens: i.tokens ? { sempre: Math.max(0, Math.round(Number(i.tokens.sempre) || 0)), ativacao: Math.max(0, Math.round(Number(i.tokens.ativacao) || 0)) } : null,
				avaliacoes: Math.max(0, Math.round(Number(i.avaliacoes) || 0)),
				modelos: modelosTestados(i.modelos),
			}),
		}, "skills-instaladas.json");
	}
} catch (e) {
	if (e.code !== "ENOENT") erros.push(`skills-instaladas.json: ${e.message}`);
}

// 2. Subagentes do projeto (.claude/agents/*.md, na raiz do repositório)
const pastaAgentes = join(RAIZ, "..", ".claude", "agents");
for (const f of await listar(pastaAgentes)) {
	if (!f.endsWith(".md")) continue;
	try {
		const texto = await readFile(join(pastaAgentes, f), "utf8");
		const fm = lerFrontmatter(texto, f);
		registar({
			id: String(fm.name), ativa: true, origem: "agente", ...deMapa(String(fm.name), { nome: String(fm.name), descricao: txt(fm.description, 300) }),
			...qualidade(String(fm.name), { tokens: custoTokens(fm, texto) }),
		}, `.claude/agents/${f}`);
	} catch (e) { erros.push(e.message); }
}

// 3. As tuas skills: .claude/skills/<id>/ na raiz do repositório, a pasta que o Claude Code carrega.
//    Pastas começadas por _ ou . são ignoradas. Skills com metadata.tipo = "funcao" são orquestradores:
//    tornam a função executável e não aparecem como agentes.
const orquestradores = Object.create(null); // sem protótipo: "constructor" não é especial
const origensProprias = [[".claude/skills", join(RAIZ, "..", ".claude", "skills")]];
for (const [rotulo, pastaSkills] of origensProprias)
for (const d of await listar(pastaSkills, true)) {
	if (d.startsWith("_") || d.startsWith(".")) continue;
	const f = join(rotulo, d, "SKILL.md");
	const dirSkill = join(pastaSkills, d);
	let fm, texto;
	try { texto = await readFile(join(dirSkill, "SKILL.md"), "utf8"); fm = lerFrontmatter(texto, f); }
	// Uma skill mal formada não bloqueia o catálogo: fica de fora, com aviso (o Claude Code pode carregá-la na mesma)
	catch (e) { avisos.push(`${f}: ignorada (${e.code === "ENOENT" ? "falta o SKILL.md" : e.message})`); continue; }
	const meta = fm.metadata ?? {};
	// Opção para ficar fora do mapa (ex.: skills de terceiros): metadata.constelacao: false
	if (meta.constelacao === false || meta.constelacao === "false") continue;
	// Regras oficiais das Agent Skills: avisos aparecem no mapa; erros bloqueiam só nos orquestradores
	const corpo = texto.replace(/^---[\s\S]*?\n---/, "");
	const v = validarSkill({ fm, corpo, pasta: d, existe: (c) => existsSync(join(dirSkill, c)) });
	for (const a of v.avisos) avisos.push(`${f}: ${a}`);
	if (meta.tipo !== "funcao" && v.erros.length) {
		for (const e of v.erros) avisos.push(`${f}: ignorada: ${e}`);
		continue;
	}
	for (const e of v.erros) erros.push(`${f}: ${e}`);
	if (meta.tipo !== "funcao" && meta.dominio !== undefined && !domIds.has(meta.dominio)) {
		avisos.push(`${f}: assunto "${meta.dominio}" não existe; usado "${domOmissao}"`);
		meta.dominio = domOmissao;
	}
	if (meta.tipo === "funcao") {
		if (typeof meta.funcao !== "string" || !meta.funcao) erros.push(`${f}: orquestrador sem metadata.funcao`);
		else if (Object.hasOwn(orquestradores, meta.funcao)) erros.push(`${f}: a função "${meta.funcao}" já tem orquestrador (${orquestradores[meta.funcao]})`);
		else orquestradores[meta.funcao] = String(fm.name);
		continue;
	}
	let evalsJson;
	evalsJson = await lerJsonPequeno(join(dirSkill, "evals", "evals.json"));
	const casos = (await listar(join(dirSkill, "evals"), true)).filter((c) => existsSync(join(dirSkill, "evals", c, "case.yaml")));
	const evals = contarAvaliacoes(evalsJson, await listar(join(dirSkill, "evals")), casos);
	registar({
		...qualidade(String(fm.name), { tokens: custoTokens(fm, texto), avaliacoes: evals, modelos: modelosTestados(meta.testada_com), avisos: v.avisos }),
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
		id, ativa: false, origem: "em-falta", nivel: 0, avaliacoes: 0, modelos: [], tokens: null, avisos: [], oficial: false,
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
	return { id, nome: txt(f.nome, 60), palavras: txt(f.palavras, 200), passos, personalizada: false, executavel: Object.hasOwn(orquestradores, id) ? orquestradores[id] : null };
});
// Orquestradores de funções criadas na app (ids da D1): o Worker aplica-os. Os restantes ficam órfãos.
const idsYaml = new Set(funcoes.map((f) => f.id));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
for (const [fid, sid] of Object.entries(orquestradores)) {
	if (!idsYaml.has(fid) && !UUID_RE.test(fid)) avisos.push(`orquestrador "${sid}" aponta para a função "${fid}", que não existe`);
}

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
const catalogo = { geradoEm: new Date().toISOString(), dominios, skills: lista, funcoes, orquestradores };
await writeFile(join(RAIZ, "worker", "catalogo.gerado.json"), JSON.stringify(catalogo, null, "\t") + "\n");

const conta = (o) => lista.filter((s) => s.origem === o).length;
const niveis = [0, 1, 2, 3].map((n) => lista.filter((s) => s.nivel === n).length);
console.log(`  Executáveis: ${Object.keys(orquestradores).length} função(ões) com skill orquestradora`);
console.log(`  Maturidade: ${niveis[0]} em falta · ${niveis[1]} rascunho · ${niveis[2]} avaliadas · ${niveis[3]} validadas`);
console.log(`✓ Catálogo: ${lista.length} skills (${conta("propria")} próprias, ${conta("agente")} agentes, ${conta("instalada")} instaladas, ${conta("em-falta")} em falta) e ${funcoes.length} funções`);

/** JSON até 1 MB (só se usa a contagem); maior ou inválido = ignorado. */
async function lerJsonPequeno(f) {
	try {
		if ((await stat(f)).size > 1_000_000) { avisos.push(`${f}: maior que 1 MB, ignorado`); return undefined; }
		return JSON.parse(await readFile(f, "utf8"));
	} catch { return undefined; }
}

async function listar(dir, soPastas = false) {
	try {
		const e = await readdir(dir, { withFileTypes: true });
		return e.filter((x) => (soPastas ? x.isDirectory() : x.isFile())).map((x) => x.name);
	} catch { return []; }
}
