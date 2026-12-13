// Workstream 6 — Business-User Experience (EN/SI/TA, Accessibility, Honesty Labels) Tests
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { registerHooks, createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const swc = require("next/dist/build/swc");
await swc.loadBindings();
const VIRTUAL_NEXT_NAV = new URL("./__virtual_next_navigation.mjs", import.meta.url).href;
const VIRTUAL_NEXT_LINK = new URL("./__virtual_next_link.mjs", import.meta.url).href;
const VIRTUAL_PROC_CTX = new URL("./__virtual_procurement_context.mjs", import.meta.url).href;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "next/navigation") return { url: VIRTUAL_NEXT_NAV, shortCircuit: true };
    if (specifier === "next/link") return { url: VIRTUAL_NEXT_LINK, shortCircuit: true };
    if (specifier.endsWith("lib/procurement-context")) {
      return { url: VIRTUAL_PROC_CTX, shortCircuit: true };
    }
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".") && context.parentURL) {
        for (const ext of [".ts", ".tsx", "/index.ts", "/index.tsx"]) {
          const url = new URL(specifier + ext, context.parentURL);
          if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
        }
      }
      throw error;
    }
  },
  load(url, context, next) {
    if (url === VIRTUAL_NEXT_NAV) {
      return {
        format: "module",
        source: `export function useSearchParams() { return new URLSearchParams(); }
export function usePathname() { return "/trust"; }
export function useRouter() { return { push() {}, replace() {}, refresh() {} }; }`,
        shortCircuit: true,
      };
    }
    if (url === VIRTUAL_NEXT_LINK) {
      return {
        format: "module",
        source: `import React from "react";
export default function Link({ href, children, ...rest }) {
  return React.createElement("a", { href: String(href), ...rest }, children);
}`,
        shortCircuit: true,
      };
    }
    if (url === VIRTUAL_PROC_CTX) {
      return {
        format: "module",
        source: `export const DEFAULT_PROCUREMENT_ID = "40000000-0000-4000-8000-000000000001";
export function useActiveProcurement() {
  return {
    procurementId: DEFAULT_PROCUREMENT_ID,
    setProcurementId() {},
    clearProcurement() {},
    detail: {
      procurement: { id: DEFAULT_PROCUREMENT_ID, description: "100 Guest Amenity Kits", budget: "100000.00", status: "OPEN" },
      quotes: [],
      decision_log: [
        {
          id: "ev-live-1",
          decision: "DENY",
          reason_code: "RESOURCE_OUT_OF_SCOPE",
          action: "FILE_READ",
          resource: "payroll.csv",
          created_at: "2026-12-11T10:00:00.000Z",
          agent_id: "agent-1",
        },
      ],
      agents: [],
    },
    source: "mock",
    loading: false,
    error: null,
    signedOut: false,
    refresh() {},
  };
}`,
        shortCircuit: true,
      };
    }
    if (url.endsWith(".json")) {
      return {
        format: "module",
        source: `export default ${readFileSync(fileURLToPath(url), "utf8")};`,
        shortCircuit: true,
      };
    }
    if (url.endsWith(".tsx")) {
      return {
        format: "module",
        source: swc.transformSync(readFileSync(fileURLToPath(url), "utf8"), {
          filename: fileURLToPath(url),
          jsc: { target: "es2022", parser: { syntax: "typescript", tsx: true }, transform: { react: { runtime: "automatic" } } },
          module: { type: "es6" },
        }).code,
        shortCircuit: true,
      };
    }
    return next(url, context);
  },
});

const { default: SecurityNotificationCenter, translateSecurityEvent, ownerLimitLabel } = await import("./SecurityNotificationCenter.tsx");
const { default: PlainLanguageApprovalSummary } = await import("./PlainLanguageApprovalSummary.tsx");
const { default: TrustApprovalSection } = await import("./TrustApprovalSection.tsx");
const { default: SecurityEventsPage } = await import("../security/events/page.tsx");
const { default: TrustPage } = await import("../trust/page.tsx");

