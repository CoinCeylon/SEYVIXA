import type { ProcurementDetailResponse } from '@seyvixa/shared';

export type GuidedStepId = 'quotes' | 'supplier-check' | 'approve' | 'escrow' | 'receipt';

export type GuidedStepState = 'done' | 'current' | 'attention' | 'blocked' | 'pending' | 'empty';

export interface GuidedStep {
  readonly id: GuidedStepId;
  readonly number: number;
  readonly label: string;
  readonly href: string;
  readonly state: GuidedStepState;
  readonly statusLabel: string;
  readonly detail: string;
}

export interface NextActionSummary {
  readonly title: string;
  readonly reason: string;
  readonly ctaLabel: string;
  readonly href: string;
  readonly stepId: GuidedStepId | null;
  readonly tone: 'action' | 'attention' | 'neutral';
  readonly badge: string;
}

export interface WorkflowGuidance {
  readonly steps: readonly GuidedStep[];
  readonly nextAction: NextActionSummary;
  readonly isMockOrCached: boolean;
}

function deriveEscrowState(detail: ProcurementDetailResponse): {
  phase: 'released' | 'refunded' | 'locked' | 'pending' | 'none';
  label: string;
  summary: string;
} {
  const lifecycleState = detail.escrow_lifecycle?.state;
  const settlements = detail.settlements ?? [];

  const hasConfirmedRelease =
    lifecycleState === 'RELEASED' ||
    settlements.some((s) => s.kind === 'ESCROW_RELEASE' && s.status === 'CONFIRMED');
  if (hasConfirmedRelease) {
    return {
      phase: 'released',
      label: 'Released (testnet)',
      summary: 'Test ADA released on Cardano Preprod',
    };
  }

  const hasConfirmedRefund =
    lifecycleState === 'REFUNDED' ||
    settlements.some((s) => s.kind === 'ESCROW_REFUND' && s.status === 'CONFIRMED');
  if (hasConfirmedRefund) {
    return {
      phase: 'refunded',
      label: 'Refunded (testnet)',
      summary: 'Test ADA refunded on Cardano Preprod',
    };
  }

  const hasConfirmedLock =
    lifecycleState === 'ESCROW_LOCKED' ||
    lifecycleState === 'AWAITING_RELEASE_AUTHORIZATION' ||
    settlements.some((s) => s.kind === 'ESCROW_LOCK' && s.status === 'CONFIRMED');
  if (hasConfirmedLock) {
    return {
      phase: 'locked',
      label: 'Locked (testnet)',
      summary: 'Buyer-controlled prototype escrow active',
    };
  }

  const hasSubmitted =
    lifecycleState === 'TRANSACTION_SUBMITTED' ||
    lifecycleState === 'AWAITING_BLOCKCHAIN_CONFIRMATION' ||
    settlements.some((s) => s.status === 'SUBMITTED' || s.status === 'PENDING');
  if (hasSubmitted) {
    return {
      phase: 'pending',
      label: 'Pending confirmation',
      summary: 'Waiting for Cardano Preprod confirmation',
    };
  }

  return {
    phase: 'none',
    label: 'Not locked yet',
    summary: 'Lock test ADA after owner approval',
  };
}

/**
 * Derives the 5-step guided procurement workflow and the single primary next action
 * strictly from existing GET /api/procurements/:id data. Never fabricates statuses.
 */
