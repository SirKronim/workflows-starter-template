const seconds = new Intl.NumberFormat("pt-PT", {
	minimumFractionDigits: 1,
	maximumFractionDigits: 1,
});

/** 1234 ms → "1,2 s" (ou "2 min 5 s" a partir de um minuto). */
export function formatSeconds(ms: number): string {
	if (ms < 60_000) return `${seconds.format(ms / 1000)} s`;
	return clockParts(ms)
		.map(({ value, unit }) => `${value} ${unit}`)
		.join(" ");
}

/** Separa o número da unidade, para a unidade poder ser mais pequena. */
export function clockParts(ms: number): { value: string; unit: string }[] {
	const total = Math.max(0, Math.floor(ms / 1000));
	const minutes = Math.floor(total / 60);
	const rest = { value: String(total % 60), unit: "s" };
	return minutes > 0
		? [
				{ value: String(minutes), unit: "min" },
				{ ...rest, value: rest.value.padStart(2, "0") },
			]
		: [rest];
}
