// Guard (D76, Blueprint 6.5 and Section 7): the runner's prototype decision functions have no
// production caller. They record a decision without a wallet signature, so they must never be
// wired to a route or to another module until the signed gateway approval is bound to them.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const srcDir = dirname(fileURLToPath(import.meta.url));

test("decideAgentExecutionSession and cancelAgentExecutionSession have no production caller", () => {
  const offenders: string[] = [];
  for (const name of readdirSync(srcDir)) {
    if (!name.endsWith(".ts") || name.endsWith(".test.ts") || name === "agent-runner.ts") continue;
    const text = readFileSync(join(srcDir, name), "utf8");
    if (/decideAgentExecutionSession|cancelAgentExecutionSession/.test(text)) offenders.push(name);
  }
  assert.deepEqual(offenders, []);
});
