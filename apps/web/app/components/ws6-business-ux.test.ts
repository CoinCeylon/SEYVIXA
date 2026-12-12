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
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".") && context.parentURL) {
        for (const ext of [".ts", ".tsx"]) {
          const url = new URL(specifier + ext, context.parentURL);
          if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
        }
      }
      throw error;
    }
  },
  load(url, context, next) {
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

const { default: SecurityNotificationCenter, translateSecurityEvent } = await import("./SecurityNotificationCenter.tsx");
const { default: PlainLanguageApprovalSummary } = await import("./PlainLanguageApprovalSummary.tsx");

describe("WS6 — Business-User Experience Components", () => {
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

  it("page-level route wiring: /trust renders PlainLanguageApprovalSummary without altering ApprovalPanel approve/reject props, and /security/events renders SecurityNotificationCenter", () => {
    const trustPageSrc = readFileSync(
      fileURLToPath(new URL("../trust/page.tsx", import.meta.url)),
      "utf8",
    );
    const eventsPageSrc = readFileSync(
      fileURLToPath(new URL("../security/events/page.tsx", import.meta.url)),
      "utf8",
    );
    const summarySrc = readFileSync(
      fileURLToPath(new URL("./PlainLanguageApprovalSummary.tsx", import.meta.url)),
      "utf8",
    );

    // 1. Both routes import and render the WS6 components
    assert.match(trustPageSrc, /import PlainLanguageApprovalSummary from '\.\.\/components\/PlainLanguageApprovalSummary'/);
    assert.match(trustPageSrc, /<PlainLanguageApprovalSummary\b/);
    assert.match(eventsPageSrc, /import SecurityNotificationCenter from '\.\.\/\.\/components\/SecurityNotificationCenter'|import SecurityNotificationCenter from '\.\.\/\.\.\/components\/SecurityNotificationCenter'/);
    assert.match(eventsPageSrc, /<SecurityNotificationCenter\b/);

    // 2. ApprovalPanel in /trust retains all approve/reject & evaluation wiring untouched
    assert.match(trustPageSrc, /<ApprovalPanel[\s\S]*onSelectQuoteId=\{setSelectedQuoteId\}[\s\S]*onEvaluatedActionId=\{setEvaluatedActionId\}/);

    // 3. PlainLanguageApprovalSummary is strictly read-only display: zero fetch/API calls, zero approval/reject/execute mutations
    assert.doesNotMatch(summarySrc, /\bfetch\s*\(|\/api\/approvals|\/api\/actions\/execute|signMessage|signTransaction/);
  });
});
