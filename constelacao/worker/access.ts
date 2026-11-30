/**
 * Verificação do JWT do Cloudflare Access (cabeçalho Cf-Access-Jwt-Assertion).
 *
 * O Access fica à frente da app e só deixa passar quem está autorizado, mas o
 * Worker volta a verificar a assinatura: assim, um pedido que chegue por outro
 * caminho (ex.: o URL workers.dev sem Access) é recusado na mesma.
 * https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
 */

const EQUIPA_RE = /^[a-z0-9][a-z0-9-]{0,62}\.cloudflareaccess\.com$/;
const FOLGA_S = 60; // tolerância de relógio
const CACHE_MS = 10 * 60 * 1000;
const MIN_RELEITURA_MS = 60 * 1000;

export interface ConfigAccess {
	equipa: string; // ex.: a-minha-equipa.cloudflareaccess.com
	aud: string;
}

type Jwk = JsonWebKey & { kid?: string };
export type ObterChaves = (equipa: string, forcar: boolean) => Promise<Jwk[]>;

export function configValida(c: ConfigAccess): boolean {
	return EQUIPA_RE.test(c.equipa) && /^[a-f0-9]{32,128}$/.test(c.aud);
}

const cache = new Map<string, { chaves: Jwk[]; ate: number; lido: number }>();

/** Chaves públicas do Access, com cache de 10 min e nova leitura se aparecer um "kid" desconhecido. */
export const chavesAccess: ObterChaves = async (equipa, forcar) => {
	const c = cache.get(equipa);
	// Uma nova leitura forçada (kid desconhecido) no máximo de 60 em 60 s: um token com kid
	// aleatório não pode obrigar a um pedido externo por cada pedido recebido.
	if (c && (forcar ? Date.now() - c.lido < MIN_RELEITURA_MS : c.ate > Date.now())) return c.chaves;
	const res = await fetch(`https://${equipa}/cdn-cgi/access/certs`);
	if (!res.ok) throw new Error("certs");
	const corpo = (await res.json()) as { keys?: Jwk[] };
	const chaves = Array.isArray(corpo.keys) ? corpo.keys : [];
	cache.set(equipa, { chaves, ate: Date.now() + CACHE_MS, lido: Date.now() });
	return chaves;
};

function b64url(s: string): Uint8Array<ArrayBuffer> {
	const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));
	return Uint8Array.from(b, (ch) => ch.charCodeAt(0));
}

function json(s: string): Record<string, unknown> | null {
	try {
		const v: unknown = JSON.parse(new TextDecoder().decode(b64url(s)));
		return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

/** Devolve a identidade (email) se o token for válido para esta aplicação; senão null. */
export async function verificarJwt(
	token: string,
	cfg: ConfigAccess,
	obter: ObterChaves = chavesAccess,
	agoraMs = Date.now(),
): Promise<string | null> {
	if (!configValida(cfg) || token.length > 8192) return null;
	const partes = token.split(".");
	if (partes.length !== 3) return null;
	const [h, p, s] = partes as [string, string, string];
	const cab = json(h);
	const dados = json(p);
	if (!cab || !dados || cab.alg !== "RS256" || typeof cab.kid !== "string") return null;

	let chave: Jwk | undefined;
	try {
		chave = (await obter(cfg.equipa, false)).find((k) => k.kid === cab.kid);
		if (!chave) chave = (await obter(cfg.equipa, true)).find((k) => k.kid === cab.kid);
	} catch {
		return null;
	}
	if (!chave || chave.kty !== "RSA") return null;

	let valida = false;
	try {
		const k = await crypto.subtle.importKey(
			"jwk",
			{ kty: "RSA", n: chave.n, e: chave.e },
			{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
			false,
			["verify"],
		);
		valida = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", k, b64url(s), new TextEncoder().encode(`${h}.${p}`));
	} catch {
		return null;
	}
	if (!valida) return null;

	const agora = agoraMs / 1000;
	const aud = Array.isArray(dados.aud) ? dados.aud : [dados.aud];
	if (dados.iss !== `https://${cfg.equipa}`) return null;
	if (!aud.includes(cfg.aud)) return null;
	if (typeof dados.exp !== "number" || dados.exp + FOLGA_S < agora) return null;
	if (typeof dados.nbf === "number" && dados.nbf - FOLGA_S > agora) return null;

	// Só utilizadores (com email). Tokens de serviço (common_name) não estão previstos e são recusados.
	const id = typeof dados.email === "string" ? dados.email : null;
	return id && id.length <= 320 ? id : null;
}
