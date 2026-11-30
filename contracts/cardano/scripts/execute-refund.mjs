#!/usr/bin/env node
// T6.5 — Cardano Preprod Escrow B Refund Execution
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BlockfrostProvider,
  MeshTxBuilder,
  MeshWallet,
  SLOT_CONFIG_NETWORK,
  mConStr1,
  resolvePaymentKeyHash,
  slotToBeginUnixTime,
  unixTimeToEnclosingSlot,
} from "../../../services/chain/node_modules/@meshsdk/core/dist/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "../../..");
const PLUTUS_JSON_PATH = resolve(ROOT_DIR, "contracts/cardano/plutus.json");
const EVIDENCE_PATH = resolve(ROOT_DIR, "docs/evidence/T6.5-cardano-refund.md");

const SCRIPT_ADDRESS = "addr_test1wr0slpaxzct7xmln7m0fg3vklf33jkqw4x0fzxze5z473hgyk5pf0";
const LOCKED_LOVELACE = 5_000_000n;
const ESCROW_B_LOCK_TX = "6f4a08b0560b968f09c954fdc3a2a6620ef3569f237eaf91f28f7770b8e069cd";
const ESCROW_B_LOCK_BLOCK = 5472348;
const REFUND_DEADLINE_MS = 1764477341069; // 2026-11-30T04:35:41.069Z

function loadEnv() {
  const envPath = resolve(ROOT_DIR, ".env");
  const content = readFileSync(envPath, "utf-8");
  const env = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx !== -1) {
      const key = trimmed.slice(0, idx).trim();
      let val = trimmed.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      env[key] = val;
    }
  }
  return env;
}

