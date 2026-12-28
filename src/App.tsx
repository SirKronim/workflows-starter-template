import { useRef, useState } from "react";
import { CodeDisplay } from "./components/CodeDisplay";
import { PlanetScene } from "./components/PlanetScene";
import { RouteArc } from "./components/RouteArc";
import { StepPanel } from "./components/StepPanel";
import { clockParts } from "./format";
import { useNow } from "./hooks/useNow";
import { useWorkflowWebSocket } from "./hooks/useWorkflowWebSocket";
import { WORKFLOW_STEPS } from "./types";
import type { Phase, WorkflowState } from "./types";

const APPROVAL_STEP = "wait for approval";
/** Igual ao `timeout` do passo de aprovação em worker/workflow.ts. */
const APPROVAL_TIMEOUT_MS = 60 * 60 * 1000;

const PILL: Record<Phase, string> = {
	idle: "Pronto",
	starting: "A ligar",
	running: "Em direto",
	waiting: "À tua espera",
	completed: "Concluído",
	error: "Interrompido",
	lost: "Sem ligação",
};

function getPhase(
	state: WorkflowState,
	instanceId: string | null,
	isStarting: boolean,
): Phase {
	if (isStarting) return "starting";
	if (!instanceId) return "idle";
	if (state.connectionLost) return "lost";
	if (state.workflowStatus === "idle") return "starting";
	if (state.workflowStatus !== "running") return state.workflowStatus;
	return state.stepStatuses[APPROVAL_STEP] === "waiting"
		? "waiting"
		: "running";
}

function App() {
	const [instanceId, setInstanceId] = useState<string | null>(null);
	/** Momento do clique em "Iniciar": o tempo total conta a partir daqui. */
	const [startedAt, setStartedAt] = useState(0);
	const [isStarting, setIsStarting] = useState(false);
	const [isApproving, setIsApproving] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const routeRef = useRef<HTMLDivElement>(null);

	const state = useWorkflowWebSocket(instanceId);
	const phase = getPhase(state, instanceId, isStarting);
	const now = useNow(phase === "running" || phase === "waiting");

	const handleStart = async () => {
		setStartedAt(Date.now());
		setIsStarting(true);
		setIsApproving(false);
		setProblem(null);
		setInstanceId(null);
		try {
			const response = await fetch("/api/workflow/start", { method: "POST" });
			if (response.status === 429) {
				setProblem("Demasiados pedidos seguidos. Espera um minuto e tenta de novo.");
				return;
			}
			if (!response.ok) throw new Error("start failed");
			const data: { instanceId: string } = await response.json();
			setInstanceId(data.instanceId);
		} catch {
			setProblem("Não foi possível iniciar. Verifica a ligação e tenta de novo.");
		} finally {
			setIsStarting(false);
		}
	};

	const handleApprove = async () => {
		if (!instanceId) return;
		setIsApproving(true);
		setProblem(null);
		try {
			const response = await fetch(
				`/api/workflow/event/${encodeURIComponent(instanceId)}`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ approved: true, comment: "Approved via UI" }),
				},
			);
			if (!response.ok) throw new Error("approval failed");
		} catch {
			setIsApproving(false);
			setProblem("A aprovação não foi enviada. Tenta de novo.");
		}
	};

	const elapsed = Math.max(0, (state.finishedAt ?? now) - startedAt);
	const waitingSince =
		state.stepTimings[APPROVAL_STEP]?.start ?? state.connectedAt ?? now;
	const remaining = APPROVAL_TIMEOUT_MS - Math.max(0, now - waitingSince);
	const currentLabel = WORKFLOW_STEPS.find(
		(step) => step.name === state.currentStep,
	)?.label;

	const steps = [{ value: String(WORKFLOW_STEPS.length), unit: "passos" }];
	const hero: Record<
		Phase,
		{ label: string; parts: { value: string; unit: string }[]; note: string }
	> = {
		idle: {
			label: "Uma execução em",
			parts: steps,
			note: "Segue cada passo em direto. A meio, a decisão é tua.",
		},
		starting: {
			label: "A preparar",
			parts: steps,
			note: "A criar a execução e a abrir a ligação em direto.",
		},
		running: {
			label: currentLabel ?? "A começar",
			parts: clockParts(elapsed),
			note: "Tempo decorrido desde o início.",
		},
		waiting: {
			label: "A aprovação expira em",
			parts: clockParts(remaining),
			note: "O workflow está parado e só continua quando aprovares.",
		},
		completed: {
			label: "Concluído em",
			parts: clockParts(elapsed),
			note: "Os quatro passos terminaram sem erros.",
		},
		error: {
			label: "Interrompido ao fim de",
			parts: clockParts(elapsed),
			note: "A aprovação não chegou a tempo. Podes iniciar outra execução.",
		},
		lost: {
			label: "Ligação perdida",
			parts: steps,
			note: "Deixámos de receber atualizações. Podes iniciar outra execução.",
		},
	};
	const { label, parts, note } = hero[phase];

	return (
		<div className="app" data-phase={phase}>
			<main>
				<section className="hero">
					<PlanetScene phase={phase} anchorRef={routeRef} />

					<header className="topbar">
						<h1>Workflow em direto</h1>
						<p className="pill" role="status">
							{PILL[phase]}
						</p>
						<a
							href="https://developers.cloudflare.com/workflows"
							target="_blank"
							rel="noopener noreferrer"
						>
							Documentação
						</a>
					</header>

					<div className="headline">
						<div>
							<p className="headline-label">{label}</p>
							<p className="headline-value">
								{parts.map(({ value, unit }) => (
									<span key={unit}>
										{value}
										<small>{unit}</small>
									</span>
								))}
							</p>
							<p className="headline-note">{note}</p>
						</div>

						<div className="action">
							{phase === "waiting" ? (
								<button onClick={handleApprove} disabled={isApproving}>
									{isApproving ? "A enviar…" : "Aprovar"}
								</button>
							) : (
								<button
									onClick={handleStart}
									disabled={phase === "starting" || phase === "running"}
								>
									{phase === "starting"
										? "A iniciar…"
										: phase === "running"
											? "A decorrer…"
											: phase === "idle"
												? "Iniciar workflow"
												: "Nova execução"}
								</button>
							)}
							{problem && (phase === "idle" || phase === "waiting") && (
								<p className="problem" role="alert">
									{problem}
								</p>
							)}
						</div>
					</div>

					<RouteArc ref={routeRef} stepStatuses={state.stepStatuses} />

					<StepPanel
						stepStatuses={state.stepStatuses}
						stepTimings={state.stepTimings}
					/>
				</section>

				<CodeDisplay currentStep={state.currentStep} />
			</main>
		</div>
	);
}

export default App;
