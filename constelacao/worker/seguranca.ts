/** Cabeçalhos, respostas e leitura do corpo com limite. */

export const CABECALHOS: Record<string, string> = {
	"Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
	"X-Content-Type-Options": "nosniff",
	"X-Frame-Options": "DENY",
	"Referrer-Policy": "strict-origin-when-cross-origin",
	"Cache-Control": "no-store",
};

export function json(dados: unknown, status = 200): Response {
	return new Response(JSON.stringify(dados), {
		status,
		headers: { ...CABECALHOS, "Content-Type": "application/json; charset=utf-8" },
	});
}

export const erro = (mensagem: string, status: number) => json({ error: mensagem }, status);

/** Lê o corpo sem nunca guardar mais de `max` bytes. Devolve null se for maior. */
export async function lerCorpo(req: Request, max: number): Promise<string | null> {
	if (Number(req.headers.get("Content-Length") ?? "0") > max) return null;
	if (!req.body) return "";
	const leitor = req.body.getReader();
	const partes: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await leitor.read();
		if (done) break;
		total += value.byteLength;
		if (total > max) {
			await leitor.cancel();
			return null;
		}
		partes.push(value);
	}
	const tudo = new Uint8Array(total);
	let i = 0;
	for (const p of partes) {
		tudo.set(p, i);
		i += p.byteLength;
	}
	return new TextDecoder().decode(tudo);
}

/** Objeto simples só com as chaves permitidas. */
export function objetoCom(v: unknown, permitidas: string[]): Record<string, unknown> | null {
	if (!v || typeof v !== "object" || Array.isArray(v)) return null;
	const o = v as Record<string, unknown>;
	return Object.keys(o).every((k) => permitidas.includes(k)) ? o : null;
}

/** Texto limpo: sem caracteres de controlo, espaços normalizados, dentro do limite. */
export function texto(entrada: unknown, min: number, max: number): string | null {
	if (typeof entrada !== "string") return null;
	// Recusar caracteres invisíveis ou de formatação (bidi, tags Unicode, zero-width, privados, não atribuídos):
	// permitiriam esconder instruções em nomes que depois entram em skills geradas.
	if (/[\p{Cf}\p{Co}\p{Cn}]/u.test(entrada)) return null;
	const v = entrada.normalize("NFC");
	// eslint-disable-next-line no-control-regex
	const t = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
	return t.length >= min && t.length <= max ? t : null;
}
