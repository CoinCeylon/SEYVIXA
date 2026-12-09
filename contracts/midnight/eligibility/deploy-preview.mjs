// T5.4-R — Deploy & execute supplier_eligibility.compact on Midnight Preview testnet.
// Reuses the Ledger 9 Midnight Preview wallet snapshot from ../spike/ (never prints or commits seeds).
//
// Usage:
//   node deploy-preview.mjs deploy
//   node deploy-preview.mjs verify <64-hex-challenge-nonce>
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import { ContractState } from '@midnight-ntwrk/compact-runtime';
import { deployContract, findDeployedContract } from '@midnight-ntwrk/midnight-js-contracts';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider';
import { setNetworkId } from '@midnight-ntwrk/midnight-js-network-id';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import {
  createLedger9MidnightProvider,
  createLedger9WalletProvider,
} from '@midnight-ntwrk/midnight-js-types';
import {
  DustWallet,
  InMemoryTransactionHistoryStorage,
  PublicKey,
  ShieldedWallet,
  UnshieldedWallet,
  WalletFacade,
  WalletSeeds,
  createKeystore,
} from '@midnight-ntwrk/wallet-sdk';
import * as Eligibility from './managed/contract/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SPIKE_DIR = path.resolve(__dirname, '..', 'spike');
const SEED_FILE = path.join(SPIKE_DIR, '.spike-seed');
const WALLET_STATE_FILE = path.join(SPIKE_DIR, '.wallet-state.json');
const CONTRACT_STATE_FILE = path.join(__dirname, '.eligibility-contract.json');
const ZK_CONFIG_PATH = path.join(__dirname, 'managed');
const PRIVATE_STATE_DIR = path.join(__dirname, '.private-state');
const CRED_FILE = path.resolve(__dirname, '..', 'demo-credentials', 'supplier-a.json');

const NETWORK_ID = 'preview';
const INDEXER_HTTP = 'https://indexer.preview.midnight.network/api/v4/graphql';
const INDEXER_WS = 'wss://indexer.preview.midnight.network/api/v4/graphql/ws';
const NODE_RPC = 'wss://rpc.preview.midnight.network';
const PROOF_SERVER = 'http://127.0.0.1:6300';

const SYNC_TIMEOUT_MS = 10 * 60 * 1000;
const DUST_POLL_MAX = 24;

setNetworkId(NETWORK_ID);

function log(level, event, details = undefined) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), level, event, ...(details ? { details } : {}) }));
}

function sha256Bytes32(utf8) {
  return new Uint8Array(crypto.createHash('sha256').update(utf8, 'utf8').digest());
}

function uuidToBytes32(uuid) {
  const hex = uuid.replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new Error(`Invalid UUID: ${uuid}`);
  const out = new Uint8Array(32);
  out.set(Buffer.from(hex, 'hex'), 0);
  return out;
}

function hexToBytes32(hexStr) {
  const clean = hexStr.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) throw new Error('Expected 64-hex challenge nonce');
  return new Uint8Array(Buffer.from(clean, 'hex'));
}

