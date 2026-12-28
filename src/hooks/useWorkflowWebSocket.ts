import { useCallback, useEffect, useReducer, useState } from "react";
import { parseUpdate } from "../protocol";
import type {
	StepStatus,
	StepTiming,
	WorkflowState,
	WorkflowUpdateMessage,
} from "../types";
import { WORKFLOW_STEPS } from "../types";

/** Esperas entre tentativas de religação; esgotadas, a ligação dá-se por perdida. */
const RETRY_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 15_000, 15_000, 15_000];
/** Mantém a ligação ativa e deteta quedas que o browser não assinala. */
const PING_INTERVAL_MS = 30_000;

type Action =
	| { type: "RETRYING" }
	| { type: "LOST" }
	| {
			type: "UPDATE";
			payload: WorkflowUpdateMessage;
			receivedAt: number;
			/** Primeira mensagem de uma ligação: retrato do estado, não uma mudança. */
			isSnapshot: boolean;
	  }
	| { type: "RESET" };

const initialState: WorkflowState = {
	currentStep: null,
	stepStatuses: Object.fromEntries(
		WORKFLOW_STEPS.map((step) => [step.name, "pending" as StepStatus]),
	),
	workflowStatus: "idle",
	connection: "ok",
	stepTimings: {},
	connectedAt: null,
	finishedAt: null,
};

/**
 * Regista o momento das mudanças de estado vistas em direto. O que mudou
 * enquanto não havia ligação fica sem hora: melhor não mostrar a duração do
 * que mostrar uma errada.
 */
function updateTimings(
	state: WorkflowState,
	statuses: Record<string, StepStatus>,
	at: number,
): Record<string, StepTiming> {
	const next = { ...state.stepTimings };
	for (const [name, status] of Object.entries(statuses)) {
		if (status === state.stepStatuses[name]) continue;
		if (status === "running" || status === "waiting") {
			next[name] = { ...next[name], start: at };
		} else if (status === "completed" || status === "error") {
			next[name] = { ...next[name], end: at };
		}
	}
	return next;
}

const isFinished = (status: WorkflowState["workflowStatus"]) =>
	status === "completed" || status === "error";

function workflowReducer(state: WorkflowState, action: Action): WorkflowState {
	switch (action.type) {
		case "RETRYING":
			return { ...state, connection: "retrying" };

		case "LOST":
			return { ...state, connection: "lost" };

		case "UPDATE": {
			const { payload, receivedAt, isSnapshot } = action;
			const justFinished =
				isFinished(payload.workflowStatus) && !isFinished(state.workflowStatus);
			return {
				connection: "ok",
				currentStep: payload.currentStep,
				stepStatuses: payload.stepStatuses,
				workflowStatus: payload.workflowStatus,
				stepTimings: isSnapshot
					? state.stepTimings
					: updateTimings(state, payload.stepStatuses, receivedAt),
				connectedAt: state.connectedAt ?? receivedAt,
				finishedAt:
					justFinished && !isSnapshot ? receivedAt : state.finishedAt,
			};
		}

		case "RESET":
			return initialState;

		default:
			return state;
	}
}

/**
 * Segue uma execução em direto. Se a ligação cair, volta a ligar sozinho; ao
 * religar, o servidor envia logo o estado completo.
 */
export function useWorkflowWebSocket(instanceId: string | null) {
	const [state, dispatch] = useReducer(workflowReducer, initialState);
	// Mudar este número recomeça as tentativas sem perder o estado mostrado
	const [round, setRound] = useState(0);
	const reconnect = useCallback(() => setRound((value) => value + 1), []);

	useEffect(() => {
		dispatch({ type: "RESET" });
	}, [instanceId]);

	useEffect(() => {
		if (!instanceId) return;

		const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
		const url = `${protocol}//${window.location.host}/ws?instanceId=${encodeURIComponent(instanceId)}`;

		let socket: WebSocket | null = null;
		let retryTimer: ReturnType<typeof setTimeout> | undefined;
		let pingTimer: ReturnType<typeof setInterval> | undefined;
		let attempt = 0;
		let finished = false;

		/** Larga a ligação atual; os seus eventos deixam de contar. */
		const release = () => {
			clearTimeout(retryTimer);
			clearInterval(pingTimer);
			const old = socket;
			socket = null;
			old?.close();
		};

		const drop = () => {
			release();
			if (finished) return;
			if (attempt >= RETRY_DELAYS_MS.length) {
				dispatch({ type: "LOST" });
				return;
			}
			dispatch({ type: "RETRYING" });
			retryTimer = setTimeout(connect, RETRY_DELAYS_MS[attempt]);
			attempt += 1;
		};

		const connect = () => {
			release();
			const ws = new WebSocket(url);
			socket = ws;
			let isSnapshot = true;
			let awaitingReply = false;

			ws.onopen = () => {
				if (socket !== ws) return;
				pingTimer = setInterval(() => {
					if (awaitingReply) {
						drop();
						return;
					}
					awaitingReply = true;
					ws.send("ping");
				}, PING_INTERVAL_MS);
			};

			ws.onclose = () => {
				if (socket === ws) drop();
			};

			ws.onmessage = (event) => {
				if (socket !== ws) return;
				awaitingReply = false;
				// Só um "pong" prova que a ligação é estável. Recomeçar a contagem na
				// primeira mensagem criaria um ciclo rápido numa rede que corta logo
				if (event.data === "pong") {
					attempt = 0;
					return;
				}
				const payload = parseUpdate(event.data);
				if (!payload) return;
				finished = isFinished(payload.workflowStatus);
				dispatch({
					type: "UPDATE",
					payload,
					receivedAt: Date.now(),
					isSnapshot,
				});
				isSnapshot = false;
			};
		};

		// A rede voltou ou o separador foi reaberto: não esperar pela próxima vez
		const wake = () => {
			if (finished || socket || document.visibilityState === "hidden") return;
			attempt = 0;
			dispatch({ type: "RETRYING" });
			connect();
		};

		connect();
		window.addEventListener("online", wake);
		document.addEventListener("visibilitychange", wake);
		return () => {
			window.removeEventListener("online", wake);
			document.removeEventListener("visibilitychange", wake);
			release();
		};
	}, [instanceId, round]);

	return { state, reconnect };
}
