// Blueprint 4.3: two persistent labels on every screen. Slim strip under the top bar (Stitch layout).
export default function PersistentLabels() {
  return (
    <div className="min-h-8 border-b border-border bg-slate-50 px-4 sm:px-6 py-1.5 sm:py-1">
      <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1 font-mono text-[11px] sm:text-xs">
        <span className="text-slate-500">Simulated LKR budget — not real money</span>
        <span className="hidden sm:inline text-slate-300" aria-hidden="true">|</span>
        <span className="inline-flex items-center gap-1.5 text-info">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-info" aria-hidden="true" />
          <span>Cardano testnet — test ADA has no monetary value</span>
        </span>
      </div>
    </div>
  );
}
