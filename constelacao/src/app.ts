/**
 * Constelação de Skills: frontend 3D.
 * Dados: GET /api/catalogo e /api/historico. Escritas: /api/funcoes e /api/pedidos.
 * Tudo o que vem da API é tratado como texto não confiável (esc()) e nunca há
 * estilos inline no HTML: as cores entram via CSSOM (pintar()), por causa da CSP.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import {
	type Catalogo, type Dominio, type Funcao, type Origem, type PontoHistorico, type RespostaCatalogo, type Skill,
	NIVEIS, orcamentoContexto, porAvaliar, prontidao, rankingLacunas, resumo,
} from "../shared/tipos";
import { gerarOrquestrador } from "../shared/orquestrador";

/* ───────────────────────── utilitários ───────────────────────── */
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) =>
	String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const COR_RE = /^#[0-9a-f]{6}$/i;
const pct = (r: number) => `${Math.round(r * 100)}%`;
const classeR = (r: number) => (r === 1 ? "r-ok" : r >= 0.6 ? "r-mid" : "r-low");
const corR = (r: number) => (r === 1 ? "#34d399" : r >= 0.6 ? "#f5b544" : "#fb7185");
const NIVEL_COR = ["#94a3b8", "#fb7185", "#f5b544", "#34d399"] as const;
const NIVEL_TXT = [
	"Ainda não existe.",
	"Existe, mas tem menos de 3 avaliações. Próximo passo: criar 3 avaliações (o skill-creator ajuda).",
	"Tem 3 ou mais avaliações. Próximo passo: testar com Haiku, Sonnet e Opus e registar em metadata.testada_com.",
	"Avaliada e testada nos 3 modelos, como pedem as boas práticas.",
] as const;
const pontos = (n: number) => "●".repeat(n) + "○".repeat(3 - n);
const fmtK = (n: number) => {
	const v = Number(n) || 0; // defesa em profundidade: só números chegam ao HTML
	return v >= 1000 ? `${(v / 1000).toFixed(1).replace(".", ",")}k` : String(Math.round(v));
};
const ORIGEM: Record<Origem, string> = {
	propria: "a tua skill", agente: "subagente", instalada: "instalada no Claude", "em-falta": "em falta", pedido: "pedida na app",
};

/** Aplica cores/larguras guardadas em data-* (CSSOM é permitido pela CSP; style="" não). */
function pintar(raiz: HTMLElement) {
	raiz.querySelectorAll<HTMLElement>("[data-cor]").forEach((el) => {
		const c = el.dataset.cor ?? "";
		if (COR_RE.test(c)) el.style.setProperty("--c", c);
	});
	raiz.querySelectorAll<HTMLElement>("[data-w]").forEach((el) => el.style.setProperty("--w", `${Number(el.dataset.w) || 0}%`));
}

function toast(msg: string, erro = false) {
	const t = $("toast");
	t.textContent = msg;
	t.className = `show${erro ? " err" : ""}`;
	window.clearTimeout(Number(t.dataset.h));
	t.dataset.h = String(window.setTimeout(() => (t.className = ""), 2600));
}

class ErroApi extends Error {
	constructor(public status: number, msg: string) { super(msg); }
}
async function api<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
	const res = await fetch(caminho, {
		method: metodo,
		headers: corpo === undefined ? {} : { "Content-Type": "application/json" },
		body: corpo === undefined ? undefined : JSON.stringify(corpo),
		credentials: "same-origin",
	});
	if (!res.ok) {
		let msg = `Erro ${res.status}`;
		try { msg = ((await res.json()) as { error?: string }).error ?? msg; } catch { /* sem corpo */ }
		throw new ErroApi(res.status, msg);
	}
	return (res.status === 204 ? null : await res.json()) as T;
}

/* ───────────────────────── estado ───────────────────────── */
let cat: Catalogo = { geradoEm: "", dominios: [], skills: [], funcoes: [] };
let hist: PontoHistorico[] = [];
let porId = new Map<string, Skill>();
const ui = {
	funcao: null as Funcao | null, skill: null as string | null, montar: false, seq: [] as string[],
	tab: "seq" as "seq" | "gap", ocultos: new Set<string>(), origens: false, v2d: false, corMat: false,
};
const S = (id: string) => porId.get(id);
const D = (id: string | undefined): Dominio => cat.dominios.find((d) => d.id === id) ?? { id: "?", nome: "?", cor: "#94a3b8" };
const corDe = (id: string | undefined) => (COR_RE.test(D(id).cor) ? D(id).cor : "#94a3b8");
/** Cor do agente: o assunto, ou (no modo Maturidade) o nível, como num mapa de calor. */
const corAgente = (s: Skill) => (ui.corMat ? NIVEL_COR[s.nivel] : corDe(s.dominio));

async function carregar() {
	const [c, h] = await Promise.all([api<RespostaCatalogo>("GET", "/api/catalogo"), api<PontoHistorico[]>("GET", "/api/historico")]);
	cat = c;
	hist = h;
	porId = new Map(cat.skills.map((s) => [s.id, s]));
	$("sub").textContent = `${c.utilizador} · catálogo gerado a ${new Date(c.geradoEm).toLocaleString("pt-PT")}`;
	if (ui.funcao) ui.funcao = cat.funcoes.find((f) => f.id === ui.funcao?.id) ?? null;
}

/* ───────────────────────── Three.js ───────────────────────── */
let renderer: THREE.WebGLRenderer;
try {
	renderer = new THREE.WebGLRenderer({ antialias: true });
} catch {
	mostrarEstado("Sem 3D", "Este browser não tem WebGL ativo. Experimenta outro browser ou ativa a aceleração por hardware.");
	throw new Error("WebGL indisponível");
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
$("stage").appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer({ element: $("labels") });
labelRenderer.setSize(innerWidth, innerHeight);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x05070d, 0.011);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 500);
const HOME = { pos: new THREE.Vector3(0, 28, 56), target: new THREE.Vector3(0, 0, 0) };
camera.position.copy(HOME.pos);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.autoRotate = !matchMedia("(prefers-reduced-motion: reduce)").matches;
controls.autoRotateSpeed = 0.35;
controls.minDistance = 6;
controls.maxDistance = 120;
controls.addEventListener("start", () => { controls.autoRotate = false; tour = null; });

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.9, 0.55, 0.18));

scene.add(new THREE.AmbientLight(0x8899cc, 1.2));
const luz = new THREE.PointLight(0xffffff, 600, 0, 2);
luz.position.set(10, 25, 15);
scene.add(luz);

