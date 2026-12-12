'use client';

import React from 'react';
import type { ProcurementDetailResponse } from '../../lib/api';
import ApprovalPanel from './ApprovalPanel';
import PlainLanguageApprovalSummary from './PlainLanguageApprovalSummary';

export interface TrustApprovalSectionProps {
  procurementDetail: ProcurementDetailResponse | null;
  activeProcurementId: string;
  selectedQuoteId: string;
  onSelectQuoteId: (quoteId: string) => void;
  onEvaluatedActionId: (actionId: string) => void;
  isMockSource: boolean;
  isLoading: boolean;
}

/**
 * Approval section rendered inside `/trust` (`apps/web/app/trust/page.tsx`).
 * Pairs the read-only PlainLanguageApprovalSummary above ApprovalPanel without
 * altering ApprovalPanel's approve/reject/evaluate props or behaviour.
 */
export default function TrustApprovalSection({
  procurementDetail,
  activeProcurementId,
  selectedQuoteId,
  onSelectQuoteId,
  onEvaluatedActionId,
  isMockSource,
  isLoading,
}: TrustApprovalSectionProps) {
  const activeQuote =
    procurementDetail?.quotes.find((q) => q.id === selectedQuoteId) ??
    procurementDetail?.quotes[0];
  const qData = (activeQuote?.quote_data ?? {}) as Record<string, unknown>;
  const itemLabel =
    typeof qData.item === 'string' && qData.item.trim().length > 0
      ? `${typeof qData.quantity === 'number' ? `${qData.quantity} × ` : ''}${qData.item}`
      : procurementDetail?.procurement.description ?? 'Active procurement order';
  const lkrVal =
    typeof qData.total_lkr === 'string' || typeof qData.total_lkr === 'number'
      ? String(qData.total_lkr)
      : String(procurementDetail?.procurement.budget ?? '0.00');

  return (
    <>
      <PlainLanguageApprovalSummary
        itemSummary={itemLabel}
        supplierName={
          activeQuote
            ? `Supplier ${activeQuote.supplier_id.slice(0, 8)}`
            : 'Selected supplier'
        }
        simulatedLkrAmount={lkrVal}
        escrowTestAda="10.00"
        isSimulatedPreview={isMockSource}
      />

      <section aria-label="Purchase Approval">
        <ApprovalPanel
          procurementId={procurementDetail?.procurement.id ?? activeProcurementId}
          quotes={procurementDetail?.quotes}
          selectedQuoteBinding={
            procurementDetail?.quote_authenticity?.find((q) => q.quote_id === selectedQuoteId) ?? null
          }
          quoteId={selectedQuoteId}
          onSelectQuoteId={onSelectQuoteId}
          onEvaluatedActionId={onEvaluatedActionId}
          isMockSource={isMockSource}
          isLoading={isLoading}
        />
      </section>
    </>
  );
}
