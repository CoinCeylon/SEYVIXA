"use client";

import React, { useState } from "react";
import type { BusinessLanguage } from "./SecurityNotificationCenter";

export interface PlainLanguageApprovalProps {
  readonly itemSummary: string;
  readonly supplierName: string;
  readonly simulatedLkrAmount: string;
  readonly escrowTestAda: string;
  readonly isSimulatedPreview?: boolean;
  readonly initialLanguage?: BusinessLanguage;
}

const LABELS: Record<
  BusinessLanguage,
  {
    readonly heading: string;
    readonly what: string;
    readonly howMuch: string;
    readonly toWhom: string;
    readonly next: string;
    readonly nextBody: string;
    readonly disclaimer: string;
  }
> = {
  en: {
    heading: "Plain-Language Approval Summary",
    what: "What you are approving",
    howMuch: "How much (simulated budget vs. testnet escrow)",
    toWhom: "To whom",
    next: "What happens next",
    nextBody:
      "Signing confirms this exact order. Test ADA is locked in the buyer-controlled Preprod escrow until you confirm delivery and sign release.",
    disclaimer: "Simulated LKR budget — not real money · Cardano testnet — test ADA has no monetary value",
  },
  si: {
    heading: "සරල භාෂා අනුමැති සාරාංශය",
    what: "ඔබ අනුමත කරන්නේ කුමක්ද",
    howMuch: "කොපමණද (අනුකරණය කළ LKR අයවැය / පරීක්ෂණ ADA)",
    toWhom: "කාටද",
    next: "ඊළඟට සිදුවන්නේ කුමක්ද",
    nextBody:
      "අත්සන් කිරීමෙන් මෙම ඇණවුම තහවුරු වේ. ඔබ භාණ්ඩ ලැබීම තහවුරු කරන තෙක් පරීක්ෂණ ADA escrow ගිණුමේ රඳවා ගනී.",
    disclaimer: "Simulated LKR budget — not real money · Cardano testnet — test ADA has no monetary value",
  },
  ta: {
    heading: "எளிய மொழி ஒப்புதல் சுருக்கம்",
    what: "நீங்கள் அங்கீகரிப்பது என்ன",
    howMuch: "எவ்வளவு (உருவகப்படுத்தப்பட்ட LKR பட்ஜெட் / சோதனை ADA)",
    toWhom: "யாருக்கு",
    next: "அடுத்து என்ன நடக்கும்",
    nextBody:
      "கையொப்பமிடுவது இந்த ஆர்டரை உறுதிப்படுத்தும். பொருள் கிடைத்ததை நீங்கள் உறுதிப்படுத்தும் வரை சோதனை ADA எஸ்க்ரோவில் பாதுகாப்பாக இருக்கும்.",
    disclaimer: "Simulated LKR budget — not real money · Cardano testnet — test ADA has no monetary value",
  },
};

export default function PlainLanguageApprovalSummary({
  itemSummary,
  supplierName,
  simulatedLkrAmount,
  escrowTestAda,
  isSimulatedPreview = false,
  initialLanguage = "en",
}: PlainLanguageApprovalProps) {
  const [lang, setLang] = useState<BusinessLanguage>(initialLanguage);
  const t = LABELS[lang];

  return (
    <section
      aria-label="Plain-Language Approval Summary"
      className="rounded-2xl border border-purple-200 bg-white p-5 shadow-sm dark:border-purple-900/60 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t.heading}</h2>
          {isSimulatedPreview && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              SIMULATED — NOT EXECUTED
            </span>
          )}
        </div>
        <div role="group" aria-label="Summary language" className="inline-flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700">
          {(["en", "si", "ta"] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setLang(code)}
              aria-pressed={lang === code}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold uppercase focus:outline-none focus:ring-2 focus:ring-[#61308C] ${
                lang === code
                  ? "bg-[#61308C] text-white"
                  : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <dt className="text-xs font-semibold text-slate-600 dark:text-slate-400">{t.what}</dt>
          <dd className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">{itemSummary}</dd>
        </div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <dt className="text-xs font-semibold text-slate-600 dark:text-slate-400">{t.toWhom}</dt>
          <dd className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">{supplierName}</dd>
        </div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <dt className="text-xs font-semibold text-slate-600 dark:text-slate-400">{t.howMuch}</dt>
          <dd className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Simulated Budget: LKR {simulatedLkrAmount} · Testnet Escrow: {escrowTestAda} tADA (separate)
          </dd>
        </div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <dt className="text-xs font-semibold text-slate-600 dark:text-slate-400">{t.next}</dt>
          <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200">{t.nextBody}</dd>
        </div>
      </dl>

      <p className="mt-3 text-xs font-medium text-slate-600 dark:text-slate-400">{t.disclaimer}</p>
    </section>
  );
}
