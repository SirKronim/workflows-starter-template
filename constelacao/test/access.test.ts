import { describe, it, expect } from "vitest";
import { verificarJwt, type ObterChaves } from "../worker/access";

const EQUIPA = "equipa.cloudflareaccess.com";
const AUD = "ab".repeat(32);
const enc = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

async function chaves() {
	const par = (await crypto.subtle.generateKey(
		{ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
		true, ["sign", "verify"],
	)) as CryptoKeyPair;
	const jwk = (await crypto.subtle.exportKey("jwk", par.publicKey)) as JsonWebKey;
	return { par, jwk: { ...jwk, kid: "k1" } };
}

async function assinar(par: CryptoKeyPair, dados: Record<string, unknown>, cab: Record<string, unknown> = { alg: "RS256", kid: "k1" }) {
	const corpo = `${enc(cab)}.${enc(dados)}`;
	const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", par.privateKey, new TextEncoder().encode(corpo));
	return `${corpo}.${b64(sig)}`;
}

describe("verificarJwt (Cloudflare Access)", async () => {
	const { par, jwk } = await chaves();
	const obter: ObterChaves = async () => [jwk];
	const agora = Date.now();
	const bom = { iss: `https://${EQUIPA}`, aud: [AUD], email: "eu@exemplo.pt", exp: agora / 1000 + 600, nbf: agora / 1000 - 10 };
	const cfg = { equipa: EQUIPA, aud: AUD };

	it("aceita um token válido e devolve o email", async () => {
		expect(await verificarJwt(await assinar(par, bom), cfg, obter, agora)).toBe("eu@exemplo.pt");
	});
	it("recusa expirado, outra aplicação, outro emissor, sem identidade", async () => {
		expect(await verificarJwt(await assinar(par, { ...bom, exp: agora / 1000 - 3600 }), cfg, obter, agora)).toBeNull();
		expect(await verificarJwt(await assinar(par, { ...bom, aud: ["outra"] }), cfg, obter, agora)).toBeNull();
		expect(await verificarJwt(await assinar(par, { ...bom, iss: "https://mau.cloudflareaccess.com" }), cfg, obter, agora)).toBeNull();
		expect(await verificarJwt(await assinar(par, { ...bom, email: undefined }), cfg, obter, agora)).toBeNull();
		// tokens de serviço (sem email) não são aceites
		expect(await verificarJwt(await assinar(par, { ...bom, email: undefined, common_name: "svc.access" }), cfg, obter, agora)).toBeNull();
	});
	it("recusa assinatura adulterada, alg diferente e kid desconhecido", async () => {
		const t = await assinar(par, bom);
		const [h, , s] = t.split(".");
		expect(await verificarJwt(`${h}.${enc({ ...bom, email: "intruso@x.pt" })}.${s}`, cfg, obter, agora)).toBeNull();
		expect(await verificarJwt(await assinar(par, bom, { alg: "HS256", kid: "k1" }), cfg, obter, agora)).toBeNull();
		expect(await verificarJwt(await assinar(par, bom, { alg: "RS256", kid: "outra" }), cfg, obter, agora)).toBeNull();
	});
	it("recusa configuração inválida (falha fechada)", async () => {
		const t = await assinar(par, bom);
		expect(await verificarJwt(t, { equipa: "", aud: "" }, obter, agora)).toBeNull();
		expect(await verificarJwt(t, { equipa: "evil.com", aud: AUD }, obter, agora)).toBeNull();
	});
	it("volta a ler as chaves quando aparece um kid novo (rotação)", async () => {
		let forcadas = 0;
		const rodar: ObterChaves = async (_e, forcar) => (forcar ? (forcadas++, [jwk]) : []);
		expect(await verificarJwt(await assinar(par, bom), cfg, rodar, agora)).toBe("eu@exemplo.pt");
		expect(forcadas).toBe(1);
	});
});
