/**
 * Shared TypeScript types for the Workflows starter template
 */

export type StepStatus =
	| "pending"
	| "running"
	| "waiting"
	| "completed"
	| "error";
export type WorkflowStatus = "idle" | "running" | "completed" | "error";

export interface StepDefinition {
	id: string;
	/** Nome técnico: tem de coincidir com worker/workflow.ts */
	name: string;
	/** Nome mostrado na interface */
	label: string;
	description: string;
	lineRange: [number, number];
}

/** Momentos em que o browser recebeu o início e o fim de um passo. */
export interface StepTiming {
	start?: number;
	end?: number;
}

/** Estado global do ecrã: decide a luz, a mensagem e o botão principal. */
export type Phase =
	| "idle"
	| "starting"
	| "running"
	| "waiting"
	| "completed"
	| "error"
	| "lost";

export interface WorkflowState {
	currentStep: string | null;
	stepStatuses: Record<string, StepStatus>;
	workflowStatus: WorkflowStatus;
	/** "retrying": a tentar religar; "lost": tentativas esgotadas. */
	connection: "ok" | "retrying" | "lost";
	stepTimings: Record<string, StepTiming>;
	/** Momento da primeira mensagem recebida. */
	connectedAt: number | null;
	/** `null` se ainda decorre ou se acabou enquanto não havia ligação. */
	finishedAt: number | null;
}

export interface WorkflowUpdateMessage {
	type: "workflow_update";
	currentStep: string | null;
	stepStatuses: Record<string, StepStatus>;
	workflowStatus: "running" | "completed" | "error";
	timestamp: number;
}

// Step definitions for the workflow
export const WORKFLOW_STEPS: StepDefinition[] = [
	{
		id: "process-data",
		name: "process data",
		label: "Processar dados",
		description: "Divide o código em passos duráveis",
		lineRange: [3, 7],
	},
	{
		id: "wait-2-seconds",
		name: "wait 2 seconds",
		label: "Pausa de 2 segundos",
		description: "Espera sem gastar processamento",
		lineRange: [9, 10],
	},
	{
		id: "wait-for-approval",
		name: "wait for approval",
		label: "Aprovação",
		description: "Espera até alguém decidir",
		lineRange: [12, 16],
	},
	{
		id: "final",
		name: "final",
		label: "Conclusão",
		description: "Usa os dados dos passos anteriores",
		lineRange: [18, 22],
	},
];
