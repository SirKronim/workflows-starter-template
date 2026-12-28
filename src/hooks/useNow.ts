import { useEffect, useState } from "react";

/** Relógio que só trabalha enquanto `active` for verdadeiro. */
export function useNow(active: boolean): number {
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		if (!active) return;
		const timer = setInterval(() => setNow(Date.now()), 250);
		return () => clearInterval(timer);
	}, [active]);

	return now;
}
