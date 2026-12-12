import Link from 'next/link';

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
  nextHref?: string;
  nextLabel?: string;
}

export default function StageIndicator({
  currentStage = 'Request',
  nextHref,
  nextLabel,
}: StageIndicatorProps) {
  const currentIndex = WORKFLOW_STAGES.indexOf(currentStage);

  return (
    <div className="border-b border-border bg-white px-4 sm:px-6 py-2.5 sm:py-3">
      <div className="mx-auto max-w-[1200px]">
        <nav aria-label="Workflow progress">
          <div className="flex items-center justify-between gap-2 md:hidden">
            <p className="text-[13px] font-medium text-slate-800">
              Step {currentIndex + 1} of {WORKFLOW_STAGES.length}: <span className="font-bold text-slate-900">{currentStage}</span>
            </p>
            {nextHref && nextLabel && (
              <Link
                href={nextHref}
                className="inline-flex min-h-8 shrink-0 items-center rounded-md bg-brand px-2.5 text-xs font-semibold text-brand-on hover:bg-brand-hover sm:hidden"
              >
                {nextLabel} →
              </Link>
            )}
          </div>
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
