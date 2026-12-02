#!/usr/bin/env node
// T6.5 — Cardano Preprod Escrow B Refund Evidence & Escrow A Preparation
// Blueprint Section 6.5, Section 6.7, Section 13; Guide Section 6.2 (T6.5)
//
// Prototype boundary: buyer-controlled prototype escrow on Cardano Preprod testnet.
// Test ADA has no monetary value. Never commit seed phrases, private keys, or API keys.

import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BlockfrostProvider,
  MeshTxBuilder,
  MeshWallet,
  SLOT_CONFIG_NETWORK,
  mConStr0,
  mConStr1,
  resolvePaymentKeyHash,
  slotToBeginUnixTime,
  unixTimeToEnclosingSlot,
} from "../../../services/chain/node_modules/@meshsdk/core/dist/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "../../..");
const PLUTUS_JSON_PATH = resolve(ROOT_DIR, "contracts/cardano/plutus.json");
const EVIDENCE_PATH = resolve(ROOT_DIR, "docs/evidence/T6.5-cardano-refund.md");

// Constants
const SCRIPT_ADDRESS = "addr_test1wr0slpaxzct7xmln7m0fg3vklf33jkqw4x0fzxze5z473hgyk5pf0";
const LOCKED_LOVELACE = 5_000_000n; // 5 tADA
const COMMITMENT_DOMAIN_TAG = "seyvixa-commit-v1";
const DUMMY_SUPPLIER_PKH = "00000000000000000000000000000000000000000000000000000002";
const REFUND_COUNTDOWN_SECONDS = 90;

