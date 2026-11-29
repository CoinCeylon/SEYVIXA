// Test helpers for the chain executors (T1.3b, T2.4, T1.3c). Not a test file. Builds real unsigned escrow transactions
// with the T7.3 and T7.4 builders against fake UTxOs (no network, no secrets), signs them with a throwaway wallet,
// and provides a fake chain port. Test networks only. The wallet key is generated fresh and never stored.
import { MeshTxBuilder, MeshWallet, cst, serializePlutusScript, type UTxO } from "@meshsdk/core";
import { buildLockTx, buildRefundTx, buildReleaseTx, loadEscrowValidatorCbor, type TxStatus } from "@seyvixa/chain";
import type { Queryable } from "./agent-auth.ts";
import { inspectionReader, type ChainPort } from "./chain-actions.ts";

export const ESCROW_SCRIPT_ADDRESS = serializePlutusScript({ code: loadEscrowValidatorCbor(), version: "V3" }, undefined, 0).address;

export async function newWallet(): Promise<{ wallet: MeshWallet; address: string }> {
  const wallet = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: MeshWallet.brew() as string[] } });
  await wallet.init();
  return { wallet, address: (await wallet.getUsedAddresses())[0]! };
}

const utxosFor = (address: string): UTxO[] => [
  { input: { txHash: "b".repeat(64), outputIndex: 0 }, output: { address, amount: [{ unit: "lovelace", quantity: "25000000" }] } },
  { input: { txHash: "c".repeat(64), outputIndex: 1 }, output: { address, amount: [{ unit: "lovelace", quantity: "5000000" }] } },
];

function offlineBuilder(all: readonly UTxO[]): MeshTxBuilder {
  return new MeshTxBuilder({
    fetcher: {
      async fetchUTxOs(hash: string, index?: number) {
        return all.filter((u) => u.input.txHash === hash && (index === undefined || u.input.outputIndex === index));
      },
      async fetchAddressUTxOs(address: string) {
        return all.filter((u) => u.output.address === address);
      },
      async fetchProtocolParameters() {
        return undefined;
      },
    } as never,
    evaluator: {
      async evaluateTx() {
        return [{ tag: "SPEND", index: 0, budget: { mem: 500_000, steps: 200_000_000 } }];
      },
    },
  });
}

// The unsigned lock transaction for a stored, APPROVED lock action, signed by `wallet`.
export async function signedLockTx(db: Queryable, wallet: MeshWallet, address: string, actionId: string, nowMs: number): Promise<string> {
  const built = await buildLockTx(actionId, {
    scriptAddress: ESCROW_SCRIPT_ADDRESS,
    db: inspectionReader(db) as never,
    getBuyerUtxos: async () => utxosFor(address),
    createTxBuilder: () => offlineBuilder(utxosFor(address)),
    nowMs: () => nowMs,
  });
  return wallet.signTx(built.unsignedTxCborHex, false);
}

// The script UTxO a confirmed lock created, as the release and refund builders expect it.
export function scriptUtxoOf(signedLock: string, escrowRef: string): UTxO {
  const [txHash, index] = escrowRef.split("#") as [string, string];
  const decoded = cst.Transaction.fromCbor(cst.HexBlob(signedLock));
  const out = decoded.body().outputs()[Number(index)]!;
  return {
    input: { txHash, outputIndex: Number(index) },
    output: {
      address: ESCROW_SCRIPT_ADDRESS,
      amount: [{ unit: "lovelace", quantity: String(out.amount().coin()) }],
      plutusData: String(out.datum()!.asInlineData()!.toCbor()),
    },
  };
}

export async function signedSettlementTx(
  kind: "ESCROW_RELEASE" | "ESCROW_REFUND",
  db: Queryable,
  wallet: MeshWallet,
  address: string,
  actionId: string,
  scriptUtxo: UTxO,
  nowMs: number,
): Promise<string> {
  const deps = {
    db: inspectionReader(db) as never,
    getScriptUtxos: async () => [scriptUtxo],
    getBuyerUtxos: async () => utxosFor(address),
    createTxBuilder: () => offlineBuilder([...utxosFor(address), scriptUtxo]),
    nowMs: () => nowMs,
  };
  // The T7.4 builders refuse a PENDING_APPROVAL action, but D17 keeps release and refund PENDING_APPROVAL until the
  // owner signs. Open conflict, reported in the T1.3b PR. The test shows the builder an APPROVED copy of the state.
  await db.query("UPDATE actions SET status = 'APPROVED' WHERE id = $1", [actionId]);
  try {
    const built = kind === "ESCROW_RELEASE" ? await buildReleaseTx(actionId, deps) : await buildRefundTx(actionId, deps);
    return await wallet.signTx(built.unsignedTxCborHex, false);
  } finally {
    await db.query("UPDATE actions SET status = 'PENDING_APPROVAL' WHERE id = $1", [actionId]);
  }
}

export const txIdOf = (signedTx: string): string => String(cst.Transaction.fromCbor(cst.HexBlob(signedTx)).getId()).toLowerCase();

// Changes the transaction body with `mutate` and signs the result again with `wallet`.
export async function mutateAndSign(signedTx: string, wallet: MeshWallet, mutate: (body: cst.TransactionBody) => void): Promise<string> {
  const tx = cst.Transaction.fromCbor(cst.HexBlob(signedTx));
  const body = tx.body();
  mutate(body);
  tx.setBody(body);
  const bare = new cst.Transaction(body, new cst.TransactionWitnessSet());
  return wallet.signTx(String(bare.toCbor()), false);
}

// A chain that records submissions and answers status queries as the test configures. `onSubmit` runs inside
// submitTx so a test can look at the database at the moment of submission.
export class FakeChain implements ChainPort {
  submitted: string[] = [];
  status: TxStatus = { status: "not_found" };
  submitError: Error | null = null;
  onSubmit: (() => Promise<void>) | null = null;
  async submitTx(signedTx: string): Promise<string> {
    this.submitted.push(signedTx);
    if (this.onSubmit !== null) await this.onSubmit();
    if (this.submitError !== null) throw this.submitError;
    return txIdOf(signedTx);
  }
  async getTxStatus(): Promise<TxStatus> {
    return this.status;
  }
}

// The same transaction with its witnesses removed.
export const withoutWitnesses = (signedTx: string): string => {
  const tx = cst.Transaction.fromCbor(cst.HexBlob(signedTx));
  return String(new cst.Transaction(tx.body(), new cst.TransactionWitnessSet()).toCbor());
};
