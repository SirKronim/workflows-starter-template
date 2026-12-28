import { WORKFLOW_STEPS } from "../types";
import type { StepStatus, StepTiming } from "../types";
import { formatSeconds } from "../format";

const STATUS_LABEL: Record<StepStatus, string> = {
	pending: "Por iniciar",
	running: "A decorrer",
	waiting: "À espera",
	completed: "Concluído",
	error: "Falhou",
};

interface StepPanelProps {
	stepStatuses: Record<string, StepStatus>;
	stepTimings: Record<string, StepTiming>;
}

export function StepPanel({ stepStatuses, stepTimings }: StepPanelProps) {
	return (
		<ol className="steps" aria-label="Passos do workflow">
			{WORKFLOW_STEPS.map((step) => {
				const status = stepStatuses[step.name] ?? "pending";
				const { start, end } = stepTimings[step.name] ?? {};
				const duration =
					start !== undefined && end !== undefined
						? formatSeconds(end - start)
						: null;

				return (
					<li key={step.id} className="step" data-status={status}>
						<p className="step-status">
							{STATUS_LABEL[status]}
							{duration && <span> em {duration}</span>}
						</p>
						<h2 className="step-name">{step.label}</h2>
						<p className="step-description">{step.description}</p>
					</li>
				);
			})}
		</ol>
	);
}
