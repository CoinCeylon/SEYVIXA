"use client";

import React, { useState } from "react";

export type BusinessLanguage = "en" | "si" | "ta";

export interface SecurityAlertEvent {
  readonly id: string;
  readonly decision: "DENY" | "APPROVAL_REQUIRED" | "ALLOW";
  readonly reason_code: string;
  readonly action_type: string;
  readonly created_at: string;
  /** Optional safe display label for the target (e.g. "payroll.csv" or "Supplier C"). Never raw secrets. */
  readonly safe_target?: string;
  /** Set when the denial came from an owner-configured budget limit (1C, env config). Never set by an LLM. */
  readonly limit_source?: "OWNER_CONFIGURED";
  readonly limit_kind?: "MONTHLY" | "PER_TRANSACTION";
}

const OWNER_LIMIT_ACTION = /^BUDGET_RESERVE:OWNER_CONFIGURED:(MONTHLY|PER_TRANSACTION)$/;

/**
 * Honest label for a denial that came from an owner-configured limit. Reads the explicit fields, or the gateway's
 * policy-event action (`BUDGET_RESERVE:OWNER_CONFIGURED:<kind>`) that the decision log already carries.
 */
export function ownerLimitLabel(event: SecurityAlertEvent): string | null {
  const fromAction = OWNER_LIMIT_ACTION.exec(event.action_type)?.[1];
  const kind = event.limit_source === "OWNER_CONFIGURED" ? event.limit_kind : fromAction;
  if (kind !== "MONTHLY" && kind !== "PER_TRANSACTION") return null;
  return `Limit set by owner configuration (${kind === "MONTHLY" ? "monthly" : "per transaction"})`;
}

const REASON_TRANSLATIONS: Record<
  string,
  Record<BusinessLanguage, { readonly title: string; readonly body: string; readonly severity: "high" | "medium" | "info" }>
> = {
  RESOURCE_OUT_OF_SCOPE: {
    en: {
      title: "Private file access blocked",
      body: "An AI assistant tried to open a restricted business file. SEYVIXA blocked it automatically — no data left your business.",
      severity: "high",
    },
    si: {
      title: "පෞද්ගලික ගොනුවකට ප්‍රවේශය අවහිර කරන ලදී",
      body: "AI සහායකයෙකු සීමිත ව්‍යාපාරික ගොනුවක් විවෘත කිරීමට උත්සාහ කළේය. SEYVIXA එය ස්වයංක්‍රීයව අවහිර කළේය — කිසිදු දත්තයක් පිටතට නොගියේය.",
      severity: "high",
    },
    ta: {
      title: "தனியார் கோப்பு அணுகல் தடுக்கப்பட்டது",
      body: "AI உதவியாளர் கட்டுப்படுத்தப்பட்ட வணிகக் கோப்பைத் திறக்க முயன்றது. SEYVIXA அதைத் தானாகத் தடுத்தது — எந்தத் தரவும் வெளியேறவில்லை.",
      severity: "high",
    },
  },
  BUDGET_EXCEEDED: {
    en: {
      title: "Spending limit protected",
      body: "A purchase request exceeded your approved simulated LKR budget limit and was stopped before any commitment.",
      severity: "high",
    },
    si: {
      title: "වියදම් සීමාව ආරක්ෂා කරන ලදී",
      body: "මිලදී ගැනීමේ ඉල්ලීම ඔබේ අනුමත LKR අයවැය සීමාව ඉක්මවා ගිය බැවින් නතර කරන ලදී.",
      severity: "high",
    },
    ta: {
      title: "செலவு வரம்பு பாதுகாக்கப்பட்டது",
      body: "கொள்முதல் கோரிக்கை உங்கள் அங்கீகரிக்கப்பட்ட LKR பட்ஜெட் வரம்பை மீறியதால் உடனடியாக நிறுத்தப்பட்டது.",
      severity: "high",
    },
  },
  PROMPT_INJECTION_DETECTED: {
    en: {
      title: "Suspicious instruction inside supplier quote blocked",
      body: "Hidden text inside a supplier document tried to trick the AI assistant. SEYVIXA flagged and stopped it.",
      severity: "high",
    },
    si: {
      title: "සැපයුම්කරුගේ උපුටා දැක්වීමක සැකසහිත උපදෙසක් අවහිර කළා",
      body: "සැපයුම්කරුගේ ලේඛනයක සැඟවුණු පෙළක් AI රැවටීමට උත්සාහ කළේය. SEYVIXA එය හඳුනාගෙන නතර කළේය.",
      severity: "high",
    },
    ta: {
      title: "சப்ளையர் மேற்கோளில் சந்தேகத்திற்கிடமான கட்டளை தடுக்கப்பட்டது",
      body: "சப்ளையர் ஆவணத்தில் மறைக்கப்பட்ட உரை AI-ஐ ஏமாற்ற முயன்றது. SEYVIXA அதைக் கண்டறிந்து நிறுத்தியது.",
      severity: "high",
    },
  },
  TX_MISMATCH: {
    en: {
      title: "Transaction did not match your signed approval",
      body: "The payment transaction differed from the exact purchase you approved and was refused for your safety.",
      severity: "high",
    },
    si: {
      title: "ගනුදෙනුව ඔබේ අනුමැතියට නොගැලපේ",
      body: "ගෙවීම් ගනුදෙනුව ඔබ අනුමත කළ මිලදී ගැනීමට වඩා වෙනස් වූ බැවින් ප්‍රතික්ෂේප කරන ලදී.",
      severity: "high",
    },
    ta: {
      title: "பரிவர்த்தனை உங்கள் ஒப்புதலுடன் பொருந்தவில்லை",
      body: "கட்டணப் பரிவர்த்தனை நீங்கள் அங்கீகரித்த கொள்முதலிலிருந்து வேறுபட்டதால் பாதுகாப்பிற்காக நிராகரிக்கப்பட்டது.",
      severity: "high",
    },
  },
  APPROVAL_REQUIRED: {
    en: {
      title: "Your approval is needed before proceeding",
      body: "The AI prepared a purchase proposal, but it cannot spend funds on its own. Please review and sign if you agree.",
      severity: "medium",
    },
    si: {
      title: "ඉදිරියට යාමට ඔබේ අනුමැතිය අවශ්‍යයි",
      body: "AI මිලදී ගැනීමේ යෝජනාවක් සූදානම් කළ නමුත් තනිවම මුදල් වියදම් කළ නොහැක. කරුණාකර පරීක්ෂා කර අනුමත කරන්න.",
      severity: "medium",
    },
    ta: {
      title: "தொடர உங்கள் ஒப்புதல் தேவை",
      body: "AI கொள்முதல் முன்மொழிவைத் தயாரித்தது, ஆனால் தானாகப் பணம் செலவிட முடியாது. சரிபார்த்து ஒப்புதல் அளிக்கவும்.",
      severity: "medium",
    },
  },
};

