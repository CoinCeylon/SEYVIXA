// Independent security tests for Phase B: SSRF, DNS pinning, redirect validation,
// 256 KiB / 2 MiB streaming caps, magic-byte validation, and Serper search adapter.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createSerperSearchClient, sanitizeSearchQuery } from "./serper-search.ts";
import {
  createPinnedDnsLookup,
  isBlockedIpAddress,
  safeFetchPublicUrl,
  SourceXSecurityError,
  validateAndResolvePublicUrl,
  verifyMagicBytes,
} from "./sourcex-security.ts";

describe("Phase B — SourceX SSRF, DNS-Pinning, Redirect, Byte-Cap & Magic-Byte Security", () => {
  it("blocks private, loopback, link-local, metadata, CGNAT, and IPv6 reserved addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.5",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fe80::1",
      "fc00::1",
      "::ffff:127.0.0.1",
    ]) {
      assert.equal(isBlockedIpAddress(ip), true, `Expected ${ip} to be blocked`);
    }
    assert.equal(isBlockedIpAddress("93.184.216.34"), false);
    assert.equal(isBlockedIpAddress("2606:2800:220:1:248:1893:25c8:1946"), false);
  });

  it("rejects non-HTTPS schemes, credentials in URL, localhost, and DNS resolving to private IP", async () => {
    await assert.rejects(
      () => validateAndResolvePublicUrl("http://example.com/quote"),
      (e: unknown) => e instanceof SourceXSecurityError && e.code === "UNSUPPORTED_SCHEME"
    );
    await assert.rejects(
      () => validateAndResolvePublicUrl("file:///etc/passwd"),
      (e: unknown) => e instanceof SourceXSecurityError && e.code === "UNSUPPORTED_SCHEME"
    );
    await assert.rejects(
      () => validateAndResolvePublicUrl("https://user:pass@example.com/"),
      (e: unknown) => e instanceof SourceXSecurityError && e.code === "CREDENTIALS_IN_URL"
    );
    await assert.rejects(
      () =>
        validateAndResolvePublicUrl("https://rebind.attacker.test/quote", async () => [
          { address: "169.254.169.254", family: 4 },
        ]),
      (e: unknown) => e instanceof SourceXSecurityError && e.code === "BLOCKED_PRIVATE_IP"
    );
  });

  it("blocks redirect-based SSRF to 127.0.0.1 and enforces 256 KiB text cap", async () => {
    const publicDns = async (host: string) =>
      host === "supplier.example"
        ? [{ address: "93.184.216.34", family: 4 }]
        : [{ address: "127.0.0.1", family: 4 }];

    await assert.rejects(
      () =>
        safeFetchPublicUrl("https://supplier.example/offer", {
          dnsLookup: publicDns,
          fetchFn: async () =>
            new Response(null, {
              status: 302,
              headers: { location: "https://internal.example/admin" },
            }),
        }),
      (e: unknown) => e instanceof SourceXSecurityError && e.code === "BLOCKED_PRIVATE_IP"
    );

    const bigText = "x".repeat(260 * 1024);
    await assert.rejects(
      () =>
        safeFetchPublicUrl("https://supplier.example/huge.html", {
          dnsLookup: publicDns,
          fetchFn: async () =>
            new Response(bigText, { status: 200, headers: { "content-type": "text/html" } }),
        }),
      (e: unknown) => e instanceof SourceXSecurityError && e.code === "PAYLOAD_TOO_LARGE"
    );
  });

  it("enforces magic-byte verification on PDF/PNG and rejects disguised executables", async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    assert.equal(verifyMagicBytes(pdfBytes, "application/pdf"), true);
    assert.equal(verifyMagicBytes(new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]), "application/pdf"), false);

    const publicDns = async () => [{ address: "93.184.216.34", family: 4 }];
    await assert.rejects(
      () =>
        safeFetchPublicUrl("https://supplier.example/fake.pdf", {
          dnsLookup: publicDns,
          fetchFn: async () =>
            new Response("<html>not a pdf</html>", {
              status: 200,
              headers: { "content-type": "application/pdf" },
            }),
        }),
      (e: unknown) => e instanceof SourceXSecurityError && e.code === "MAGIC_BYTE_MISMATCH"
    );
  });

  it("sanitizes confidential search terms, enforces Serper cost limit, and caches with real timestamp", async () => {
    const cleaned = sanitizeSearchQuery("hotel guest kits payroll.csv sva_secret123 confidential");
    assert.equal(cleaned.includes("payroll.csv"), false);
    assert.equal(cleaned.includes("sva_secret123"), false);

    let fetchCount = 0;
    const serper = createSerperSearchClient({
      apiKey: "serper_test_key_with_at_least_16_chars",
      maxQueries: 1,
      fetchFn: async (_url, init) => {
        fetchCount += 1;
        assert.equal((init?.headers as Record<string, string>)["X-API-KEY"], "serper_test_key_with_at_least_16_chars");
        return new Response(
          JSON.stringify({
            organic: [
              { title: "Lanka Eco Amenities", link: "https://lankaeco.example/kits", snippet: "100 eco guest kits LKR 680 each", position: 1 },
              { title: "Insecure HTTP", link: "http://insecure.example/kits", snippet: "ignored http", position: 2 },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      },
    });

    const first = await serper.search({ query: "eco hotel guest kits Sri Lanka" });
    assert.equal(first.cached, false);
    assert.equal(first.results.length, 1); // HTTP link filtered out!
    assert.equal(first.results[0]?.link, "https://lankaeco.example/kits");

    const second = await serper.search({ query: "eco hotel guest kits Sri Lanka" });
    assert.equal(second.cached, true);
    assert.equal(fetchCount, 1);

    await assert.rejects(
      () => serper.search({ query: "another supplier query exceeding cost cap" }),
      /SERPER_COST_LIMIT_EXCEEDED/
    );
  });

  it("pins DNS lookup callback strictly to the pre-validated public IP (anti-DNS-rebinding)", async () => {
    const pinned = createPinnedDnsLookup("93.184.216.34", 4);
    const single = await new Promise<{ address: string; family: number }>((resolve, reject) => {
      pinned("rebind.attacker.test", {}, (err, addr, fam) => {
        if (err) reject(err);
        else resolve({ address: String(addr), family: fam ?? 0 });
      });
    });
    assert.equal(single.address, "93.184.216.34");
    assert.equal(single.family, 4);

    const all = await new Promise<unknown>((resolve, reject) => {
      pinned("rebind.attacker.test", { all: true }, (err, addrs) => {
        if (err) reject(err);
        else resolve(addrs);
      });
    });
    assert.deepEqual(all, [{ address: "93.184.216.34", family: 4 }]);
  });
});
