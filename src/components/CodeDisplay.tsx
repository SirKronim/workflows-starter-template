import { WORKFLOW_STEPS } from "../types";
import type { JSX } from "react";

interface CodeDisplayProps {
	currentStep: string | null;
}

// The workflow code to display (simplified for illustration)
const WORKFLOW_CODE = `export class MyWorkflow extends WorkflowEntrypoint<Env> {
  async run(event: WorkflowEvent, step: WorkflowStep) {
    // Step 1: Process some data
    const result = await step.do('process data', async () => {
      await new Promise(resolve => setTimeout(resolve, 1000));
      return { processed: true, timestamp: Date.now() };
    });

    // Step 2: Wait 2 seconds
    await step.sleep('wait 2 seconds', '2 seconds');

    // Step 3: Wait for user approval
    const approval = await step.waitForEvent('wait for approval', {
      type: 'user-approval',
      timeout: '60 minutes'
    });

    // Step 4: Final step
    await step.do('final', async () => {
      console.log('Results:', { result, approved: approval.payload.approved });
      await new Promise(resolve => setTimeout(resolve, 1000));
    });
  }
}`;

// Simple syntax highlighting
function highlightSyntax(line: string): JSX.Element {
	// Comments take precedence
	if (line.trim().startsWith("//")) {
		return (
			<span className="code-comment">{line}</span>
		);
	}

	// Split by tokens and wrap with appropriate colors
	const tokens = line.split(
		/(\b(?:export|class|extends|async|await|const|return|new|Promise)\b|'[^']*'|"[^"]*"|\b\d+\b)/g,
	);

	return (
		<>
			{tokens.map((token, i) => {
				if (!token) return null;

				// Keywords
				if (
					/^(export|class|extends|async|await|const|return|new|Promise)$/.test(
						token,
					)
				) {
					return (
						<span key={i} className="code-keyword">
							{token}
						</span>
					);
				}
				// Strings
				if (/^['"]/.test(token)) {
					return (
						<span key={i} className="code-string">
							{token}
						</span>
					);
				}
				// Numbers
				if (/^\d+$/.test(token)) {
					return (
						<span key={i} className="code-number">
							{token}
						</span>
					);
				}
				// Default
				return <span key={i}>{token}</span>;
			})}
		</>
	);
}

export function CodeDisplay({ currentStep }: CodeDisplayProps) {
	const range = WORKFLOW_STEPS.find(
		(step) => step.name === currentStep,
	)?.lineRange;

	return (
		<section className="code" aria-labelledby="code-title">
			<div className="code-heading">
				<h2 id="code-title">O código por trás</h2>
				<p>As linhas do passo atual ficam destacadas durante a execução.</p>
			</div>
			<pre tabIndex={0} aria-label="Código do workflow">
				<code>
					{WORKFLOW_CODE.split("\n").map((line, index) => {
						const number = index + 1;
						const active =
							range && number >= range[0] && number <= range[1];
						return (
							<span
								key={number}
								className="code-line"
								data-active={active || undefined}
							>
								{highlightSyntax(line || " ")}
							</span>
						);
					})}
				</code>
			</pre>
		</section>
	);
}