async function withTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function verifyProofServerHealth() {
  const res = await fetch(`${PROOF_SERVER}/health`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Proof server health check returned HTTP ${res.status}`);
  const body = await res.json();
  log('info', 'proof_server_healthy', { url: PROOF_SERVER, status: body.status });
}

async function main() {
  const [command, challengeArg] = process.argv.slice(2);
  if (command !== 'deploy' && command !== 'verify') {
    throw new Error('Usage: node deploy-preview.mjs deploy | verify <64-hex-challenge-nonce>');
  }
  if (command === 'verify' && !challengeArg) {
    throw new Error('Missing <64-hex-challenge-nonce> argument for verify');
  }
  if (!fs.existsSync(SEED_FILE)) {
    throw new Error('Preview wallet seed not found in ../spike/.spike-seed');
  }

  await verifyProofServerHealth();

  const supplierCred = JSON.parse(fs.readFileSync(CRED_FILE, 'utf8'));
  const allowlistedIssuerRef = sha256Bytes32(supplierCred.issuer_ref);
  const supplierIdBytes = uuidToBytes32(supplierCred.subject_id);
  const credentialStruct = {
    subject_id: supplierIdBytes,
    credential_id: sha256Bytes32(supplierCred.credential_id),
    issue_date: BigInt(supplierCred.issue_timestamp),
    expiry_date: BigInt(supplierCred.expiry_timestamp),
  };

  const masterSeed = Uint8Array.from(Buffer.from(fs.readFileSync(SEED_FILE, 'utf8').trim(), 'hex'));
  const keys = WalletSeeds.fromMasterSeed(masterSeed);
  const keystore = createKeystore({ kind: 'schnorr', secret: keys.unshielded }, NETWORK_ID);
  const unshieldedBech32 = keystore.getBech32Address().asString();

  let savedWallet = null;
  if (fs.existsSync(WALLET_STATE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(WALLET_STATE_FILE, 'utf8'));
      if (parsed?.shielded && parsed?.unshielded && parsed?.dust) savedWallet = parsed;
    } catch {
      savedWallet = null;
    }
  }

  log('info', 'wallet_init', { network: NETWORK_ID, address: unshieldedBech32, restored: Boolean(savedWallet) });

  const wallet = await WalletFacade.init({
    configuration: {
      networkId: NETWORK_ID,
      indexerClientConnection: { indexerHttpUrl: INDEXER_HTTP, indexerWsUrl: INDEXER_WS },
      provingServerUrl: new URL(PROOF_SERVER),
      relayURL: new URL(NODE_RPC),
      txHistoryStorage: new InMemoryTransactionHistoryStorage(),
      costParameters: { additionalFeeOverhead: 300_000_000_000_000n, feeBlocksMargin: 5 },
    },
    shielded: (cfg) =>
      savedWallet ? ShieldedWallet(cfg).restore(savedWallet.shielded) : ShieldedWallet(cfg).startWithSeed(keys.shielded),
    unshielded: (cfg) =>
      savedWallet
        ? UnshieldedWallet(cfg).restore(savedWallet.unshielded)
        : UnshieldedWallet(cfg).startWithPublicKey(PublicKey.fromKeyStore(keystore)),
    dust: (cfg) =>
      savedWallet ? DustWallet(cfg).restore(savedWallet.dust) : DustWallet(cfg).startWithSeed(keys.dust),
  });

  try {
    await wallet.start({ shielded: keys.shielded, dust: keys.dust });
    let lastLog = 0;
    const sub = wallet.state().subscribe((s) => {
      const now = Date.now();
      if (now - lastLog < 5000) return;
      lastLog = now;
      log('info', 'wallet_sync_progress', {
        synced: s.isSynced,
        shComplete: s.shielded?.progress?.isStrictlyComplete?.(),
        unComplete: s.unshielded?.progress?.isStrictlyComplete?.(),
        duComplete: s.dust?.progress?.isStrictlyComplete?.(),
        duApplied: s.dust?.progress?.appliedIndex?.toString(),
        duTarget: s.dust?.progress?.highestRelevantWalletIndex?.toString(),
        tDust: s.dust?.balance?.(new Date())?.toString(),
        nightCoins: s.unshielded?.availableCoins?.length ?? 0,
      });
    });
    const state = await withTimeout(wallet.waitForSyncedState(), SYNC_TIMEOUT_MS, 'wallet_sync');
    sub.unsubscribe();

    const [shielded, unshielded, dust] = await Promise.all([
      wallet.shielded.serializeState(),
      wallet.unshielded.serializeState(),
      wallet.dust.serializeState(),
    ]);
    fs.writeFileSync(
      WALLET_STATE_FILE,
      JSON.stringify({ networkId: NETWORK_ID, updatedAt: new Date().toISOString(), shielded, unshielded, dust }),
      { mode: 0o600 },
    );

    const nightUtxos = state.unshielded.availableCoins ?? [];
    const totalNight = nightUtxos.reduce((acc, c) => acc + c.utxo.value, 0n);
    let dustBalance = state.dust.balance(new Date());
    log('info', 'wallet_synced', {
      address: unshieldedBech32,
      tNightRaw: totalNight.toString(),
      tDust: dustBalance.toString(),
    });
    if (totalNight === 0n) {
      throw new Error(`No tNIGHT in ${unshieldedBech32}. Fund via https://faucet.preview.midnight.network`);
    }
    for (let i = 0; i < DUST_POLL_MAX && dustBalance === 0n; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      const latest = await wallet.waitForSyncedState();
      dustBalance = latest.dust.balance(new Date());
      log('info', 'dust_accrual_poll', { attempt: i + 1, tDust: dustBalance.toString() });
    }
    if (dustBalance === 0n) throw new Error('tDUST balance is 0 after polling');

    const accountId = state.shielded.coinPublicKey.toHexString();
    const zkConfigProvider = new NodeZkConfigProvider(ZK_CONFIG_PATH);
    const proofProvider = httpClientProofProvider(PROOF_SERVER, zkConfigProvider);
    const publicDataProvider = indexerPublicDataProvider(INDEXER_HTTP, INDEXER_WS);
    const privateStateProvider = levelPrivateStateProvider({
      accountId,
      privateStateStoreName: 'midnight-eligibility-state',
      privateStoragePasswordProvider: () => 'Eligibility-Local-Dev-2026!',
      midnightDbName: PRIVATE_STATE_DIR,
    });

    const walletProvider = createLedger9WalletProvider({
      balanceTx: async (tx, ttl) => {
        const handle = wallet.adoptTransaction(tx.serialize(), 'Unbound');
        const recipe = await wallet.balanceUnboundTransaction(handle, {
          ttl: ttl ?? new Date(Date.now() + 30 * 60 * 1000),
        });
        const signed = await wallet.signRecipe(recipe, (payload) => keystore.signDataAsync(payload));
        return wallet.finalizeRecipe(signed);
      },
      getCoinPublicKey: () => state.shielded.coinPublicKey.toHexString(),
      getEncryptionPublicKey: () => state.shielded.encryptionPublicKey.toHexString(),
    });

    const midnightProvider = createLedger9MidnightProvider(async (tx) => {
      const handle = wallet.adoptTransaction(tx.serialize(), 'Finalized');
      return wallet.submitTransaction(handle);
    });

    const providers = {
      config: { networkId: NETWORK_ID, ttlSeconds: 1800 },
      privateStateProvider,
      publicDataProvider,
      zkConfigProvider,
      proofProvider,
      walletProvider,
      midnightProvider,
    };

    const witnesses = {
      get_supplier_credential: (ctx) => [ctx.privateState, credentialStruct],
      get_issuer_commitment: (ctx) => [ctx.privateState, allowlistedIssuerRef],
    };

    const compiledContract = CompiledContract.make('supplier_eligibility', Eligibility.Contract).pipe(
      CompiledContract.withWitnesses(witnesses),
      CompiledContract.withCompiledFileAssets(ZK_CONFIG_PATH),
    );

    let contract;
    let contractAddress;
    let deployTxId = null;

    if (fs.existsSync(CONTRACT_STATE_FILE)) {
      const saved = JSON.parse(fs.readFileSync(CONTRACT_STATE_FILE, 'utf8'));
      if (saved?.contractAddress) {
        contractAddress = saved.contractAddress;
        deployTxId = saved.deployTxId ?? null;
        log('info', 'contract_attaching', { contractAddress });
        contract = await findDeployedContract(providers, {
          compiledContract,
          contractAddress,
          privateStateId: 'eligibilityPrivateState',
          initialPrivateState: {},
        });
      }
    }

    if (!contract) {
      log('info', 'contract_deploy_start');
      const deployed = await withTimeout(
        deployContract(providers, {
          compiledContract,
          privateStateId: 'eligibilityPrivateState',
          initialPrivateState: {},
          args: [allowlistedIssuerRef],
        }),
        5 * 60 * 1000,
        'deployContract',
      );
      contract = deployed;
      contractAddress = deployed.deployTxData.public.contractAddress;
      deployTxId = deployed.deployTxData.public.txId;
      fs.writeFileSync(
        CONTRACT_STATE_FILE,
        JSON.stringify(
          {
            networkId: NETWORK_ID,
            contractAddress,
            deployTxId,
            issuerRef: supplierCred.issuer_ref,
            updatedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
      );
      log('info', 'contract_deployed', { contractAddress, deployTxId });
    }

    if (command === 'deploy') {
      log('info', 'deploy_complete', { contractAddress, deployTxId });
      return;
    }

    const challengeBytes = hexToBytes32(challengeArg);
    const verificationDate = BigInt(Math.floor(Date.now() / 1000));
    log('info', 'verify_tx_start', {
      contractAddress,
      supplierId: supplierCred.subject_id,
      challengeNonce: challengeArg.toLowerCase(),
      verificationDate: verificationDate.toString(),
    });

    const callResult = await withTimeout(
      contract.callTx.verify_supplier_eligibility(supplierIdBytes, verificationDate, challengeBytes),
      5 * 60 * 1000,
      'callTx.verify_supplier_eligibility',
    );
    const verifyTxId = callResult.public.txId;
    log('info', 'verify_tx_submitted', { contractAddress, verifyTxId });

    const read = await publicDataProvider.queryContractState(contractAddress);
    const ledgerState = read
      ? Eligibility.ledger(read.contractState.deserialize({ v9: ContractState }).data)
      : null;

    log('info', 'verify_tx_confirmed', {
      contractAddress,
      deployTxId,
      verifyTxId,
      supplierId: supplierCred.subject_id,
      challengeNonce: challengeArg.toLowerCase(),
      lastVerifiedSupplierHex: ledgerState ? Buffer.from(ledgerState.last_verified_supplier).toString('hex') : null,
      lastChallengeNonceHex: ledgerState ? Buffer.from(ledgerState.last_challenge_nonce).toString('hex') : null,
    });
  } finally {
    await wallet.stop();
  }
}

main().catch((err) => {
  const causes = [];
  let cur = err;
  while (cur) {
    causes.push(String(cur?.message ?? cur));
    cur = cur?.cause;
  }
  log('error', 'eligibility_preview_failed', { message: err.message, causes });
  process.exit(1);
});
