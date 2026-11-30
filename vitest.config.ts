import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [
		cloudflareTest({
			wrangler: { configPath: "./wrangler.jsonc" },
		}),
	],
	// constelacao/ é um subprojeto com a sua própria configuração de testes
	test: { exclude: [...configDefaults.exclude, "constelacao/**"] },
});
