import { WORKFLOW_STEPS } from "./types";
import type { StepStatus, WorkflowUpdateMessage } from "./types";

const STEP_STATUSES: readonly unknown[] = [
	"pending",
	"running",
	"waiting",
	"completed",
	"error",
];
const WORKFLOW_STATUSES: readonly unknown[] = ["running", "completed", "error"];

/**
 * Lê uma mensagem do WebSocket. Devolve `null` se não tiver a forma esperada,
 * para que uma versão diferente do servidor nunca deixe a página em branco.
 */
export function parseUpdate(raw: unknown): WorkflowUpdateMessage | null {
	if (typeof raw !== "string") return null;
	let data: Record<string, unknown> | null;
	try {
		data = JSON.parse(raw);
	} catch {
		return null;
	}
	if (typeof data !== "object" || data === null) return null;

	const { type, currentStep, workflowStatus, timestamp } = data;
	const received = data.stepStatuses as Record<string, unknown> | null;
	if (
		type !== "workflow_update" ||
		!WORKFLOW_STATUSES.includes(workflowStatus) ||
		(currentStep !== null && typeof currentStep !== "string") ||
		typeof received !== "object" ||
		received === null
	) {
		return null;
	}

	// Só passam os passos conhecidos, cada um com um estado conhecido
	const stepStatuses: Record<string, StepStatus> = {};
	for (const { name } of WORKFLOW_STEPS) {
		if (!STEP_STATUSES.includes(received[name])) return null;
		stepStatuses[name] = received[name] as StepStatus;
	}

	return {
		type,
		currentStep,
		stepStatuses,
		workflowStatus: workflowStatus as WorkflowUpdateMessage["workflowStatus"],
		timestamp: typeof timestamp === "number" ? timestamp : 0,
	};
}