const DEFAULT_TRANSLATION: Record<
  BusinessLanguage,
  { readonly title: string; readonly body: string; readonly severity: "medium" }
> = {
  en: {
    title: "Policy safety check triggered",
    body: "SEYVIXA paused or blocked an automated action under your business security rules. No unauthorized payment occurred.",
    severity: "medium",
  },
  si: {
    title: "ආරක්ෂක පරීක්ෂාව ක්‍රියාත්මක විය",
    body: "ඔබේ ව්‍යාපාරික ආරක්ෂක නීති යටතේ ස්වයංක්‍රීය ක්‍රියාවක් නතර කරන ලදී. අනවසර ගෙවීමක් සිදු නොවීය.",
    severity: "medium",
  },
  ta: {
    title: "பாதுகாப்புச் சோதனை செயல்படுத்தப்பட்டது",
    body: "உங்கள் வணிகப் பாதுகாப்பு விதிகளின் கீழ் தானியங்கி செயல் நிறுத்தப்பட்டது. அங்கீகரிக்கப்படாத கட்டணம் எதுவும் நடைபெறவில்லை.",
    severity: "medium",
  },
};

export function translateSecurityEvent(
  event: SecurityAlertEvent,
  lang: BusinessLanguage,
): { readonly title: string; readonly body: string; readonly severity: "high" | "medium" | "info" } {
  const known = REASON_TRANSLATIONS[event.reason_code];
  if (known) return known[lang];
  return DEFAULT_TRANSLATION[lang];
}

export interface SecurityNotificationCenterProps {
  readonly events: readonly SecurityAlertEvent[];
  readonly initialLanguage?: BusinessLanguage;
}

export default function SecurityNotificationCenter({
  events,
  initialLanguage = "en",
}: SecurityNotificationCenterProps) {
  const [lang, setLang] = useState<BusinessLanguage>(initialLanguage);
  const alerts = events.filter((e) => e.decision === "DENY" || e.decision === "APPROVAL_REQUIRED");

  return (
    <section
      aria-label="Security Notification Center"
      aria-live="polite"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Security Notification Center
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Plain-language explanations of blocked or paused AI actions — zero internal secrets exposed.
          </p>
        </div>
        <div role="group" aria-label="Notification language" className="inline-flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700">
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

      {alerts.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">
          No blocked or pending security alerts for this procurement.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {alerts.map((ev) => {
            const msg = translateSecurityEvent(ev, lang);
            const badgeStyle =
              msg.severity === "high"
                ? "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100"
                : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100";
            return (
              <li key={ev.id} className={`rounded-xl border p-3.5 ${badgeStyle}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold">{msg.title}</span>
                  <span className="rounded-full bg-white/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800 dark:bg-slate-900/70 dark:text-slate-200">
                    {ev.decision}
                  </span>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed">{msg.body}</p>
                {ev.safe_target && (
                  <p className="mt-1 text-xs opacity-80">Target: {ev.safe_target}</p>
                )}
                {ownerLimitLabel(ev) && (
                  <p className="mt-1 text-xs opacity-80">{ownerLimitLabel(ev)}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
