import type { RefObject } from "react";
import { WORKFLOW_STEPS } from "../types";
import type { StepStatus } from "../types";

// Arco de circunferência, para que progresso = ângulo = comprimento
const RADIUS = 1271;
const CENTER = { x: 600, y: 1321 };
const HALF_ANGLE = 26.14; // graus
const ARC = `M 40 180 A ${RADIUS} ${RADIUS} 0 0 1 1160 180`;

const angleAt = (progress: number) => (progress * 2 - 1) * HALF_ANGLE;

function pointAt(progress: number) {
	const angle = (angleAt(progress) * Math.PI) / 180;
	return {
		x: CENTER.x + RADIUS * Math.sin(angle),
		y: CENTER.y - RADIUS * Math.cos(angle),
	};
}

interface RouteArcProps {
	stepStatuses: Record<string, StepStatus>;
	ref: RefObject<HTMLDivElement | null>;
}

/** Rota da execução: a cápsula avança à medida que os passos terminam. */
export function RouteArc({ stepStatuses, ref }: RouteArcProps) {
	const total = WORKFLOW_STEPS.length;
	const statuses = WORKFLOW_STEPS.map((step) => stepStatuses[step.name]);
	const done = statuses.filter((status) => status === "completed").length;
	const underway = statuses.some(
		(status) => status && status !== "completed" && status !== "pending",
	);
	const progress = (done + (underway ? 0.55 : 0)) / total;

	return (
		<div ref={ref} className="route" aria-hidden="true">
			<svg viewBox="0 0 1200 220">
				<path d={ARC} className="route-base" />
				<path
					d={ARC}
					className="route-done"
					pathLength={100}
					strokeDasharray="100 200"
					style={{ strokeDashoffset: 100 - progress * 100 }}
				/>
				{WORKFLOW_STEPS.map((step, index) => {
					const { x, y } = pointAt((index + 1) / total);
					return (
						<circle
							key={step.id}
							cx={x}
							cy={y}
							className="route-stop"
							data-status={statuses[index]}
						/>
					);
				})}
				<g
					className="route-craft"
					style={{
						transformOrigin: `${CENTER.x}px ${CENTER.y}px`,
						transform: `rotate(${angleAt(progress)}deg)`,
					}}
				>
					<g transform={`translate(${CENTER.x} ${CENTER.y - RADIUS})`}>
						<g className="craft-body">
							<circle r="24" className="craft-halo" />
							<path d="M 17 0 L -11 -10 L -5 0 L -11 10 Z" />
						</g>
					</g>
				</g>
			</svg>
		</div>
	);
}
