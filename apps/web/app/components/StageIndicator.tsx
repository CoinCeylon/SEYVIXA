export type WorkflowStage =
  | 'Request'
  | 'Quotes'
  | 'Eligibility'
  | 'Approval'
  | 'Escrow'
  | 'Receipt';

export const WORKFLOW_STAGES: readonly WorkflowStage[] = [
  'Request',
  'Quotes',
  'Eligibility',
  'Approval',
  'Escrow',
  'Receipt',
] as const;

interface StageIndicatorProps {
  currentStage?: WorkflowStage;
}

export default function StageIndicator({
  currentStage = 'Request',
}: StageIndicatorProps) {
  const currentIndex = WORKFLOW_STAGES.indexOf(currentStage);

  return (
    <div className="border-b border-border bg-white px-6 py-3">
      <div className="mx-auto max-w-[1200px]">
        <nav aria-label="Workflow progress">
          <p className="text-[13px] font-medium text-slate-800 md:hidden">
            Step {currentIndex + 1} of {WORKFLOW_STAGES.length}: <span className="font-bold text-slate-900">{currentStage}</span>
          </p>
          <ol className="hidden w-full items-center md:flex">
            {WORKFLOW_STAGES.map((stage, idx) => {
              const isCurrent = idx === currentIndex;
              // Route-based only: earlier steps are not shown as done because this bar cannot prove completion.
              return (
                <li key={stage} aria-current={isCurrent ? 'step' : undefined} className="flex flex-1 items-center last:flex-none">
                  <div className="flex items-center gap-2">
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-semibold ${
                        isCurrent
                          ? 'border-accent bg-white text-accent ring-2 ring-accent/25'
                          : 'border-border bg-white text-slate-500'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className={`text-[13px] ${isCurrent ? 'font-bold text-slate-900' : 'font-medium text-slate-500'}`}>
                      {stage}
                    </span>
                  </div>
                  {idx < WORKFLOW_STAGES.length - 1 && <div className="mx-3 h-px flex-1 bg-border" />}
                </li>
              );
            })}
          </ol>
        </nav>
      </div>
    </div>
  );
}
