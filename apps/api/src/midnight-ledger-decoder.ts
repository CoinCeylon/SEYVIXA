// Loads the compiled Midnight Compact eligibility contract (`ledger()`) and `@midnight-ntwrk/compact-runtime`
// (`ContractState.deserialize`) to decode opaque Preview indexer contract state hex into exact named fields.
// Fails gracefully (returns undefined) if compiled artifacts or compact-runtime are unavailable in a given runtime.
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { EligibilityLedgerDecoder } from "./midnight-ledger-state.ts";

type CompiledContractModule = {
  ledger: (state: unknown) => {
    allowlisted_issuer_ref: Uint8Array;
    last_verified_supplier: Uint8Array;
    last_challenge_nonce: Uint8Array;
  };
};

type CompactRuntimeModule = {
  ContractState: {
    deserialize: (bytes: Uint8Array) => { data: unknown };
  };
};

export async function loadCompiledMidnightLedgerDecoder(): Promise<EligibilityLedgerDecoder | undefined> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const contractDir = path.resolve(here, "..", "..", "..", "contracts", "midnight", "eligibility");
  const contractJs = path.join(contractDir, "managed", "contract", "index.js");
  const contractPkg = path.join(contractDir, "package.json");
  if (!existsSync(contractJs) || !existsSync(contractPkg)) {
    return undefined;
  }

  try {
    const contractMod = (await import(pathToFileURL(contractJs).href)) as CompiledContractModule;
    const req = createRequire(contractPkg);
    const compactRuntime = req("@midnight-ntwrk/compact-runtime") as CompactRuntimeModule;
    if (typeof contractMod.ledger !== "function" || typeof compactRuntime.ContractState?.deserialize !== "function") {
      return undefined;
    }

    return (serializedStateHex: string) => {
      const clean = serializedStateHex.trim().replace(/^0x/i, "");
      if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) {
        throw new Error("Invalid hex-encoded Midnight ContractState.");
      }
      const bytes = Uint8Array.from(Buffer.from(clean, "hex"));
      const contractState = compactRuntime.ContractState.deserialize(bytes);
      const decoded = contractMod.ledger(contractState.data);
      return {
        allowlisted_issuer_ref: Buffer.from(decoded.allowlisted_issuer_ref).toString("hex").toLowerCase(),
        last_verified_supplier: Buffer.from(decoded.last_verified_supplier).toString("hex").toLowerCase(),
        last_challenge_nonce: Buffer.from(decoded.last_challenge_nonce).toString("hex").toLowerCase(),
      };
    };
  } catch (err) {
    console.warn(
      "[seyvixa] Compiled Midnight ledger decoder unavailable (falling back to Level 2 unless provided):",
      err instanceof Error ? err.message : String(err),
    );
    return undefined;
  }
}