{ // estrelas
	const g = new THREE.BufferGeometry();
	const n = 2500;
	const p = new Float32Array(n * 3);
	for (let i = 0; i < n; i++) {
		const r = 90 + Math.random() * 120, t = Math.random() * Math.PI * 2, f = Math.acos(2 * Math.random() - 1);
		p[i * 3] = r * Math.sin(f) * Math.cos(t); p[i * 3 + 1] = r * Math.cos(f); p[i * 3 + 2] = r * Math.sin(f) * Math.sin(t);
	}
	g.setAttribute("position", new THREE.BufferAttribute(p, 3));
	scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9fb3ff, size: 0.35, transparent: true, opacity: 0.6 })));
	const grelha = new THREE.PolarGridHelper(38, 12, 6, 96, 0x1f2a4a, 0x141c33);
	grelha.position.y = -7;
	(grelha.material as THREE.Material).transparent = true;
	(grelha.material as THREE.Material).opacity = 0.45;
	scene.add(grelha);
}

interface Agente {
	group: THREE.Group; core: THREE.Mesh; shell: THREE.Mesh; ring: THREE.Mesh;
	el: HTMLDivElement; pos: THREE.Vector3; skill: Skill; fase: number;
}
type MatT = THREE.Material & { opacity: number };
let world = new THREE.Group();
scene.add(world);
const agentes = new Map<string, Agente>();
const clicaveis: THREE.Mesh[] = [];
let arestas: THREE.Group | null = null;
let caminho: THREE.Group | null = null;
let cometas: { mesh: THREE.Mesh; curvas: THREE.QuadraticBezierCurve3[]; offset: number }[] = [];

const coreGeo = new THREE.IcosahedronGeometry(0.62, 2);
const shellGeo = new THREE.IcosahedronGeometry(1.0, 1);
const ringGeo = new THREE.TorusGeometry(1.35, 0.025, 8, 80);

function posicoes() {
	const pos = new Map<string, THREE.Vector3>();
	const doms = cat.dominios.filter((d) => cat.skills.some((s) => s.dominio === d.id));
	const R = 9 + doms.length * 1.4;
	doms.forEach((d, i) => {
		const a = (i / doms.length) * Math.PI * 2;
		const c = new THREE.Vector3(Math.cos(a) * R, Math.sin(i * 1.7) * 2, Math.sin(a) * R);
		const ss = cat.skills.filter((s) => s.dominio === d.id);
		const rr = 2.4 + Math.sqrt(ss.length) * 1.1;
		ss.forEach((s, j) => { // esfera de Fibonacci à volta do centro do assunto
			const y = ss.length === 1 ? 0 : 1 - (j / (ss.length - 1)) * 2;
			const r = Math.sqrt(1 - y * y), th = j * 2.39996;
			pos.set(s.id, c.clone().add(new THREE.Vector3(Math.cos(th) * r * rr, y * rr * 0.8, Math.sin(th) * r * rr)));
		});
		pos.set(`__dom_${d.id}`, c);
	});
	return pos;
}

function limparMundo() {
	world.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove(); });
	scene.remove(world);
	world = new THREE.Group();
	scene.add(world);
	agentes.clear();
	clicaveis.length = 0;
	cometas = [];
	arestas = null;
	caminho = null;
}

function textoEtiqueta(s: Skill, n?: number) {
	return (n ? `<span class="n">${n}</span>` : "") + esc(s.nome) + (s.ativa ? "" : " · por definir") +
		(ui.origens ? `<span class="o">${esc(ORIGEM[s.origem])}</span>` : "") +
		(ui.corMat && s.ativa ? `<span class="o lv">${pontos(s.nivel)}</span>` : "");
}

function construirMundo() {
	limparMundo();
	const pos = posicoes();
	for (const d of cat.dominios) {
		const c = pos.get(`__dom_${d.id}`);
		if (!c) continue;
		const el = document.createElement("div");
		el.className = "label domlabel";
		el.textContent = d.nome;
		el.style.setProperty("--c", corDe(d.id));
		const o = new CSS2DObject(el);
		o.position.copy(c);
		world.add(o);
		const halo = new THREE.Mesh(new THREE.SphereGeometry(6, 32, 16),
			new THREE.MeshBasicMaterial({ color: corDe(d.id), transparent: true, opacity: 0.022, depthWrite: false }));
		halo.position.copy(c);
		world.add(halo);
	}
	for (const s of cat.skills) {
		const p = pos.get(s.id);
		if (!p) continue;
		const col = new THREE.Color(corAgente(s));
		const g = new THREE.Group();
		g.position.copy(p);
		const core = new THREE.Mesh(coreGeo, s.ativa
			? new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.1, roughness: 0.3, metalness: 0.4, transparent: true })
			: new THREE.MeshBasicMaterial({ color: 0xdde4ff, transparent: true, opacity: 0.06, depthWrite: false }));
		const shell = new THREE.Mesh(shellGeo, new THREE.MeshBasicMaterial({
			color: s.ativa ? col : 0xc9d3f0, wireframe: true, transparent: true, opacity: s.ativa ? 0.35 : 0.45, depthWrite: false }));
		const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
			color: s.ativa ? col : 0xf5b544, transparent: true, opacity: s.ativa ? 0.55 : 0.35 }));
		ring.rotation.x = Math.PI / 2 + (Math.random() - 0.5) * 0.6;
		g.add(core, shell, ring);
		core.userData.id = s.id;
		clicaveis.push(core);
		const el = document.createElement("div");
		el.className = `label${s.ativa ? "" : " ghost"}`;
		g.add(new CSS2DObject(el));
		world.add(g);
		agentes.set(s.id, { group: g, core, shell, ring, el, pos: p, skill: s, fase: Math.random() * 6 });
	}
	construirArestas();
	aplicarFoco();
}

function curva(a: THREE.Vector3, b: THREE.Vector3) {
	const mid = a.clone().add(b).multiplyScalar(0.5);
	mid.y += 2 + a.distanceTo(b) * 0.18;
	return new THREE.QuadraticBezierCurve3(a.clone(), mid, b.clone());
}

function construirArestas() {
	arestas = new THREE.Group();
	world.add(arestas);
	const peso = new Map<string, number>();
	for (const f of cat.funcoes) {
		f.passos.forEach((id, i) => {
			const nx = f.passos[i + 1];
			if (!nx || !agentes.has(id) || !agentes.has(nx) || id === nx) return;
			const k = id < nx ? `${id}|${nx}` : `${nx}|${id}`;
			peso.set(k, (peso.get(k) ?? 0) + 1);
		});
	}
	for (const [k, w] of peso) {
		const [a, b] = k.split("|") as [string, string];
		const A = agentes.get(a)!, B = agentes.get(b)!;
		const pts = curva(A.pos, B.pos).getPoints(40);
		const fantasma = !A.skill.ativa || !B.skill.ativa;
		const mat = fantasma
			? new THREE.LineDashedMaterial({ color: 0xf5b544, dashSize: 0.35, gapSize: 0.3, transparent: true, opacity: 0.2 })
			: new THREE.LineBasicMaterial({ color: 0x7aa2ff, transparent: true, opacity: Math.min(0.12 + w * 0.08, 0.4) });
		const linha = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
		if (fantasma) linha.computeLineDistances();
		linha.userData = { a, b, base: mat.opacity };
		arestas.add(linha);
	}
}

