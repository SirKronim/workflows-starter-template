import { describe, expect, it } from "vitest";
import { parseUpdate } from "../src/protocol";

const valid = {
	type: "workflow_update",
	currentStep: "process data",
	stepStatuses: {
		"process data": "running",
		"wait 2 seconds": "pending",
		"wait for approval": "pending",
		final: "pending",
	},
	workflowStatus: "running",
	timestamp: 1,
};

describe("parseUpdate", () => {
	it("aceita uma mensagem válida", () => {
		expect(parseUpdate(JSON.stringify(valid))).toEqual(valid);
	});

	it("descarta passos desconhecidos", () => {
		const extra = {
			...valid,
			stepStatuses: { ...valid.stepStatuses, outro: "running" },
		};
		expect(parseUpdate(JSON.stringify(extra))).toEqual(valid);
	});

	it.each([
		["pong", "pong"],
		["null", "null"],
		["binário", new ArrayBuffer(2)],
		["outro tipo", JSON.stringify({ ...valid, type: "x" })],
		["sem stepStatuses", JSON.stringify({ ...valid, stepStatuses: undefined })],
		["passo em falta", JSON.stringify({ ...valid, stepStatuses: {} })],
		[
			"estado de passo desconhecido",
			JSON.stringify({
				...valid,
				stepStatuses: { ...valid.stepStatuses, final: "x" },
			}),
		],
		[
			"estado global desconhecido",
			JSON.stringify({ ...valid, workflowStatus: "paused" }),
		],
		["currentStep inválido", JSON.stringify({ ...valid, currentStep: 3 })],
	])("rejeita: %s", (_name, raw) => {
		expect(parseUpdate(raw)).toBeNull();
	});
});