function loadEnv() {
  const envPath = resolve(ROOT_DIR, ".env");
  try {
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
  } catch (err) {
    throw new Error(`Could not read .env file at ${envPath}: ${err.message}`);
  }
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
      // Pending in mempool or 404
    }
    console.log(`  Attempt ${attempt}/${maxAttempts}: Transaction still pending, waiting ${intervalMs / 1000}s...`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Transaction ${txHash} did not confirm after ${maxAttempts} attempts.`);
}

async function main() {
  console.log("=== SEYVIXA TrustOS: Cardano Preprod Escrow B Refund Test (T6.5) ===");
  const env = loadEnv();

  const network = env.CARDANO_NETWORK;
  if (network !== "preprod") {
    throw new Error('CARDANO_NETWORK in .env must be "preprod"');
  }

  const projectId = env.BLOCKFROST_PROJECT_ID?.trim();
  if (!projectId || projectId.startsWith("fake-")) {
    throw new Error("BLOCKFROST_PROJECT_ID in .env is missing or still has placeholder value.");
  }

  const mnemonic = env.PREPROD_WALLET_MNEMONIC?.trim();
  if (!mnemonic) {
    console.error("\n[ACTION REQUIRED] PREPROD_WALLET_MNEMONIC is not set in .env!");
    process.exit(1);
  }

  const words = mnemonic.split(/\s+/);

  // 1. Load Aiken Plutus V3 validator
  console.log("[1/6] Loading compiled Aiken validator from plutus.json...");
  const plutusJson = JSON.parse(readFileSync(PLUTUS_JSON_PATH, "utf-8"));
  const validatorDef = plutusJson.validators.find((v) => v.title === "escrow.escrow.spend");
  if (!validatorDef) {
    throw new Error("Could not find validator 'escrow.escrow.spend' in plutus.json");
  }
  const rawCode = validatorDef.compiledCode;
  const byteLength = rawCode.length / 2;
  const cborHeader = "59" + byteLength.toString(16).padStart(4, "0");
  const scriptCbor = cborHeader + rawCode;
  console.log(`  Compiled code loaded (${scriptCbor.length / 2} bytes double-CBOR).`);
  console.log(`  Target Script Address: ${SCRIPT_ADDRESS}`);

  // 2. Initialize provider & wallet
  console.log("[2/6] Connecting to Blockfrost Preprod & initializing wallet...");
  const provider = new BlockfrostProvider(projectId);
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: {
      type: "mnemonic",
      words,
    },
  });

  const buyerAddress = await wallet.getChangeAddress();
  const buyerPkh = resolvePaymentKeyHash(buyerAddress);
  console.log(`  Buyer Address: ${buyerAddress}`);
  console.log(`  Buyer PKH:     ${buyerPkh}`);

  const initialUtxos = await wallet.getUtxos();
  const totalLovelace = initialUtxos.reduce((acc, u) => {
    const lovelace = u.output.amount.find((a) => a.unit === "lovelace");
    return acc + (lovelace ? BigInt(lovelace.quantity) : 0n);
  }, 0n);

  console.log(`  Available UTxOs: ${initialUtxos.length}`);
  console.log(`  Total Balance:   ${Number(totalLovelace) / 1_000_000} tADA`);

  if (totalLovelace < 10_000_000n) {
    throw new Error("Insufficient balance in test wallet. Need at least 10 tADA (for lock + collateral + fees).");
  }

  // 3. Always lock a fresh Escrow B UTxO unless --lock-tx and --deadline-ms are explicitly passed
  let lockTxHash;
  let lockBlock;
  let escrowUtxo;
  let refundDeadlineMs;

  const lockTxArgIdx = process.argv.indexOf("--lock-tx");
  const deadlineArgIdx = process.argv.indexOf("--deadline-ms");
  const explicitLockTx = lockTxArgIdx !== -1 ? process.argv[lockTxArgIdx + 1] : null;
  const explicitDeadlineMs = deadlineArgIdx !== -1 ? Number(process.argv[deadlineArgIdx + 1]) : null;

  if (explicitLockTx && Number.isFinite(explicitDeadlineMs)) {
    console.log(`\n[3/6] Using explicit Escrow B Lock Tx: ${explicitLockTx}`);
    lockTxHash = explicitLockTx;
    refundDeadlineMs = explicitDeadlineMs;
    const lockTxInfo = await provider.get(`/txs/${lockTxHash}`);
    lockBlock = lockTxInfo.block_height;
    const scriptUtxos = await provider.fetchAddressUTxOs(SCRIPT_ADDRESS);
    escrowUtxo = scriptUtxos.find((u) => u.input.txHash === lockTxHash);
    if (!escrowUtxo) {
      throw new Error(`Could not find script UTxO for lock tx ${lockTxHash} at ${SCRIPT_ADDRESS}`);
    }
  } else {
    console.log("\n[3/6] Locking new Escrow B with short refund deadline...");
    const lockTimestamp = Date.now();
    refundDeadlineMs = lockTimestamp + REFUND_COUNTDOWN_SECONDS * 1000;
    const actionHash = createHash("sha256").update("test-purchase-refund-b").digest("hex");
    const salt = randomBytes(32).toString("hex");
    const actionCommitment = createHash("sha256")
      .update(Buffer.concat([
        Buffer.from(COMMITMENT_DOMAIN_TAG, "utf-8"),
        Buffer.from(actionHash, "hex"),
        Buffer.from(salt, "hex"),
      ]))
      .digest("hex");

    const inlineDatum = mConStr0([
      buyerPkh,
      DUMMY_SUPPLIER_PKH,
      LOCKED_LOVELACE,
      BigInt(refundDeadlineMs),
      actionCommitment,
    ]);

    console.log(`  Locking ${Number(LOCKED_LOVELACE) / 1_000_000} tADA for Escrow B`);
    console.log(`  Lock Timestamp:  ${new Date(lockTimestamp).toISOString()}`);
    console.log(`  Refund Deadline: ${new Date(refundDeadlineMs).toISOString()} (in ${REFUND_COUNTDOWN_SECONDS}s)`);

    const lockTxBuilder = new MeshTxBuilder({
      fetcher: provider,
      evaluator: provider,
    });

    const unsignedLockTx = await lockTxBuilder
      .txOut(SCRIPT_ADDRESS, [{ unit: "lovelace", quantity: LOCKED_LOVELACE.toString() }])
      .txOutInlineDatumValue(inlineDatum, "Mesh")
      .changeAddress(buyerAddress)
      .selectUtxosFrom(initialUtxos)
      .complete();

    console.log("  Signing Lock Transaction for Escrow B...");
    const signedLockTx = await wallet.signTx(unsignedLockTx);
    console.log("  Submitting Escrow B Lock Transaction to Cardano Preprod...");
    lockTxHash = await wallet.submitTx(signedLockTx);
    console.log(`  >> Escrow B Lock Tx Submitted: ${lockTxHash}`);
    console.log(`  >> Explorer: https://preprod.cardanoscan.io/transaction/${lockTxHash}`);

    // Wait for Lock confirmation
    const lockConfirm = await waitForTxConfirmation(provider, lockTxHash);
    lockBlock = lockConfirm.block_height;

    await new Promise((r) => setTimeout(r, 4000));
    const scriptUtxos = await provider.fetchAddressUTxOs(SCRIPT_ADDRESS);
    escrowUtxo = scriptUtxos.find((u) => u.input.txHash === lockTxHash);
    if (!escrowUtxo) {
      throw new Error(`Could not find script UTxO for lock tx ${lockTxHash} at ${SCRIPT_ADDRESS}`);
    }
  }

  // 4. Wait for the Preprod chain tip to pass the refund deadline
  const deadlineSlot = unixTimeToEnclosingSlot(refundDeadlineMs + 5_000, SLOT_CONFIG_NETWORK.preprod);
  console.log(`\n[4/6] Waiting for Preprod chain tip to pass deadline slot ${deadlineSlot}...`);
  let chainTipSlot = 0;
  while (true) {
    const latestBlock = await provider.get("/blocks/latest");
    chainTipSlot = Number(latestBlock.slot);
    if (chainTipSlot > deadlineSlot) {
      break;
    }
    const diffSec = Math.max(5, deadlineSlot - chainTipSlot);
    console.log(`  Chain tip slot ${chainTipSlot} <= deadline slot ${deadlineSlot}. Waiting ~${diffSec}s...`);
    await new Promise((r) => setTimeout(r, 10_000));
  }
  console.log(`  >> Preprod tip slot ${chainTipSlot} is strictly after deadline slot ${deadlineSlot}! Proceeding with Refund.`);

  // 5. Select separate dedicated collateral UTxO
  console.log("\n[5/6] Selecting separate collateral and spendable wallet UTxOs...");
  const walletUtxos = await wallet.getUtxos();
  console.log(`  Wallet UTxOs count: ${walletUtxos.length}`);

  // Find a dedicated collateral UTxO (5 to 10 tADA pure lovelace)
  const collateral = walletUtxos.find((u) => {
    const lovelace = u.output.amount.find((a) => a.unit === "lovelace");
    return lovelace && BigInt(lovelace.quantity) >= 5_000_000n && BigInt(lovelace.quantity) <= 15_000_000n && u.output.amount.length === 1;
  }) || walletUtxos[0];

  const collateralRef = `${collateral.input.txHash}#${collateral.input.outputIndex}`;
  console.log(`  Collateral UTxO: ${collateralRef} (${Number(collateral.output.amount[0].quantity) / 1e6} tADA)`);

  // Non-collateral UTxOs for fees/change
  const nonCollateralUtxos = walletUtxos.filter(
    (u) => `${u.input.txHash}#${u.input.outputIndex}` !== collateralRef
  );
  if (nonCollateralUtxos.length === 0) {
    throw new Error("No non-collateral UTxOs available for fee payment.");
  }

  // 6. Build and Submit Refund Transaction
  console.log("\n[6/6] Building and submitting REFUND transaction...");

  // Crucial validity range calculation:
  // - invalidBefore MUST start strictly after refundDeadlineMs (so Aiken interval.is_entirely_after passes)
  // - invalidBefore MUST be <= the current node tip slot (so the node does not reject with OutsideValidityIntervalUTxO)
  const invalidBeforeSlot = deadlineSlot;
  const slotStartMs = slotToBeginUnixTime(invalidBeforeSlot, SLOT_CONFIG_NETWORK.preprod);
  const invalidAfterSlot = Math.max(chainTipSlot, deadlineSlot) + 900; // 15 mins validity window

  console.log(`  Validity Start Slot: ${invalidBeforeSlot} (Slot start time: ${new Date(slotStartMs).toISOString()})`);
  console.log(`  Refund Deadline:     ${new Date(refundDeadlineMs).toISOString()}`);
  console.log(`  Chain Tip Slot:      ${chainTipSlot}`);

  if (BigInt(slotStartMs) <= BigInt(refundDeadlineMs)) {
    throw new Error("Safety check failed: slotStartMs is not strictly greater than refundDeadlineMs");
  }

  const refundTxBuilder = new MeshTxBuilder({
    fetcher: provider,
    evaluator: provider,
  });

  const refundRedeemer = mConStr1([]); // Constr 1 = Refund

  const unsignedRefundTx = await refundTxBuilder
    .spendingPlutusScriptV3()
    .txIn(
      escrowUtxo.input.txHash,
      escrowUtxo.input.outputIndex,
      escrowUtxo.output.amount,
      escrowUtxo.output.address,
    )
    .txInScript(scriptCbor)
    .txInInlineDatumPresent()
    .txInRedeemerValue(refundRedeemer, "Mesh")
    .requiredSignerHash(buyerPkh)
    .txInCollateral(
      collateral.input.txHash,
      collateral.input.outputIndex,
      collateral.output.amount,
      collateral.output.address,
    )
    .txOut(buyerAddress, [{ unit: "lovelace", quantity: LOCKED_LOVELACE.toString() }])
    .changeAddress(buyerAddress)
    .selectUtxosFrom(nonCollateralUtxos)
    .invalidBefore(invalidBeforeSlot)
    .invalidHereafter(invalidAfterSlot)
    .complete();

  console.log("  Signing Refund Transaction...");
  const signedRefundTx = await wallet.signTx(unsignedRefundTx);
  console.log("  Submitting Refund Transaction to Cardano Preprod...");

  let refundTxHash;
  try {
    refundTxHash = await wallet.submitTx(signedRefundTx);
    console.log(`  >> Refund Tx Submitted: ${refundTxHash}`);
    console.log(`  >> Preprod Explorer: https://preprod.cardanoscan.io/transaction/${refundTxHash}`);
  } catch (submitErr) {
    console.error("\n[SUBMISSION ERROR]", submitErr);
    if (submitErr && typeof submitErr === "object") {
      console.error("Error details:", JSON.stringify(submitErr, Object.getOwnPropertyNames(submitErr), 2));
    }
    throw submitErr;
  }

  // Wait for Refund confirmation
  const refundConfirm = await waitForTxConfirmation(provider, refundTxHash);
  const refundBlock = refundConfirm.block_height;

  // Verify wallet balance after refund
  const finalUtxos = await wallet.getUtxos();
  const finalBalance = finalUtxos.reduce((acc, u) => {
    const lovelace = u.output.amount.find((a) => a.unit === "lovelace");
    return acc + (lovelace ? BigInt(lovelace.quantity) : 0n);
  }, 0n);
  console.log(`  Final Buyer Balance: ${Number(finalBalance) / 1_000_000} tADA (5 tADA refunded, minus tx fees)`);

  // Write Evidence File
  console.log("\n[EVIDENCE] Generating docs/evidence/T6.5-cardano-refund.md...");
  const evidenceMarkdown = `# T6.5 — Cardano Preprod Escrow B Refund & Escrow A Preparation Evidence

> **Task ID:** T6.5 | **Blueprint:** Section 6.5, Section 6.7, Section 13 | **Date:** ${new Date().toISOString().split("T")[0]}
>
> **Cardano Fallback Level Demonstrated:** **Level 1** — *"Cardano testnet escrow (buyer-controlled prototype)"*
> (Per Blueprint Section 13 & DATUM_SPEC.md, both **Release** [T6.4] and **Refund** [T6.5] execution paths have been independently proven and confirmed on Cardano Preprod testnet using the same Aiken Plutus V3 validator. Test ADA has no monetary value.)

---

## 1. Escrow B On-Chain Transaction Evidence (Preprod Testnet)

Escrow B was created with a short refund deadline to verify that the Aiken validator enforces the refund path:

| Transaction | Hash / Identifier | Cardanoscan Explorer Link | Block | Status |
|---|---|---|---|---|
| **Escrow B Lock Tx** | \`${lockTxHash}\` | [View on Cardanoscan](https://preprod.cardanoscan.io/transaction/${lockTxHash}) | \`${lockBlock}\` | **Confirmed** |
| **Escrow B Refund Tx** | \`${refundTxHash}\` | [View on Cardanoscan](https://preprod.cardanoscan.io/transaction/${refundTxHash}) | \`${refundBlock}\` | **Confirmed** |

---

## 2. Validator & Parameters (Escrow B)

- **Network:** Cardano Preprod
- **Plutus Version:** Plutus V3 (\`plutus.json\`)
- **Script Address:** \`${SCRIPT_ADDRESS}\`
- **Buyer Address:** \`${buyerAddress}\`
- **Buyer Payment Key Hash:** \`${buyerPkh}\`
- **Locked Escrow Amount:** \`5.0 tADA\` (\`5,000,000\` lovelace)
- **Refund Deadline (POSIX ms):** \`${refundDeadlineMs}\` (\`${new Date(refundDeadlineMs).toISOString()}\`)
- **Validity Range Start Slot:** \`${invalidBeforeSlot}\` (Starts at \`${new Date(slotStartMs).toISOString()}\`)
- **Validity Range End Slot:** \`${invalidAfterSlot}\`
- **Redeemer:** \`Refund\` (\`Constr 1 []\`)
- **Enforcement Verification:**
  - The transaction validity range was strictly after the deadline: \`slotStartMs (${slotStartMs}) > refundDeadlineMs (${refundDeadlineMs})\`.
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
  console.log("\n=== T6.5 Escrow B Refund Test Completed Successfully on Cardano Preprod! ===");
}

main().catch((err) => {
  console.error(`\n[ERROR] ${err.message || err}`);
  if (err && typeof err === "object") {
    console.error("Error details:", JSON.stringify(err, Object.getOwnPropertyNames(err), 2));
  }
  process.exit(1);
});
