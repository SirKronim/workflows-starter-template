// Variáveis que não estão em wrangler.jsonc:
// DEV_MODE vem de .dev.vars (só desenvolvimento local); TEST_MIGRATIONS só existe nos testes.
interface Env {
	DEV_MODE?: string;
	TEST_MIGRATIONS?: import("cloudflare:test").D1Migration[];
}
declare namespace Cloudflare {
	interface Env {
		DEV_MODE?: string;
		TEST_MIGRATIONS?: import("cloudflare:test").D1Migration[];
	}
}