export function deriveWorkflowGuidance(
  detail: ProcurementDetailResponse | null,
  source: 'api' | 'mock' | null,
): WorkflowGuidance {
  const isMockOrCached = source !== 'api';

  if (!detail) {
    return {
      isMockOrCached,
      steps: [
        {
          id: 'quotes',
          number: 1,
          label: 'Quotes',
          href: '/quotations',
          state: 'empty',
          statusLabel: 'No procurement',
          detail: 'Load or create a procurement to view quotes',
        },
        {
          id: 'supplier-check',
          number: 2,
          label: 'Supplier check',
          href: '/blockchain/midnight',
          state: 'empty',
          statusLabel: 'No procurement',
          detail: 'Supplier eligibility status unavailable',
        },
        {
          id: 'approve',
          number: 3,
          label: 'Approve',
          href: '/approvals',
          state: 'empty',
          statusLabel: 'No procurement',
          detail: 'Owner approvals appear once loaded',
        },
        {
          id: 'escrow',
          number: 4,
          label: 'Escrow',
          href: '/settlement',
          state: 'empty',
          statusLabel: 'No procurement',
          detail: 'Buyer-controlled prototype escrow on Preprod',
        },
        {
          id: 'receipt',
          number: 5,
          label: 'Receipt',
          href: '/blockchain/receipts',
          state: 'empty',
          statusLabel: 'No procurement',
          detail: 'Signed receipt issued after settlement',
        },
      ],
      nextAction: {
        title: 'Select or create a procurement to begin',
        reason: 'No active procurement is loaded yet. Load the demo procurement or create a new request.',
        ctaLabel: 'Open Procurement Workspace',
        href: '/workspace',
        stepId: null,
        tone: 'neutral',
        badge: 'NO DATA LOADED',
      },
    };
  }

  const quotes = detail.quotes ?? [];
  const quoteAuth = detail.quote_authenticity ?? [];
  const verifiedQuotes = quoteAuth.filter((q) => q.status === 'VERIFIED').length;
  const flaggedQuotes = quoteAuth.filter(
    (q) =>
      q.status === 'FAILED' ||
      q.status === 'REVOKED_KEY' ||
      q.status === 'EXPIRED' ||
      q.prompt_injection_detected ||
      q.fraud_signals.length > 0,
  ).length;

  const verifications = detail.midnight_verifications ?? [];
  const latestVerification = verifications[0] ?? null;

  const actions = detail.actions ?? [];
  const pendingApprovals = actions.filter((a) => a.status === 'PENDING_APPROVAL').length;
  const approvedActions = actions.filter(
    (a) => a.status === 'APPROVED' || a.status === 'EXECUTING' || a.status === 'SUCCEEDED',
  ).length;

  const escrow = deriveEscrowState(detail);
  const hasReceipt = Boolean(detail.receipt_id);

  // Step 1: Quotes
  const quotesStep: GuidedStep =
    quotes.length === 0
      ? {
          id: 'quotes',
          number: 1,
          label: 'Quotes',
          href: '/quotations',
          state: 'pending',
          statusLabel: 'No quotes yet',
          detail: 'Collect or submit supplier quotes',
        }
      : flaggedQuotes > 0
        ? {
            id: 'quotes',
            number: 1,
            label: 'Quotes',
            href: '/quotations',
            state: 'attention',
            statusLabel: `${quotes.length} quote${quotes.length === 1 ? '' : 's'} · ${flaggedQuotes} flagged`,
            detail: 'Review fraud check warnings before approving',
          }
        : {
            id: 'quotes',
            number: 1,
            label: 'Quotes',
            href: '/quotations',
            state: 'done',
            statusLabel: `${quotes.length} quote${quotes.length === 1 ? '' : 's'}`,
            detail:
              verifiedQuotes > 0
                ? `${verifiedQuotes} verified by fraud check`
                : 'Ready to compare supplier offers',
          };

  // Step 2: Supplier check (Midnight — honest Level 1 vs Level 2)
  const supplierCheckStep: GuidedStep = !latestVerification
    ? {
        id: 'supplier-check',
        number: 2,
        label: 'Supplier check',
        href: '/blockchain/midnight',
        state: 'pending',
        statusLabel: 'Not checked yet',
        detail: 'No Midnight eligibility proof stored',
      }
    : !latestVerification.valid
      ? {
          id: 'supplier-check',
          number: 2,
          label: 'Supplier check',
          href: '/blockchain/midnight',
          state: 'blocked',
          statusLabel: 'Check failed',
          detail: latestVerification.failure_reason ?? 'Supplier eligibility proof did not verify',
        }
      : latestVerification.verification_level === 1
        ? {
            id: 'supplier-check',
            number: 2,
            label: 'Supplier check',
            href: '/blockchain/midnight',
            state: 'done',
            statusLabel: 'Verified (simulated issuer)',
            detail: 'Midnight Preview proof verified (simulated issuer)',
          }
        : {
            id: 'supplier-check',
            number: 2,
            label: 'Supplier check',
            href: '/blockchain/midnight',
            state: 'attention',
            statusLabel: 'Simulated (Level 2)',
            detail: 'Midnight toolchain demo — eligibility is simulated',
          };

  // Step 3: Approve
  const approveStep: GuidedStep =
    pendingApprovals > 0
      ? {
          id: 'approve',
          number: 3,
          label: 'Approve',
          href: '/approvals',
          state: 'current',
          statusLabel: `${pendingApprovals} waiting`,
          detail: 'Wallet signature required to authorize purchase',
        }
      : approvedActions > 0
        ? {
            id: 'approve',
            number: 3,
            label: 'Approve',
            href: '/approvals',
            state: 'done',
            statusLabel: 'Approved',
            detail: `${approvedActions} approved action${approvedActions === 1 ? '' : 's'} recorded`,
          }
        : {
            id: 'approve',
            number: 3,
            label: 'Approve',
            href: '/approvals',
            state: 'pending',
            statusLabel: 'Not evaluated',
            detail: 'Select a quote and evaluate before signing',
          };

  // Step 4: Escrow
  const escrowStep: GuidedStep = {
    id: 'escrow',
    number: 4,
    label: 'Escrow',
    href: '/settlement',
    state:
      escrow.phase === 'released' || escrow.phase === 'refunded'
        ? 'done'
        : escrow.phase === 'locked'
          ? 'current'
          : escrow.phase === 'pending'
            ? 'attention'
            : 'pending',
    statusLabel: escrow.label,
    detail: escrow.summary,
  };

  // Step 5: Receipt (never claims VERIFIED before user runs verification)
  const receiptStep: GuidedStep = hasReceipt
    ? {
        id: 'receipt',
        number: 5,
        label: 'Receipt',
        href: '/blockchain/receipts',
        state: 'current',
        statusLabel: 'Ready to verify',
        detail: 'Stored signed receipt (verify signature and chain proof)',
      }
    : {
        id: 'receipt',
        number: 5,
        label: 'Receipt',
        href: '/blockchain/receipts',
        state: 'pending',
        statusLabel: 'Not issued yet',
        detail: 'Issued automatically after escrow settlement confirms',
      };

  // Single primary Next-Action CTA derived strictly from stored data
  let nextAction: NextActionSummary;
  if (pendingApprovals > 0) {
    nextAction = {
      title: `${pendingApprovals} approval${pendingApprovals === 1 ? '' : 's'} waiting`,
      reason: 'An evaluated purchase action is waiting for your Cardano wallet signature before escrow can proceed.',
      ctaLabel: `Review ${pendingApprovals} approval${pendingApprovals === 1 ? '' : 's'}`,
      href: '/approvals',
      stepId: 'approve',
      tone: 'action',
      badge: 'NEXT STEP · APPROVE',
    };
  } else if (hasReceipt) {
    nextAction = {
      title: 'Signed receipt is ready to verify',
      reason: 'Run cryptographic and Cardano Preprod checks on the stored receipt.v0 document.',
      ctaLabel: 'Verify signed receipt',
      href: '/blockchain/receipts',
      stepId: 'receipt',
      tone: 'action',
      badge: 'NEXT STEP · RECEIPT',
    };
  } else if (escrow.phase === 'locked' || escrow.phase === 'pending') {
    nextAction = {
      title: escrow.phase === 'locked' ? 'Testnet escrow is locked' : 'Escrow transaction pending confirmation',
      reason:
        escrow.phase === 'locked'
          ? 'Release funds to the supplier or inspect the buyer-controlled prototype escrow on Cardano Preprod.'
          : 'Check transaction status on Cardano Preprod and reconcile if needed.',
      ctaLabel: 'Open Settlement',
      href: '/settlement',
      stepId: 'escrow',
      tone: escrow.phase === 'pending' ? 'attention' : 'action',
      badge: 'NEXT STEP · ESCROW',
    };
  } else if (approvedActions > 0 && escrow.phase === 'none') {
    nextAction = {
      title: 'Approved purchase ready for testnet escrow',
      reason: 'Prepare and sign the buyer-controlled prototype escrow lock on Cardano Preprod (test ADA is not payment).',
      ctaLabel: 'Set up escrow',
      href: '/settlement',
      stepId: 'escrow',
      tone: 'action',
      badge: 'NEXT STEP · ESCROW',
    };
  } else if (quotes.length === 0) {
    nextAction = {
      title: 'No supplier quotes recorded yet',
      reason: 'Discover suppliers or submit quotations for this procurement request first.',
      ctaLabel: 'Find suppliers',
      href: '/suppliers',
      stepId: 'quotes',
      tone: 'neutral',
      badge: 'NEXT STEP · QUOTES',
    };
  } else if (!latestVerification) {
    nextAction = {
      title: `${quotes.length} quote${quotes.length === 1 ? '' : 's'} collected — check supplier eligibility`,
      reason: 'Inspect Midnight supplier eligibility status (simulated issuer) before evaluating an approval.',
      ctaLabel: 'Open supplier check',
      href: '/blockchain/midnight',
      stepId: 'supplier-check',
      tone: 'action',
      badge: 'NEXT STEP · SUPPLIER CHECK',
    };
  } else {
    nextAction = {
      title: `Compare ${quotes.length} quote${quotes.length === 1 ? '' : 's'} and prepare approval`,
      reason: 'Choose a supplier quote, evaluate the purchase action through the gateway, and sign with your wallet.',
      ctaLabel: 'Go to Approvals',
      href: '/approvals',
      stepId: 'approve',
      tone: 'action',
      badge: 'NEXT STEP · APPROVE',
    };
  }

  return {
    steps: [quotesStep, supplierCheckStep, approveStep, escrowStep, receiptStep],
    nextAction,
    isMockOrCached,
  };
}