function construirCaminho(passos: string[]) {
	if (caminho) { world.remove(caminho); caminho = null; }
	cometas = [];
	const ids = passos.filter((id) => agentes.has(id));
	ids.forEach((id, i) => { const a = agentes.get(id)!; a.el.innerHTML = textoEtiqueta(a.skill, i + 1); });
	if (ids.length < 2) return;
	caminho = new THREE.Group();
	world.add(caminho);
	const curvas: THREE.QuadraticBezierCurve3[] = [];
	for (let i = 0; i < ids.length - 1; i++) {
		const A = agentes.get(ids[i]!)!, B = agentes.get(ids[i + 1]!)!;
		const c = curva(A.pos, B.pos);
		curvas.push(c);
		const fantasma = !A.skill.ativa || !B.skill.ativa;
		caminho.add(new THREE.Mesh(new THREE.TubeGeometry(c, 48, fantasma ? 0.045 : 0.07, 8, false),
			new THREE.MeshBasicMaterial({ color: fantasma ? 0xf5b544 : 0x9fc0ff, transparent: true, opacity: fantasma ? 0.45 : 0.85 })));
	}
	for (let k = 0; k < 3; k++) {
		const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
		caminho.add(m);
		cometas.push({ mesh: m, curvas, offset: k / 3 });
	}
}

function aplicarFoco() {
	const passos = ui.montar ? ui.seq : ui.funcao ? ui.funcao.passos : null;
	// Em montagem não se apaga nada: é preciso ver todos os agentes para escolher o próximo passo
	const foco = passos && !ui.montar ? new Set(passos) : null;
	agentes.forEach((a, id) => {
		a.el.innerHTML = textoEtiqueta(a.skill);
		const oculto = ui.ocultos.has(a.skill.dominio);
		const ligado = !oculto && (!foco || foco.has(id));
		const f = ligado ? 1 : 0.12;
		(a.core.material as MatT).opacity = a.skill.ativa ? f : ligado ? 0.08 : 0.02;
		(a.shell.material as MatT).opacity = (a.skill.ativa ? 0.35 : 0.5) * f;
		(a.ring.material as MatT).opacity = (a.skill.ativa ? 0.55 : 0.35) * f;
		a.el.classList.toggle("dim", !ligado);
		a.group.visible = !oculto || !!foco;
	});
	arestas?.children.forEach((l) => {
		const { a, b, base } = l.userData as { a: string; b: string; base: number };
		const esconder = ui.ocultos.has(S(a)?.dominio ?? "") || ui.ocultos.has(S(b)?.dominio ?? "");
		((l as THREE.Line).material as MatT).opacity = foco || esconder ? base * 0.25 : base;
	});
	construirCaminho(passos ?? []);
}

/* ───────────────────────── câmara ───────────────────────── */
let voo: { t: number; p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3 } | null = null;
let tour: { ids: string[]; i: number; prox: number } | null = null;
function voarPara(alvo: THREE.Vector3, dist = 14) {
	const dir = camera.position.clone().sub(controls.target).normalize();
	voo = { t: 0, p0: camera.position.clone(), t0: controls.target.clone(),
		p1: alvo.clone().add(dir.multiplyScalar(dist)).add(new THREE.Vector3(0, dist * 0.25, 0)), t1: alvo.clone() };
	controls.autoRotate = false;
}
const voarCasa = () => (voo = { t: 0, p0: camera.position.clone(), t0: controls.target.clone(), p1: HOME.pos.clone(), t1: HOME.target.clone() });
function centro(ids: string[]) {
	const v = new THREE.Vector3();
	let n = 0;
	for (const id of ids) { const a = agentes.get(id); if (a) { v.add(a.pos); n++; } }
	return n ? v.divideScalar(n) : v;
}

/* ───────────────────────── interação 3D ───────────────────────── */
const ray = new THREE.Raycaster();
const rato = new THREE.Vector2();
const tip = $("tip");
let carregado: { x: number; y: number } | null = null;
let sobre: string | null = null;
function apanhar(e: PointerEvent): string | null {
	rato.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
	ray.setFromCamera(rato, camera);
	const hit = ray.intersectObjects(clicaveis.filter((p) => agentes.get(p.userData.id as string)?.group.visible), false)[0];
	return hit ? (hit.object.userData.id as string) : null;
}
renderer.domElement.addEventListener("pointerdown", (e) => (carregado = { x: e.clientX, y: e.clientY }));
renderer.domElement.addEventListener("pointermove", (e) => {
	const id = apanhar(e);
	sobre = id;
	renderer.domElement.style.cursor = id ? "pointer" : "grab";
	const s = id ? S(id) : undefined;
	if (!s) { tip.style.display = "none"; return; }
	const n = cat.funcoes.filter((f) => f.passos.includes(s.id)).length;
	tip.innerHTML = `<b>${esc(s.nome)}</b> ${s.ativa ? '<span class="tag ok">ativa</span>' : '<span class="tag miss">em falta</span>'}<br>
		<span class="hint">${esc(D(s.dominio).nome)} · ${esc(ORIGEM[s.origem])} · em ${n} função(ões)</span>`;
	tip.style.display = "block";
	tip.style.left = `${Math.min(e.clientX + 14, innerWidth - 270)}px`;
	tip.style.top = `${e.clientY + 14}px`;
});
renderer.domElement.addEventListener("pointerup", (e) => {
	if (!carregado || Math.hypot(e.clientX - carregado.x, e.clientY - carregado.y) > 5) return;
	const id = apanhar(e);
	if (!id) return;
	if (ui.montar) {
		if (ui.seq.length >= 20) return toast("Máximo de 20 passos", true);
		ui.seq.push(id); aplicarFoco(); painel(); vista2d();
	} else abrirSkill(id);
});

/* ───────────────────────── painéis ───────────────────────── */
function kpis() {
	const r = resumo(cat);
	$("kSkills").textContent = String(r.ativas);
	$("kMiss").textContent = String(r.emFalta);
	$("kReady").textContent = `${r.funcoesProntas}/${r.funcoesTotal}`;
	const k = $("kPct");
	k.textContent = pct(r.prontidaoMedia);
	k.className = classeR(r.prontidaoMedia);
	$("kSpark").innerHTML = sparkline(hist.map((h) => h.prontidao), 84, 30, false);
	const m = $("kMat");
	m.textContent = pct(r.maturidadeMedia);
	m.className = classeR(r.maturidadeMedia);
}

/** Linha de evolução em SVG (atributos de apresentação, não estilos inline). */
function sparkline(v: number[], w: number, h: number, eixos: boolean): string {
	if (v.length < 2) return eixos ? '<p class="hint">A evolução aparece a partir do segundo dia de registos.</p>' : "";
	const x = (i: number) => (i / (v.length - 1)) * (w - 4) + 2;
	const y = (r: number) => h - 3 - r * (h - 6);
	const d = v.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r).toFixed(1)}`).join("");
	const ult = v.at(-1) ?? 0;
	return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none" aria-hidden="true">
		${eixos ? `<line x1="0" x2="${w}" y1="${y(1)}" y2="${y(1)}" stroke="rgba(255,255,255,.08)" stroke-dasharray="3 3"/>` : ""}
		<path d="${d}L${x(v.length - 1)},${h}L${x(0)},${h}Z" fill="${corR(ult)}" fill-opacity=".12"/>
		<path d="${d}" fill="none" stroke="${corR(ult)}" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
		<circle cx="${x(v.length - 1)}" cy="${y(ult)}" r="2.4" fill="${corR(ult)}"/></svg>`;
}

