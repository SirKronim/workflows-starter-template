import { useEffect, useReducer } from "react";
import type {
	StepTiming,
	WorkflowState,
	WorkflowUpdateMessage,
	StepStatus,
} from "../types";
import { WORKFLOW_STEPS } from "../types";

type Action =
	| { type: "DISCONNECTED" }
	| { type: "UPDATE"; payload: WorkflowUpdateMessage; receivedAt: number }
	| { type: "RESET" };

const initialState: WorkflowState = {
	currentStep: null,
	stepStatuses: Object.fromEntries(
		WORKFLOW_STEPS.map((step) => [step.name, "pending" as StepStatus]),
	),
	workflowStatus: "idle",
	connectionLost: false,
	stepTimings: {},
	connectedAt: null,
	finishedAt: null,
};

/**
 * Regista quando cada passo começou e acabou. Na primeira mensagem não se sabe
 * há quanto tempo o passo atual decorre, por isso o início fica por registar
 * (melhor não mostrar a duração do que mostrar uma errada).
 */
function updateTimings(
	timings: Record<string, StepTiming>,
	statuses: Record<string, StepStatus>,
	at: number,
	isFirstMessage: boolean,
): Record<string, StepTiming> {
	const next = { ...timings };
	for (const [name, status] of Object.entries(statuses)) {
		const timing = next[name] ?? {};
		if (status === "running" || status === "waiting") {
			if (!isFirstMessage) {
				next[name] = { ...timing, start: timing.start ?? at };
			}
		} else if (status === "completed" || status === "error") {
			next[name] = { ...timing, end: timing.end ?? at };
		}
	}
	return next;
}

function workflowReducer(state: WorkflowState, action: Action): WorkflowState {
	switch (action.type) {
		case "DISCONNECTED": {
			// Depois de terminar, o servidor fecha a ligação: isso é normal
			const finished =
				state.workflowStatus === "completed" ||
				state.workflowStatus === "error";
			return { ...state, connectionLost: !finished };
		}

		case "UPDATE":
			return {
				...state,
				currentStep: action.payload.currentStep,
				stepStatuses: action.payload.stepStatuses,
				workflowStatus: action.payload.workflowStatus,
				stepTimings: updateTimings(
					state.stepTimings,
					action.payload.stepStatuses,
					action.receivedAt,
					state.connectedAt === null,
				),
				connectedAt: state.connectedAt ?? action.receivedAt,
				finishedAt:
					action.payload.workflowStatus === "running"
						? null
						: (state.finishedAt ?? action.receivedAt),
			};

		case "RESET":
			return { ...initialState };

		default:
			return state;
	}
}

export function useWorkflowWebSocket(instanceId: string | null): WorkflowState {
	const [state, dispatch] = useReducer(workflowReducer, initialState);

	useEffect(() => {
		dispatch({ type: "RESET" });
		if (!instanceId) return;

		// Evita que uma ligação já substituída altere o estado da nova
		let active = true;

		// Determine WebSocket protocol based on current location
		const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
		const wsUrl = `${protocol}//${window.location.host}/ws?instanceId=${encodeURIComponent(instanceId)}`;

		const ws = new WebSocket(wsUrl);

		ws.onclose = () => {
			if (active) dispatch({ type: "DISCONNECTED" });
		};

		ws.onerror = () => {
			// Connection errors handled by onclose
		};

		ws.onmessage = (event) => {
			if (!active) return;
			try {
				const data = JSON.parse(event.data);

				if (data.type === "workflow_update") {
					dispatch({
						type: "UPDATE",
						payload: data,
						receivedAt: Date.now(),
					});
				}
			} catch {
				// Ignore malformed messages
			}
		};

		return () => {
			active = false;
			ws.close();
		};
	}, [instanceId]);

	return state;
}