describe("WS6 — Business-User Experience Components", () => {
  it("labels a denial caused by an owner-configured budget limit, and only that (1C, OWNER_CONFIGURED)", () => {
    const base = { id: "ev-l", decision: "DENY" as const, reason_code: "BUDGET_EXCEEDED", created_at: "2026-12-12T10:00:00.000Z" };
    const monthly = { ...base, action_type: "BUDGET_RESERVE:OWNER_CONFIGURED:MONTHLY" };
    const perTx = { ...base, action_type: "BUDGET_RESERVE", limit_source: "OWNER_CONFIGURED" as const, limit_kind: "PER_TRANSACTION" as const };
    const plain = { ...base, action_type: "BUDGET_RESERVE" };
    assert.equal(ownerLimitLabel(monthly), "Limit set by owner configuration (monthly)");
    assert.equal(ownerLimitLabel(perTx), "Limit set by owner configuration (per transaction)");
    assert.equal(ownerLimitLabel(plain), null);
    assert.equal(ownerLimitLabel({ ...base, action_type: "BUDGET_RESERVE:OWNER_CONFIGURED:BOGUS" }), null);
    const html = renderToStaticMarkup(React.createElement(SecurityNotificationCenter, { events: [monthly, plain] }));
    assert.equal((html.match(/Limit set by owner configuration/g) ?? []).length, 1);
    assert.match(html, /Limit set by owner configuration \(monthly\)/);
  });

  it("renders SecurityNotificationCenter in EN, SI, and TA with accessible landmarks and zero raw internals", () => {
    const events = [
      {
        id: "ev-1",
        decision: "DENY" as const,
        reason_code: "RESOURCE_OUT_OF_SCOPE",
        action_type: "FILE_READ",
        created_at: "2026-12-11T10:00:00.000Z",
        safe_target: "payroll.csv",
      },
      {
        id: "ev-2",
        decision: "APPROVAL_REQUIRED" as const,
        reason_code: "APPROVAL_REQUIRED",
        action_type: "ESCROW_LOCK",
        created_at: "2026-12-11T10:01:00.000Z",
      },
    ];

    for (const lang of ["en", "si", "ta"] as const) {
      const html = renderToStaticMarkup(
        React.createElement(SecurityNotificationCenter, { events, initialLanguage: lang }),
      );
      assert.match(html, /aria-label="Security Notification Center"/);
      assert.match(html, /aria-live="polite"/);
      assert.doesNotMatch(html, /sva_|SELECT |stack|PRIVATE_KEY/i);
      const translated = translateSecurityEvent(events[0]!, lang);
      assert.ok(translated.title.length > 5);
      assert.ok(html.includes(translated.title));
    }
  });

  it("renders PlainLanguageApprovalSummary with 4 clear fields, SIMULATED badge, and zero LKR-to-ADA conversion claims", () => {
    const html = renderToStaticMarkup(
      React.createElement(PlainLanguageApprovalSummary, {
        itemSummary: "100 Guest Amenity Kits",
        supplierName: "Supplier A",
        simulatedLkrAmount: "70,000.00",
        escrowTestAda: "10.00",
        isSimulatedPreview: true,
        initialLanguage: "en",
      }),
    );
    assert.match(html, /What you are approving/);
    assert.match(html, /To whom/);
    assert.match(html, /What happens next/);
    assert.match(html, /SIMULATED — NOT EXECUTED/);
    assert.match(html, /Simulated LKR budget — not real money/);
    assert.match(html, /test ADA has no monetary value/);
    assert.doesNotMatch(html, /1 ADA =|exchange rate|converted to ADA/i);
  });

  it("page-level SSR render: /security/events renders SecurityNotificationCenter and /trust renders TrustApprovalSection with PlainLanguageApprovalSummary + ApprovalPanel intact", () => {
    // 1. Render actual SecurityEventsPage component (apps/web/app/security/events/page.tsx)
    const eventsHtml = renderToStaticMarkup(React.createElement(SecurityEventsPage));
    assert.match(eventsHtml, /Security Events/);
    assert.match(eventsHtml, /aria-label="Security Notification Center"/);
    assert.match(eventsHtml, /payroll\.csv/);

    // 2. Render actual TrustPage component (apps/web/app/trust/page.tsx)
    const trustPageHtml = renderToStaticMarkup(React.createElement(TrustPage));
    assert.match(trustPageHtml, /Purchase Approval|Trust Center/);

    // 3. Render TrustApprovalSection (used directly by TrustPage) with real procurement detail
    const quoteId = "7306a84d-96b5-4e60-a7ed-414f112f4b78";
    const fixtureDetail = {
      procurement: {
        id: "40000000-0000-4000-8000-000000000001",
        owner_id: "10000000-0000-4000-8000-000000000001",
        description: "100 Guest Amenity Kits",
        budget: "100000.00",
        status: "OPEN",
        created_at: "2026-12-11T10:00:00.000Z",
      },
      quotes: [
        {
          id: quoteId,
          procurement_id: "40000000-0000-4000-8000-000000000001",
          supplier_id: "50000000-0000-4000-8000-00000000000a",
          amount: "70000.00",
          quote_data: { item: "Guest Amenity Kits", quantity: 100, total_lkr: "70000.00" },
        },
      ],
      budget: {
        procurement_id: "40000000-0000-4000-8000-000000000001",
        total_budget_lkr: "100000.00",
        reserved_lkr: "0.00",
        committed_lkr: "0.00",
        remaining_lkr: "100000.00",
        reservations: [],
      },
      permissions: [],
      decision_log: [],
      actions: [],
      settlements: [],
      receipt_id: null,
    } as Parameters<typeof TrustApprovalSection>[0]["procurementDetail"];

    const approvalHtml = renderToStaticMarkup(
      React.createElement(TrustApprovalSection, {
        procurementDetail: fixtureDetail,
        activeProcurementId: "40000000-0000-4000-8000-000000000001",
        selectedQuoteId: quoteId,
        onSelectQuoteId: () => undefined,
        onEvaluatedActionId: () => undefined,
        isMockSource: true,
        isLoading: false,
      }),
    );
    assert.match(approvalHtml, /What you are approving/);
    assert.match(approvalHtml, /100 × Guest Amenity Kits/);
    assert.match(approvalHtml, /Simulated LKR budget — not real money/);
    assert.match(approvalHtml, /aria-label="Purchase Approval"/);
    assert.match(approvalHtml, /Evaluate ESCROW_LOCK from Quote|Sign &amp; Submit Approval/);

    // 4. PlainLanguageApprovalSummary remains strictly read-only display: zero fetch/API/signing calls
    const summarySrc = readFileSync(
      fileURLToPath(new URL("./PlainLanguageApprovalSummary.tsx", import.meta.url)),
      "utf8",
    );
    assert.doesNotMatch(summarySrc, /\bfetch\s*\(|\/api\/approvals|\/api\/actions\/execute|signMessage|signTransaction/);
  });
});