function listaFuncoes() {
	const el = $("missions");
	el.innerHTML = cat.funcoes.map((f) => {
		const r = prontidao(f, porId);
		return `<div class="mission ${ui.funcao?.id === f.id ? "active" : ""}" data-m="${esc(f.id)}">
			<div class="t"><span>${f.executavel ? '<span class="exe" title="Executável: tem skill orquestradora">▶</span>' : ""}${esc(f.nome)}${f.personalizada ? '<span class="meu">criada na app</span>' : ""}</span><em class="${classeR(r)}">${pct(r)}</em></div>
			<div class="chips">${f.passos.map((id) => { const s = S(id); return `<i class="chip ${s?.ativa ? "" : "ghost"}" data-cor="${esc(corDe(s?.dominio))}"></i>`; }).join("")}</div>
			<div class="bar"><i data-w="${r * 100}" data-cor="${corR(r)}"></i></div></div>`;
	}).join("") || '<p class="hint">Ainda não há funções.</p>';
	pintar(el);
}

function passosHTML(passos: string[], removiveis: boolean) {
	return `<ol class="steps">${passos.map((id, i) => {
		const s = S(id);
		if (!s) return "";
		return `<li class="${s.ativa ? "" : "ghost"}" data-cor="${esc(corDe(s.dominio))}" data-s="${esc(id)}">
			<div class="nm">${esc(s.nome)} ${s.ativa ? '<span class="tag ok">ativa</span>' : '<span class="tag miss">por definir</span>'}</div>
			<div class="io">${esc(s.entradas || "?")} → ${esc(s.saidas || "?")}</div>
			${removiveis ? `<button class="x" data-rm="${i}" title="Remover">×</button>` : ""}</li>`;
	}).join("")}</ol>`;
}

function painel() {
	$("tSeq").classList.toggle("on", ui.tab === "seq");
	$("tGap").classList.toggle("on", ui.tab === "gap");
	const P = $("panel");
	P.innerHTML = conteudoPainel();
	pintar(P);
}

function conteudoPainel(): string {
	if (ui.tab === "gap") {
		const g = rankingLacunas(cat);
		const ult = hist.at(-1);
		return `<div class="hist"><div class="row"><span class="h2 flat">Evolução da prontidão</span><b class="${classeR(ult?.prontidao ?? 0)}">${pct(ult?.prontidao ?? 0)}</b></div>
			${sparkline(hist.map((h) => h.prontidao), 300, 70, true)}
			<div class="hint">${hist.length} dia(s) registado(s)${hist[0] ? ` desde ${esc(hist[0].dia)}` : ""}</div></div>
			${blocoMaturidade()}
			<div class="h2">1 · Criar: skills em falta</div>
			<p class="hint">Por impacto: quantas funções ficam <b>completas</b> ao criar cada uma (e, em empate, quanto aproximam as restantes).</p>` +
			(g.map((x, i) => `<div class="gap" data-s="${esc(x.skill.id)}"><div class="rk">${i + 1}</div>
				<div><b>${esc(x.skill.nome)}</b><div class="hint">${esc(D(x.skill.dominio).nome)} · em ${x.funcoes.length} função(ões)</div></div>
				<div class="s"><b>${x.desbloqueia}</b>completa</div></div>`).join("") ||
				'<div class="verdict ok">Não falta nenhuma skill. Todas as funções estão prontas.</div>') + blocoAvaliar() + blocoContexto();
	}
	if (ui.montar) {
		return `<div class="big">Novo caminho</div><p class="hint">Clica nos agentes no espaço 3D pela ordem pretendida. Se a skill ainda não existir, cria aqui o agente transparente.</p>
			${ui.seq.length ? passosHTML(ui.seq, true) : '<div class="verdict miss">Ainda sem passos.</div>'}
			<div class="h2">Skill que ainda não existe</div>
			<input id="ghName" placeholder="ex.: Análise de concorrência" maxlength="60">
			<div class="row mt6"><select id="ghDom">${cat.dominios.map((d) => `<option value="${esc(d.id)}">${esc(d.nome)}</option>`).join("")}</select>
			<button id="ghAdd" title="Criar agente transparente">＋</button></div>
			<div class="h2">Nome da função</div>
			<input id="mName" placeholder="ex.: Expandir para Espanha" maxlength="60">
			<input id="mKw" class="mt6" placeholder="palavras-chave (opcional)" maxlength="200">
			<div class="row mt10"><button class="pri grow" id="mSave">Guardar função</button><button id="mCancel">Cancelar</button></div>`;
	}
	if (ui.skill) {
		const s = S(ui.skill);
		if (!s) { ui.skill = null; return conteudoPainel(); }
		const fs = cat.funcoes.filter((f) => f.passos.includes(s.id));
		const lac = rankingLacunas(cat).find((x) => x.skill.id === s.id);
		return `<div class="hint dom-t" data-cor="${esc(corDe(s.dominio))}">${esc(D(s.dominio).nome)}</div>
			<div class="big">${esc(s.nome)}</div>
			${s.ativa ? '<span class="tag ok first">ativa</span>' : '<span class="tag miss first">em falta: agente transparente</span>'}<span class="tag org">${esc(ORIGEM[s.origem])}</span>
			<p>${esc(s.descricao)}</p>
			<div class="verdict ${s.ativa ? "ok" : "miss"}"><b>Entradas:</b> ${esc(s.entradas || "—")}<br><b>Saídas:</b> ${esc(s.saidas || "—")}<br><span class="hint">id: ${esc(s.id)}</span></div>
			${s.ativa ? blocoQualidade(s) : ""}
			${s.ativa ? "" : `<div class="verdict miss">Bloqueia <b>${fs.length}</b> função(ões)${lac?.desbloqueia ? ` e completa <b>${lac.desbloqueia}</b> sozinha` : ""}.
				<br>Para a ativar: guarda o esqueleto em <code>constelacao/skills/${esc(s.id)}/SKILL.md</code>, completa-o (de preferência com a skill <b>skill-creator</b>) e volta a publicar.</div>
				<button class="pri full" id="dlSkill">⤓ Esqueleto SKILL.md</button>
				<button class="full" id="cpPrompt">Copiar pedido para o skill-creator</button>
				${s.origem === "pedido" ? '<button class="full" id="rmPedido">Apagar este pedido</button>' : ""}`}
			<div class="h2">Participa em</div>
			${fs.map((f) => { const r = prontidao(f, porId); return `<div class="mission" data-m="${esc(f.id)}"><div class="t"><span>${esc(f.nome)}</span><em class="${classeR(r)}">${pct(r)}</em></div></div>`; }).join("") || '<p class="hint">Ainda não faz parte de nenhuma função.</p>'}`;
	}
	if (ui.funcao) {
		const f = ui.funcao, r = prontidao(f, porId), falta = f.passos.map(S).filter((s): s is Skill => !!s && !s.ativa);
		return `<div class="hint">Sequência recomendada</div><div class="big">${esc(f.nome)}</div>
			<div class="bar big"><i data-w="${r * 100}" data-cor="${corR(r)}"></i></div>
			<div class="verdict ${falta.length ? "miss" : "ok"}">${falta.length
				? `Faltam <b>${falta.length}</b> skill(s): ${falta.map((s) => esc(s.nome)).join(", ")}. Aparecem como agentes transparentes.`
				: "Todas as skills existem. Esta função está pronta a executar."}</div>
			${passosHTML(f.passos, false)}
			<div class="row mt10"><button class="pri grow" id="tourBtn">✈ Percorrer o caminho</button><button id="copyBtn">Copiar</button></div>
			${blocoExecutar(f, falta.length)}
			${f.personalizada ? '<button class="full" id="delM">Apagar esta função</button>' : ""}`;
	}
	const top = rankingLacunas(cat)[0];
	const n = (o: Origem) => cat.skills.filter((s) => s.origem === o).length;
	return `<div class="big">A tua constelação</div>
		<p class="hint">Cada esfera é um agente: uma skill <b>real</b> (${n("propria")} tuas, ${n("agente")} subagentes, ${n("instalada")} instaladas no Claude). Os agentes <b>transparentes</b> são skills que ainda tens de definir.</p>
		<div class="verdict ok">① Escolhe uma <b>função</b> ou escreve o que queres fazer.<br>② Vê a sequência recomendada acender-se.<br>③ Usa <b>＋ Montar caminho</b> para criares as tuas sequências.</div>
		${top ? `<div class="verdict miss">💡 A skill que mais rende criar agora: <b data-s="${esc(top.skill.id)}">${esc(top.skill.nome)}</b>${top.desbloqueia ? `: completa ${top.desbloqueia} função(ões) sozinha` : ""}.</div>` : ""}
		<p class="hint">Arrasta para rodar · roda do rato para zoom · clica num agente para ver detalhes.</p>`;
}