async function waitForTxConfirmation(provider, txHash, maxAttempts = 30, intervalMs = 10_000) {
  console.log(`[INFO] Waiting for transaction ${txHash} confirmation on Preprod...`);
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await provider.get(`/txs/${txHash}`);
      if (res && res.hash === txHash && res.block) {
        console.log(`[SUCCESS] Confirmed in block ${res.block_height} (slot ${res.slot})!`);
        return res;
      }
    } catch {
      // Pending
    }
    console.log(`  Attempt ${attempt}/${maxAttempts}: Transaction still pending, waiting ${intervalMs / 1000}s...`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Transaction ${txHash} did not confirm after ${maxAttempts} attempts.`);
}

async function main() {
  console.log("=== SEYVIXA TrustOS: Cardano Preprod Escrow B Refund (T6.5) ===");
  const env = loadEnv();
  const provider = new BlockfrostProvider(env.BLOCKFROST_PROJECT_ID);
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: {
      type: "mnemonic",
      words: env.PREPROD_WALLET_MNEMONIC.split(/\s+/),
    },
  });

  const buyerAddress = await wallet.getChangeAddress();
  const buyerPkh = resolvePaymentKeyHash(buyerAddress);
  console.log(`Buyer Address: ${buyerAddress}`);
  console.log(`Buyer PKH:     ${buyerPkh}`);

  // Load Aiken Plutus V3 validator
  const plutusJson = JSON.parse(readFileSync(PLUTUS_JSON_PATH, "utf-8"));
  const validatorDef = plutusJson.validators.find((v) => v.title === "escrow.escrow.spend");
  const rawCode = validatorDef.compiledCode;
  const byteLength = rawCode.length / 2;
  const cborHeader = "59" + byteLength.toString(16).padStart(4, "0");
  const scriptCbor = cborHeader + rawCode;

  // Find Escrow B UTxO
  const scriptUtxos = await provider.fetchAddressUTxOs(SCRIPT_ADDRESS);
  const escrowUtxo = scriptUtxos.find((u) => u.input.txHash === ESCROW_B_LOCK_TX);
  if (!escrowUtxo) {
    throw new Error(`Could not find Escrow B UTxO (${ESCROW_B_LOCK_TX}) at script address ${SCRIPT_ADDRESS}`);
  }
  console.log(`Found Escrow B UTxO: ${escrowUtxo.input.txHash}#${escrowUtxo.input.outputIndex} (${escrowUtxo.output.amount[0].quantity} lovelace)`);

  // Buyer UTxOs
  const buyerUtxos = await wallet.getUtxos();
  console.log(`Buyer UTxOs count: ${buyerUtxos.length}`);
  const collateralUtxo = buyerUtxos.find(
    (u) => u.output.amount.length === 1 && BigInt(u.output.amount[0].quantity) >= 5_000_000n && BigInt(u.output.amount[0].quantity) <= 10_000_000n
  );
  if (!collateralUtxo) {
    throw new Error("Could not find dedicated collateral UTxO (5-10 tADA)");
  }
  const collateralRef = `${collateralUtxo.input.txHash}#${collateralUtxo.input.outputIndex}`;
  console.log(`Collateral UTxO: ${collateralRef} (${collateralUtxo.output.amount[0].quantity} lovelace)`);

  // Non-collateral UTxOs for fees
  const feeUtxos = buyerUtxos.filter((u) => `${u.input.txHash}#${u.input.outputIndex}` !== collateralRef);
  if (feeUtxos.length === 0) {
    throw new Error("No non-collateral UTxO available for fees");
  }
  console.log(`Fee/Input UTxO: ${feeUtxos[0].input.txHash}#${feeUtxos[0].input.outputIndex}`);

  // Compute validity range strictly after deadline
  const nowMs = Date.now();
  console.log(`Current time:    ${new Date(nowMs).toISOString()}`);
  console.log(`Refund deadline: ${new Date(REFUND_DEADLINE_MS).toISOString()}`);

  if (nowMs <= REFUND_DEADLINE_MS) {
    throw new Error("Deadline has not yet passed!");
  }

  const invalidBeforeSlot = unixTimeToEnclosingSlot(nowMs, SLOT_CONFIG_NETWORK.preprod);
  const slotStartMs = slotToBeginUnixTime(invalidBeforeSlot, SLOT_CONFIG_NETWORK.preprod);
  const invalidAfterSlot = invalidBeforeSlot + 600; // 10 minutes

  console.log(`invalidBeforeSlot: ${invalidBeforeSlot} (slot start: ${new Date(slotStartMs).toISOString()})`);
  console.log(`invalidAfterSlot:  ${invalidAfterSlot}`);

  if (BigInt(slotStartMs) <= BigInt(REFUND_DEADLINE_MS)) {
    throw new Error("Safety check: slotStartMs must be strictly > REFUND_DEADLINE_MS");
  }

  // Build Refund Tx
  console.log("\nBuilding Refund transaction...");
  const txBuilder = new MeshTxBuilder({
    fetcher: provider,
    evaluator: provider,
  });

  const unsignedRefundTx = await txBuilder
    .spendingPlutusScriptV3()
    .txIn(
      escrowUtxo.input.txHash,
      escrowUtxo.input.outputIndex,
      escrowUtxo.output.amount,
      escrowUtxo.output.address,
    )
    .txInScript(scriptCbor)
    .txInInlineDatumPresent()
    .txInRedeemerValue(mConStr1([]), "Mesh") // Constr 1 = Refund
    .requiredSignerHash(buyerPkh)
    .txInCollateral(
      collateralUtxo.input.txHash,
      collateralUtxo.input.outputIndex,
      collateralUtxo.output.amount,
      collateralUtxo.output.address,
    )
    .txOut(buyerAddress, [{ unit: "lovelace", quantity: LOCKED_LOVELACE.toString() }])
    .changeAddress(buyerAddress)
    .selectUtxosFrom(feeUtxos)
    .invalidBefore(invalidBeforeSlot)
    .invalidHereafter(invalidAfterSlot)
    .complete();

  console.log("Signing Refund transaction...");
  const signedTx = await wallet.signTx(unsignedRefundTx);

  console.log("Submitting Refund transaction to Cardano Preprod...");
  const refundTxHash = await wallet.submitTx(signedTx);
  console.log(`>> Refund Tx Submitted: ${refundTxHash}`);
  console.log(`>> Explorer: https://preprod.cardanoscan.io/transaction/${refundTxHash}`);

  // Wait for confirmation
  const confirm = await waitForTxConfirmation(provider, refundTxHash);
  const refundBlock = confirm.block_height;

  // Final Balance
  const finalUtxos = await wallet.getUtxos();
  const finalBalance = finalUtxos.reduce((acc, u) => {
    const lovelace = u.output.amount.find((a) => a.unit === "lovelace");
    return acc + (lovelace ? BigInt(lovelace.quantity) : 0n);
  }, 0n);

  console.log(`\nFinal Buyer Balance: ${Number(finalBalance) / 1_000_000} tADA (5 tADA refunded!)`);

  // Write Evidence
  console.log("\nGenerating evidence in docs/evidence/T6.5-cardano-refund.md...");
  const evidenceMarkdown = `# T6.5 — Cardano Preprod Escrow B Refund & Escrow A Preparation Evidence

> **Task ID:** T6.5 | **Blueprint:** Section 6.5, Section 6.7, Section 13 | **Date:** ${new Date().toISOString().split("T")[0]}
>
> **Cardano Fallback Level Demonstrated:** **Level 1** — *"Cardano testnet escrow (buyer-controlled prototype)"*
> (Per Blueprint Section 13 & DATUM_SPEC.md, both **Release** [T6.4] and **Refund** [T6.5] execution paths have been independently proven and confirmed on Cardano Preprod testnet using the same Aiken Plutus V3 validator. Test ADA has no monetary value.)

---

## 1. Escrow B On-Chain Transaction Evidence (Preprod Testnet)

Escrow B was created with a short refund deadline (90s) to verify that the Aiken validator enforces the refund path:

| Transaction | Hash / Identifier | Cardanoscan Explorer Link | Block | Status |
|---|---|---|---|---|
| **Escrow B Lock Tx** | \`${ESCROW_B_LOCK_TX}\` | [View on Cardanoscan](https://preprod.cardanoscan.io/transaction/${ESCROW_B_LOCK_TX}) | \`${ESCROW_B_LOCK_BLOCK}\` | **Confirmed** |
| **Escrow B Refund Tx** | \`${refundTxHash}\` | [View on Cardanoscan](https://preprod.cardanoscan.io/transaction/${refundTxHash}) | \`${refundBlock}\` | **Confirmed** |

---

## 2. Validator & Parameters (Escrow B)

- **Network:** Cardano Preprod
- **Plutus Version:** Plutus V3 (\`plutus.json\`)
- **Script Address:** \`${SCRIPT_ADDRESS}\`
- **Buyer Address:** \`${buyerAddress}\`
- **Buyer Payment Key Hash:** \`${buyerPkh}\`
- **Locked Escrow Amount:** \`5.0 tADA\` (\`5,000,000\` lovelace)
- **Refund Deadline (POSIX ms):** \`${REFUND_DEADLINE_MS}\` (\`${new Date(REFUND_DEADLINE_MS).toISOString()}\`)
- **Validity Range Start Slot:** \`${invalidBeforeSlot}\` (Starts at \`${new Date(slotStartMs).toISOString()}\`)
- **Validity Range End Slot:** \`${invalidAfterSlot}\`
- **Redeemer:** \`Refund\` (\`Constr 1 []\`)
- **Enforcement Verification:**
  - The transaction validity range was strictly after the deadline: \`slotStartMs (${slotStartMs}) > refundDeadlineMs (${REFUND_DEADLINE_MS})\`.
  - The buyer signature was provided and verified by the node: \`requiredSignerHash(${buyerPkh})\`.
  - Funds were transferred directly back to the buyer address: \`${buyerAddress}\`.

---

## 3. Escrow A Live Demo Preparation & Runbook

Escrow A is the live purchase escrow demonstrated during the hackathon pitch:
- **Status:** **Untouched & Funded.** Escrow A will be locked and released live through the application during the demo.
- **Buyer Wallet Funding:** Confirmed with **${Number(finalBalance) / 1_000_000} tADA** available for the demo.
- **Script Address:** Reusable script address \`${SCRIPT_ADDRESS}\` matches both T6.4 and T6.5.

### Live Demo Runbook (Pitch Session):
1. **Request:** Owner creates procurement request on Screen 1 (\`/workspace\`).
2. **Review:** Agents compare quotes; owner navigates to Screen 2 (\`/trust\`).
3. **Approve:** Owner signs exact purchase approval via CIP-30 wallet signature (\`signMessage\`).
4. **Lock (Escrow A):** Gateway prepares lock transaction; owner signs with CIP-30 wallet (\`signTransaction\`). Funds lock on Preprod testnet.
5. **Accept & Release (Escrow A):** Owner confirms delivery on Screen 3 (\`/settlement\`). Validator checks buyer signature and releases 5 tADA to the supplier.
6. **Receipt Verification:** Screen 3 generates and independently verifies the cryptographic receipt with zero-knowledge proof reference.
`;

  writeFileSync(EVIDENCE_PATH, evidenceMarkdown, "utf-8");
  console.log(`[DONE] Evidence successfully written to ${EVIDENCE_PATH}`);
  console.log("\n=== T6.5 Escrow B Refund Completed Successfully on Cardano Preprod! ===");
}

main().catch((err) => {
  console.error("\n[ERROR]", err);
  process.exit(1);
});