/** Função executável (já tem orquestrador) ou botão para gerar a skill orquestradora. */
function blocoExecutar(f: Funcao, emFalta: number): string {
	if (f.executavel) {
		return `<div class="verdict ok exe-box"><b>▶ Executável.</b> A skill <code>${esc(f.executavel)}</code> orquestra esta função.<br>
			No Claude Code, pede «${esc(f.nome)}» ou escreve <code>/${esc(f.executavel)}</code>.</div>
			<button class="full" id="exportar">⤓ Gerar de novo o SKILL.md (após mudar a função)</button>`;
	}
	return `<div class="h2">Tornar executável</div>
		<p class="hint">Gera uma skill orquestradora: o Claude passa a executar esta sequência sozinho, passo a passo, com checklist e confirmação antes de ações externas.
		${emFalta ? `<br><b class="warn">${emFalta} passo(s) sem skill</b>: o Claude faz esses passos sem guia e pede-te validação.` : ""}</p>
		<button class="pri full" id="exportar">▶ Tornar executável (SKILL.md)</button>`;
}

/** Maturidade, avaliações, custo e avisos de uma skill ativa. */
function blocoQualidade(s: Skill): string {
	const t = s.tokens;
	const barra = t ? Math.min(100, (t.ativacao / 5000) * 100) : 0;
	return `<div class="qual">
		<div class="row"><span class="h2 flat">Maturidade</span><b class="lvl" data-cor="${NIVEL_COR[s.nivel]}">${pontos(s.nivel)} ${esc(NIVEIS[s.nivel])}</b></div>
		<p class="hint">${s.oficial ? "Skill oficial: maturidade declarada, não medida." : esc(NIVEL_TXT[s.nivel])}</p>
		${s.oficial ? "" : `<div class="hint">Avaliações: <b>${s.avaliacoes}</b>/3 · Testada com: <b>${s.modelos.length ? esc(s.modelos.join(", ")) : "nenhum modelo"}</b></div>`}
		${t ? `<div class="row mt10"><span class="h2 flat">Custo em tokens</span><span class="hint">estimativa</span></div>
			<div class="hint">~<b>${fmtK(t.sempre)}</b> sempre no contexto (nome + descrição) · ~<b>${fmtK(t.ativacao)}</b> ao ativar</div>
			<div class="bar big"><i data-w="${barra}" data-cor="${t.ativacao > 5000 ? "#fb7185" : t.ativacao > 3500 ? "#f5b544" : "#34d399"}"></i></div>
			<div class="hint">Limite recomendado ao ativar: 5k tokens</div>` : ""}
		${s.avisos.length ? `<div class="h2">Qualidade (${s.avisos.length} aviso${s.avisos.length > 1 ? "s" : ""})</div>
			<ul class="avisos">${s.avisos.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
	</div>`;
}

function blocoMaturidade(): string {
	const usadas = new Set(cat.funcoes.flatMap((f) => f.passos));
	const ss = cat.skills.filter((s) => usadas.has(s.id));
	const n = [0, 1, 2, 3].map((k) => ss.filter((s) => s.nivel === k).length);
	const r = resumo(cat).maturidadeMedia;
	return `<div class="hist"><div class="row"><span class="h2 flat">Maturidade das skills em uso</span><b class="${classeR(r)}">${pct(r)}</b></div>
		<div class="stack">${n.map((v, k) => (v ? `<i data-w="${(v / ss.length) * 100}" data-cor="${NIVEL_COR[k]}" title="${NIVEIS[k]}: ${v}"></i>` : "")).join("")}</div>
		<div class="leg-n">${n.map((v, k) => `<span><i data-cor="${NIVEL_COR[k]}"></i>${NIVEIS[k]} <b>${v}</b></span>`).join("")}</div></div>`;
}

function blocoAvaliar(): string {
	const l = porAvaliar(cat);
	return `<div class="h2">2 · Avaliar: skills que existem mas não estão validadas</div>` + (l.map((x) =>
		`<div class="gap aval" data-s="${esc(x.skill.id)}"><div class="rk lv" data-cor="${NIVEL_COR[x.skill.nivel]}">${x.skill.nivel}</div>
			<div><b>${esc(x.skill.nome)}</b><div class="hint">${esc(NIVEIS[x.skill.nivel])} · ${x.skill.avaliacoes}/3 avaliações · em ${x.funcoes} função(ões)</div></div></div>`).join("") ||
		'<p class="hint">Todas as skills em uso estão validadas.</p>');
}

function blocoContexto(): string {
	const o = orcamentoContexto(cat);
	return `<div class="h2">3 · Orçamento de contexto</div>
		<p class="hint">As descrições de todas as skills ativas ocupam <b>~${fmtK(o.sempre)} tokens</b> em cada conversa. As mais pesadas quando ativadas:</p>
		${o.maisPesadas.map((s) => `<div class="mission" data-s="${esc(s.id)}"><div class="t"><span>${esc(s.nome)}</span>
			<em class="${(s.tokens?.ativacao ?? 0) > 5000 ? "r-low" : "r-mid"}">~${fmtK(s.tokens?.ativacao ?? 0)}</em></div></div>`).join("")}`;
}

function legenda() {
	const el = $("legend");
	if (ui.corMat) {
		el.innerHTML = NIVEIS.map((n, k) => `<div class="dom" data-cor="${NIVEL_COR[k]}"><i></i>${k} · ${esc(n)}</div>`).join("");
		pintar(el);
		return;
	}
	el.innerHTML = cat.dominios.filter((d) => cat.skills.some((s) => s.dominio === d.id)).map((d) =>
		`<div class="dom ${ui.ocultos.has(d.id) ? "off" : ""}" data-d="${esc(d.id)}" data-cor="${esc(corDe(d.id))}"><i></i>${esc(d.nome)}</div>`).join("");
	pintar(el);
}

function tudo() { kpis(); listaFuncoes(); painel(); legenda(); vista2d(); }

/* ───────────────────────── vista 2D: linha de metro ───────────────────────── */
/** Divide um nome em até 2 linhas de ~16 caracteres (texto SVG não quebra sozinho). */
function linhas(nome: string, max = 16): string[] {
	const out: string[] = [];
	let atual = "";
	for (const p of nome.split(" ")) {
		if ((atual + " " + p).trim().length > max && atual) { out.push(atual); atual = p; } else atual = (atual + " " + p).trim();
	}
	if (atual) out.push(atual);
	return out.length > 2 ? [out[0]!, `${out.slice(1).join(" ").slice(0, max - 1)}…`] : out;
}

function vista2d() {
	const el = $("vista2d");
	const passos = ui.montar ? ui.seq : ui.funcao?.passos;
	const ss = (passos ?? []).map(S).filter((s): s is Skill => !!s);
	const ligado = ui.v2d && ss.length > 0;
	el.hidden = !ligado;
	document.body.classList.toggle("v2d", ligado);
	$("btn2d").classList.toggle("on", ui.v2d);
	if (!ligado) return;

	const faixas = [...new Set(ss.map((s) => s.dominio))];
	const estreito = el.clientWidth < 600;
	const ESQ = estreito ? 24 : 200, TOPO = estreito ? 30 : 24, FAIXA = estreito ? 96 : 104;
	// As colunas ocupam o espaço disponível; abaixo de 92 px passa a haver scroll horizontal
	const col = Math.max(92, (el.clientWidth - ESQ - 56) / ss.length);
	const porLinha = Math.max(9, Math.floor(col / 7.4));
	const largura = ESQ + col * ss.length + 40, altura = TOPO + FAIXA * faixas.length + 12;
	const pt = ss.map((s, i) => ({ x: ESQ + col * (i + 0.5), y: TOPO + FAIXA * (faixas.indexOf(s.dominio) + 0.5) - (estreito ? 4 : 14) }));
	const passagens = ss.slice(1).filter((s, i) => s.dominio !== ss[i]!.dominio).length;
	const r = ss.filter((s) => s.ativa).length / ss.length;

	const fundo = faixas.map((d, i) => `<rect class="lane${i % 2 ? " alt" : ""}" x="0" y="${TOPO + FAIXA * i}" width="${largura}" height="${FAIXA}"/>
		<circle cx="18" cy="${estreito ? TOPO + FAIXA * i + 12 : TOPO + FAIXA * i + FAIXA / 2 - 14}" r="5" fill="${corDe(d)}"/>
		${estreito ? `<text class="lane-t" x="30" y="${TOPO + FAIXA * i + 16}">${esc(D(d).nome)}</text>`
			: `<text class="lane-t" x="30" y="${TOPO + FAIXA * i + FAIXA / 2 - 10}">${esc(D(d).nome)}</text>`}`).join("");
	const linhasSvg = pt.slice(1).map((b, i) => {
		const a = pt[i]!, fantasma = !ss[i]!.ativa || !ss[i + 1]!.ativa, xm = (a.x + b.x) / 2;
		return `<path class="seg${fantasma ? " ghost" : ""}" d="M${a.x},${a.y} C${xm},${a.y} ${xm},${b.y} ${b.x},${b.y}"/>`;
	}).join("");
	const estacoes = ss.map((s, i) => {
		const { x, y } = pt[i]!;
		const nome = linhas(s.nome, porLinha).map((l, j) => `<text class="st-n" x="${x}" y="${y + 30 + j * 14}">${esc(l)}</text>`).join("");
		return `<g class="st${s.ativa ? "" : " ghost"}" data-s="${esc(s.id)}"><title>${esc(s.nome)}: ${esc(s.entradas || "?")} → ${esc(s.saidas || "?")}</title>
			<circle r="14" cx="${x}" cy="${y}" ${s.ativa ? `fill="${corAgente(s)}"` : 'class="oco"'}/>
			<text class="st-i" x="${x}" y="${y + 4}">${i + 1}</text>${nome}</g>`;
	}).join("");

	el.innerHTML = `<div class="v2d-top"><div><div class="hint">Linha de metro${ui.montar ? " · em montagem" : ""}</div>
			<b>${esc(ui.montar ? "Novo caminho" : ui.funcao?.nome ?? "")}</b></div>
		<div class="v2d-kpi"><b class="${classeR(r)}">${pct(r)}</b><span>pronta</span></div>
		<div class="v2d-kpi"><b>${faixas.length}</b><span>assuntos</span></div>
		<div class="v2d-kpi"><b>${passagens}</b><span>passagens</span></div>
		<button id="fechar2d" title="Voltar ao 3D">✕</button></div>
		<div class="v2d-scroll"><svg viewBox="0 0 ${largura} ${altura}" width="${largura}" height="${altura}" role="img"
			aria-label="${esc(`Sequência de ${ss.length} passos em ${faixas.length} assuntos`)}">${fundo}${linhasSvg}${estacoes}</svg></div>
		<div class="v2d-leg hint">Mudar de faixa = passar o trabalho a outro assunto. Estações ocas = skills em falta. Clica numa estação para ver o detalhe.${estreito ? " Desliza para o lado para ver o resto →" : ""}</div>`;
}

function escolherFuncao(f: Funcao | null) {
	Object.assign(ui, { funcao: f, skill: null, montar: false, tab: "seq" });
	$("builderBadge").hidden = true;
	$("btnBuild").classList.remove("on");
	aplicarFoco(); tudo();
	if (f) voarPara(centro(f.passos), 22 + f.passos.length);
	document.body.classList.remove("showLeft");
}
function abrirSkill(id: string) {
	const a = agentes.get(id);
	ui.skill = id; ui.tab = "seq"; painel();
	if (a) voarPara(a.pos, 10);
}
function modoMontar(on: boolean) {
	Object.assign(ui, { montar: on, funcao: null, skill: null, tab: "seq" });
	if (!on) ui.seq = [];
	$("builderBadge").hidden = !on;
	$("btnBuild").classList.toggle("on", on);
	aplicarFoco(); tudo();
	if (on) { voarCasa(); document.body.classList.remove("showLeft"); }
}

async function recarregar(manter?: () => void) {
	await carregar();
	construirMundo();
	manter?.();
	aplicarFoco(); tudo();
}

function descarregar(texto: string) {
	const a = document.createElement("a");
	a.href = URL.createObjectURL(new Blob([texto], { type: "text/markdown" }));
	a.download = "SKILL.md";
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* Esqueleto SKILL.md pré-preenchido para uma skill em falta */
function esqueleto(s: Skill) {
	// JSON.stringify produz uma string YAML válida (escapa \\, aspas e controlo): o texto vem da D1
	const q = (t: string) => JSON.stringify(t.replace(/[\r\n]+/g, " "));
	const linha = (t: string) => t.replace(/[\r\n]+/g, " ");
	const fs = cat.funcoes.filter((f) => f.passos.includes(s.id)).map((f) => f.nome);
	return `---
name: ${s.id}
description: ${q(`${s.descricao || s.nome} Usar quando… (descreve aqui quando o Claude a deve acionar).`)}
metadata:
  titulo: ${q(s.nome)}
  dominio: ${s.dominio}
  entradas: ${q(s.entradas)}
  saidas: ${q(s.saidas)}
  # Preenche depois de testar (sobe a maturidade para "Validada"):
  # testada_com: "haiku, sonnet, opus"
---

# ${linha(s.nome)}

## Objetivo
${s.descricao || "Uma frase: que resultado entrega e para quem."}

## Onde encaixa
Usada em: ${fs.join("; ") || "(ainda em nenhuma função)"}.
Recebe: ${s.entradas || "?"} · Entrega: ${s.saidas || "?"}

## Passos
1. …

## Formato do resultado
…

## Exemplos
**Pedido:** …
**Resultado esperado:** …

<!-- Maturidade: cria pelo menos 3 avaliações em evals/evals.json (o skill-creator faz isto)
     ANTES de escrever muito. Mantém este ficheiro abaixo de 500 linhas. -->
`;
}

/* ───────────────────────── eventos ───────────────────────── */
$<HTMLInputElement>("ask").addEventListener("input", (e) => {
	const q = norm((e.target as HTMLInputElement).value).split(/[^a-z0-9]+/).filter((w) => w.length > 2);
	const out = $("askOut");
	if (!q.length) { out.innerHTML = ""; return; }
	const pont = cat.funcoes.map((f) => {
		const pal = norm(`${f.nome} ${f.palavras} ${f.passos.map((id) => S(id)?.nome ?? "").join(" ")}`);
		return { f, p: q.reduce((a, w) => a + (pal.includes(w) ? 1 : pal.includes(w.slice(0, 5)) ? 0.5 : 0), 0) };
	}).filter((x) => x.p > 0).sort((a, b) => b.p - a.p);
	const melhor = pont[0];
	if (!melhor) {
		out.innerHTML = '<div class="match">Não encontrei uma função para isto. <b>Monta o caminho</b> e guarda-o: da próxima vez já aparece.</div>';
		return;
	}
	const r = prontidao(melhor.f, porId);
	out.innerHTML = `<div class="match">Recomendo: <b data-m="${esc(melhor.f.id)}">${esc(melhor.f.nome)}</b>
		<span class="${classeR(r)}"> · ${pct(r)} pronta</span>
		${pont.length > 1 ? `<br><span class="hint">Também: ${pont.slice(1, 3).map((x) => esc(x.f.nome)).join(" · ")}</span>` : ""}</div>`;
	escolherFuncao(melhor.f);
});

document.addEventListener("click", (e) => {
	const t = (e.target as HTMLElement).closest<HTMLElement>("[data-m],[data-s],[data-d],[data-rm]");
	if (!t) return;
	if (t.dataset.rm !== undefined) { ui.seq.splice(Number(t.dataset.rm), 1); aplicarFoco(); painel(); vista2d(); e.stopPropagation(); return; }
	if (t.dataset.m) { escolherFuncao(cat.funcoes.find((f) => f.id === t.dataset.m) ?? null); return; }
	if (t.dataset.s) { if (!ui.montar) abrirSkill(t.dataset.s); return; }
	if (t.dataset.d) {
		const d = t.dataset.d;
		if (ui.ocultos.has(d)) ui.ocultos.delete(d); else ui.ocultos.add(d);
		aplicarFoco(); legenda();
	}
});

async function acao(botao: HTMLButtonElement, fn: () => Promise<void>) {
	botao.disabled = true;
	try { await fn(); } catch (err) { toast(err instanceof Error ? err.message : "Erro", true); } finally { botao.disabled = false; }
}

$("panel").addEventListener("click", (e) => {
	const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
	if (!b) return;
	const s = ui.skill ? S(ui.skill) : undefined;
	switch (b.id) {
		case "tourBtn": if (ui.funcao) tour = { ids: ui.funcao.passos.filter((id) => agentes.has(id)), i: 0, prox: 0 }; break;
		case "copyBtn": {
			const f = ui.funcao;
			if (!f) break;
			const txt = `${f.nome}:\n${f.passos.map((id, i) => `${i + 1}. ${S(id)?.nome ?? id}${S(id)?.ativa ? "" : " (por definir)"}`).join("\n")}`;
			navigator.clipboard?.writeText(txt).then(() => toast("Sequência copiada"), () => toast("Não foi possível copiar", true));
			break;
		}
		case "exportar": {
			const f = ui.funcao;
			if (!f) break;
			const o = gerarOrquestrador(f, porId, cat.dominios);
			if (o.deUtilizadores && !window.confirm(
				"Esta função contém nomes escritos na app (não vêm dos teus ficheiros).\n\n" +
				"O SKILL.md vai ser executado pelo Claude: abre-o e revê-o antes de o instalar.\n" +
				`Por segurança, só corre quando o chamares (/${o.nome}).\n\nDescarregar?`)) break;
			descarregar(o.conteudo);
			navigator.clipboard?.writeText(`.claude/skills/${o.nome}/SKILL.md`).catch(() => undefined);
			toast(`Guarda em .claude/skills/${o.nome}/SKILL.md (caminho copiado)`);
			break;
		}
		case "dlSkill": {
			if (!s) break;
			descarregar(esqueleto(s));
			toast(`Guarda em constelacao/skills/${s.id}/SKILL.md`);
			break;
		}
		case "cpPrompt": {
			if (!s) break;
			const fs = cat.funcoes.filter((f) => f.passos.includes(s.id)).map((f) => f.nome).join("; ");
			const txt = `Usa a skill skill-creator para criar a skill "${s.id}" (${s.nome}) em constelacao/skills/${s.id}/SKILL.md, ` +
				`com metadata dominio: ${s.dominio}. Objetivo: ${s.descricao}. Recebe: ${s.entradas || "?"}. Entrega: ${s.saidas || "?"}. ` +
				`É usada nas funções: ${fs || "nenhuma ainda"}. No fim corre npm run catalogo.`;
			navigator.clipboard?.writeText(txt).then(() => toast("Pedido copiado: cola-o no Claude Code"), () => toast("Não foi possível copiar", true));
			break;
		}
		case "rmPedido":
			if (s) void acao(b, async () => { await api("DELETE", `/api/pedidos/${encodeURIComponent(s.id)}`); ui.skill = null; await recarregar(); toast("Pedido apagado"); });
			break;
		case "delM":
			if (ui.funcao?.personalizada) {
				const id = ui.funcao.id;
				void acao(b, async () => { await api("DELETE", `/api/funcoes/${encodeURIComponent(id)}`); ui.funcao = null; await recarregar(); voarCasa(); toast("Função apagada"); });
			}
			break;
		case "ghAdd": {
			const nome = $<HTMLInputElement>("ghName").value.trim();
			const dominio = $<HTMLSelectElement>("ghDom").value;
			if (nome.length < 2) { toast("Escreve o nome da skill", true); break; }
			void acao(b, async () => {
				const { id } = await api<{ id: string }>("POST", "/api/pedidos", { nome, dominio });
				const seq = [...ui.seq, id];
				await recarregar(() => { ui.montar = true; ui.seq = seq; });
				toast("Agente transparente criado");
			});
			break;
		}
		case "mSave": {
			const nome = $<HTMLInputElement>("mName").value.trim();
			const palavras = $<HTMLInputElement>("mKw").value.trim();
			if (!nome || ui.seq.length < 2) { toast("Dá um nome e pelo menos 2 passos", true); break; }
			void acao(b, async () => {
				const { id } = await api<{ id: string }>("POST", "/api/funcoes", { nome, palavras, passos: ui.seq });
				ui.montar = false; ui.seq = [];
				await recarregar();
				escolherFuncao(cat.funcoes.find((f) => f.id === id) ?? null);
				toast("Função guardada");
			});
			break;
		}
		case "mCancel": modoMontar(false); break;
	}
});

$("btnBuild").addEventListener("click", () => modoMontar(!ui.montar));
$("btnGaps").addEventListener("click", () => { ui.tab = "gap"; painel(); document.body.classList.remove("showLeft"); });
$("tSeq").addEventListener("click", () => { ui.tab = "seq"; painel(); });
$("tGap").addEventListener("click", () => { ui.tab = "gap"; painel(); });
$("btnMat").addEventListener("click", () => {
	ui.corMat = !ui.corMat;
	$("btnMat").classList.toggle("on", ui.corMat);
	construirMundo(); tudo();
	toast(ui.corMat ? "Cores por maturidade: vermelho rascunho · âmbar avaliada · verde validada" : "Cores por assunto");
});
$("btn2d").addEventListener("click", () => {
	ui.v2d = !ui.v2d;
	if (ui.v2d && !ui.funcao && !ui.montar) toast("Escolhe uma função para a ver em 2D");
	vista2d();
});
$("vista2d").addEventListener("click", (e) => {
	if ((e.target as HTMLElement).closest("#fechar2d")) { ui.v2d = false; vista2d(); }
});
addEventListener("resize", () => vista2d());
$("btnOrig").addEventListener("click", () => { ui.origens = !ui.origens; $("btnOrig").classList.toggle("on", ui.origens); aplicarFoco(); });
$("btnReset").addEventListener("click", () => { ui.ocultos.clear(); modoMontar(false); voarCasa(); controls.autoRotate = true; });
$("mobToggle").addEventListener("click", () => document.body.classList.toggle("showLeft"));

/* ───────────────────────── ciclo de animação ───────────────────────── */
const relogio = new THREE.Clock();
function animar() {
	requestAnimationFrame(animar);
	const dt = Math.min(relogio.getDelta(), 0.05), t = relogio.elapsedTime;
	agentes.forEach((a) => {
		a.shell.rotation.y += dt * 0.4; a.shell.rotation.x += dt * 0.15; a.ring.rotation.z += dt * 0.6;
		const escala = a.skill.ativa ? 1 + Math.sin(t * 2 + a.fase) * 0.04 : 1 + Math.sin(t * 1.2 + a.fase) * 0.1;
		a.core.scale.setScalar(sobre === a.skill.id ? 1.35 : escala);
		if (!a.skill.ativa && !a.el.classList.contains("dim")) (a.shell.material as MatT).opacity = 0.3 + Math.sin(t * 1.5 + a.fase) * 0.2;
	});
	for (const c of cometas) {
		const n = c.curvas.length, u = ((t * 0.35 + c.offset) % 1) * n, i = Math.floor(u);
		c.curvas[Math.min(i, n - 1)]?.getPoint(u - i, c.mesh.position);
	}
	if (voo) {
		voo.t = Math.min(voo.t + dt / 1.2, 1);
		const k = 1 - Math.pow(1 - voo.t, 3);
		camera.position.lerpVectors(voo.p0, voo.p1, k);
		controls.target.lerpVectors(voo.t0, voo.t1, k);
		if (voo.t >= 1) voo = null;
	}
	if (tour && !voo && t > tour.prox) {
		if (tour.i >= tour.ids.length) {
			tour = null;
			if (ui.funcao) voarPara(centro(ui.funcao.passos), 22 + ui.funcao.passos.length);
		} else {
			const i = tour.i++;
			const a = agentes.get(tour.ids[i]!);
			if (a) voarPara(a.pos, 8);
			tour.prox = t + 2.2;
			document.querySelectorAll("#panel .steps li").forEach((li, j) => li.classList.toggle("now", j === i));
		}
	}
	controls.update();
	composer.render();
	labelRenderer.render(scene, camera);
}

addEventListener("resize", () => {
	camera.aspect = innerWidth / innerHeight;
	camera.updateProjectionMatrix();
	renderer.setSize(innerWidth, innerHeight);
	composer.setSize(innerWidth, innerHeight);
	labelRenderer.setSize(innerWidth, innerHeight);
});

function mostrarEstado(titulo: string, msg: string) {
	const el = $("estado");
	el.hidden = false;
	el.innerHTML = `<h2>${esc(titulo)}</h2><p>${msg}</p>`;
}

/* ───────────────────────── arranque ───────────────────────── */
carregar()
	.then(() => { construirMundo(); tudo(); $("estado").hidden = true; animar(); })
	.catch((e: unknown) => {
		if (e instanceof ErroApi && e.status === 403) {
			mostrarEstado("Sem acesso", "A API só responde a pedidos autenticados pelo <b>Cloudflare Access</b>. Confirma que entraste pelo endereço protegido e que <code>ACCESS_TEAM_DOMAIN</code> e <code>ACCESS_AUD</code> estão configurados.");
		} else {
			mostrarEstado("Não foi possível carregar", "Tenta recarregar a página daqui a pouco.");
		}
	});
