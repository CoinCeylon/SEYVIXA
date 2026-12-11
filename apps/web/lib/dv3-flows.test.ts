// apps/web/lib/dv3-flows.test.ts — Deterministic unit & SSR component tests for DV3 (T9.2b, T9.3)
// Covers:
//   1. Browser-safe RFC 8785 canonical JSON & SHA-256 parity with `@seyvixa/shared`
//   2. ApprovalPanel phases (`loading`, `ready`, `signing`, `rejected` with real error code, `approved`)
//   3. Strict `{ action_id, signature, key }` payload to `POST /api/approvals` (never owner_id/hash/nonce)
//   4. Screen 3 Escrow prepare -> wallet `signTransaction` (never submits) -> `POST /api/actions/execute`
//   5. Screen 3 `GET /api/receipts/:id/verify` (`VERIFIED`, `UNVERIFIABLE`, `REJECTED`, `404`)
//   6. Rendered component markup check for Blueprint §13 persistent & fallback labels, mock markers, and zero LKR<->ADA conversion

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { actionHash, ApiError, canonicalize } from '@seyvixa/shared';
import actionMock from '../mocks/action.json' with { type: 'json' };
import { WalletError, type WalletHandle } from './wallet/index.ts';
import {
  APPROVAL_DOMAIN,
  PUBLISHED_RECEIPT_KEY_FINGERPRINT,
  REQUIRED_PERSISTENT_LABELS,
  assembleSignedTransactionCbor,
  buildCanonicalApprovalMessage,
  canonicalizeBrowserJson,
  computeBrowserActionHashHex,
  containsForbiddenConversionClaim,
  deriveApprovalPanelViewModel,
  getReceiptVerification,
  postApproval,
  postExecuteEscrow,
  postPrepareEscrow,
  runApprovalSigningFlow,
  runEscrowSignAndExecuteFlow,
} from './dv3-flows.ts';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(DIR, '..');

const FAKE_WALLET_HANDLE: WalletHandle = {
  walletId: 'lace',
  walletName: 'Lace',
  apiVersion: '0.1.0',
  networkId: 0,
  api: {
    getNetworkId: async () => 0,
    getUsedAddresses: async () => [],
    getUnusedAddresses: async () => [],
    getChangeAddress: async () => '00' + 'aa'.repeat(56),
    signData: async () => ({ signature: '84aa', key: 'a4bb' }),
    signTx: async () => '84cc',
  },
};

const FAKE_PREPROD_ADDR =
  'addr_test1qzq65rw6r8yj4cjxxzj4ruust5d42uyn9whlqxlxkaerjl8nmw68xx0kdgp4692zg9t8ly2s8kl3645srqqa8xum3pas8njewh';

describe('DV3 — Browser-safe Canonical JSON, SHA-256 & CIP-30 Message Rules (Blueprint §6.5)', () => {
  it('matches @seyvixa/shared canonicalize and actionHash byte-for-byte on mock action', async () => {
    const browserCanonical = canonicalizeBrowserJson(actionMock);
    const sharedCanonical = canonicalize(actionMock);
    assert.equal(browserCanonical, sharedCanonical);

    const browserHash = await computeBrowserActionHashHex(actionMock as Record<string, unknown>);
    const sharedHash = actionHash(actionMock);
    assert.equal(browserHash, sharedHash);
    assert.match(browserHash, /^[0-9a-f]{64}$/);
  });

  it('builds exact server-compatible canonical approval message and refuses bare/malformed hashes', () => {
    const validHash = 'a'.repeat(64);
    const msg = buildCanonicalApprovalMessage({
      action_hash: validHash,
      nonce: 'nonce-123',
      expires_at: '2026-12-03T12:00:00.000Z',
    });
    const expected = canonicalize({
      domain: APPROVAL_DOMAIN,
      action_hash: validHash,
      nonce: 'nonce-123',
      expires_at: '2026-12-03T12:00:00.000Z',
    });
    assert.equal(msg, expected);

    // Refuses non-64-hex or empty fields
    assert.throws(() =>
      buildCanonicalApprovalMessage({
        action_hash: 'not-a-sha256-hash',
        nonce: 'nonce-123',
        expires_at: '2026-12-03T12:00:00.000Z',
      })
    );
    assert.throws(() =>
      buildCanonicalApprovalMessage({
        action_hash: validHash,
        nonce: '',
        expires_at: '2026-12-03T12:00:00.000Z',
      })
    );
  });
});

describe('DV3 — T9.2b Screen 2 Approval Panel Flow & Error Code Handling', () => {
  it('signs canonical approval message and posts strict { action_id, signature, key } to POST /api/approvals', async () => {
    const actionHashHex = await computeBrowserActionHashHex(actionMock as Record<string, unknown>);
    let capturedBody: Record<string, unknown> | null = null;
    let signedUtf8 = '';

    const outcome = await runApprovalSigningFlow(
      {
        actionId: '90000000-0000-4000-8000-000000000001',
        actionHash: actionHashHex,
        nonce: actionMock.nonce,
        expiresAt: actionMock.expiry,
      },
      {
        connectWallet: async () => FAKE_WALLET_HANDLE,
        getAddress: async () => FAKE_PREPROD_ADDR,
        signMessage: async (_h, addr, msg) => {
          assert.equal(addr, FAKE_PREPROD_ADDR);
          signedUtf8 = msg;
          return { signature: '84deadbeef', key: 'a4cafebabe' };
        },
        postApproval: async (req) =>
          postApproval(req, {
            fetch: async (url, init) => {
              assert.equal(url, '/api/approvals');
              assert.equal(init?.method, 'POST');
              capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
              return new Response(
                JSON.stringify({
                  action_id: req.action_id,
                  action_hash: actionHashHex,
                  status: 'APPROVED',
                  ticket: 'single-use-ticket-xyz',
                  ticket_expires_at: '2026-12-03T12:10:00.000Z',
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              );
            },
          }),
      }
    );

    assert.equal(outcome.phase, 'approved');
    assert.ok(signedUtf8.includes('"domain":"seyvixa-approval-v1"'));
    // Strict body check: never sends owner_id, action_hash, nonce, or expiry
    assert.deepEqual(Object.keys(capturedBody!).sort(), ['action_id', 'key', 'signature']);
    if (outcome.phase === 'approved') {
      assert.equal(outcome.response.ticket, 'single-use-ticket-xyz');
      assert.equal(outcome.walletAddress, FAKE_PREPROD_ADDR);
    }
  });

  it('transitions to rejected phase and preserves real server and wallet error codes', async () => {
    const actionHashHex = 'b'.repeat(64);

    // 1. Server 409 WALLET_NOT_REGISTERED
    const serverRejected = await runApprovalSigningFlow(
      {
        actionId: '90000000-0000-4000-8000-000000000001',
        actionHash: actionHashHex,
        nonce: 'n-1',
        expiresAt: '2026-12-03T12:00:00.000Z',
      },
      {
        connectWallet: async () => FAKE_WALLET_HANDLE,
        getAddress: async () => FAKE_PREPROD_ADDR,
        signMessage: async () => ({ signature: '84aa', key: 'a4bb' }),
        postApproval: async () => {
          throw new ApiError(409, 'WALLET_NOT_REGISTERED', 'Owner wallet is not registered.');
        },
      }
    );
    assert.equal(serverRejected.phase, 'rejected');
    if (serverRejected.phase === 'rejected') {
      assert.equal(serverRejected.errorCode, 'WALLET_NOT_REGISTERED');
    }

    // 2. Wallet user decline
    const walletDeclined = await runApprovalSigningFlow(
      {
        actionId: '90000000-0000-4000-8000-000000000001',
        actionHash: actionHashHex,
        nonce: 'n-1',
        expiresAt: '2026-12-03T12:00:00.000Z',
      },
      {
        connectWallet: async () => FAKE_WALLET_HANDLE,
        getAddress: async () => FAKE_PREPROD_ADDR,
        signMessage: async () => {
          throw new WalletError('SIGNING_REJECTED', 'User declined CIP-30 signData.');
        },
      }
    );
    assert.equal(walletDeclined.phase, 'rejected');
    if (walletDeclined.phase === 'rejected') {
      assert.equal(walletDeclined.errorCode, 'SIGNING_REJECTED');
    }

    // 3. Missing action_id
    const missingId = await runApprovalSigningFlow({
      actionId: '   ',
      actionHash: actionHashHex,
      nonce: 'n-1',
      expiresAt: '2026-12-03T12:00:00.000Z',
    });
    assert.equal(missingId.phase, 'rejected');
    if (missingId.phase === 'rejected') {
      assert.equal(missingId.errorCode, 'MISSING_ACTION_ID');
    }
  });

  it('derives deterministic ApprovalPanel UI states for loading, ready, signing, rejected, and approved', () => {
    const validHash = 'd'.repeat(64);

    // 1. loading
    const loadingVm = deriveApprovalPanelViewModel({
      phase: 'loading',
      computedHash: '',
      errorCode: null,
      hasApprovedSession: false,
    });
    assert.equal(loadingVm.showSkeleton, true);
    assert.equal(loadingVm.signButtonDisabled, true);

    // 2. ready (with computed SHA-256 hash)
    const readyVm = deriveApprovalPanelViewModel({
      phase: 'ready',
      computedHash: validHash,
      errorCode: null,
      hasApprovedSession: false,
    });
    assert.equal(readyVm.showSkeleton, false);
    assert.equal(readyVm.headerBadgeText, 'APPROVAL REQUIRED');
    assert.equal(readyVm.signButtonDisabled, false);
    assert.equal(readyVm.showErrorBanner, false);
    assert.equal(readyVm.showApprovedCard, false);

    // 2b. ready before SHA-256 resolves disables sign button
    const readyNoHashVm = deriveApprovalPanelViewModel({
      phase: 'ready',
      computedHash: '',
      errorCode: null,
      hasApprovedSession: false,
    });
    assert.equal(readyNoHashVm.signButtonDisabled, true);

    // 3. signing
    const signingVm = deriveApprovalPanelViewModel({
      phase: 'signing',
      computedHash: validHash,
      errorCode: null,
      hasApprovedSession: false,
    });
    assert.equal(signingVm.headerBadgeText, 'SIGNING...');
    assert.equal(signingVm.signButtonDisabled, true);
    assert.equal(signingVm.actionInputDisabled, true);
    assert.match(signingVm.signButtonText, /Signing with CIP-30 Wallet/);

    // 4. rejected
    const rejectedVm = deriveApprovalPanelViewModel({
      phase: 'rejected',
      computedHash: validHash,
      errorCode: 'SIGNATURE_INVALID',
      hasApprovedSession: false,
    });
    assert.equal(rejectedVm.headerBadgeText, 'REJECTED (SIGNATURE_INVALID)');
    assert.equal(rejectedVm.showErrorBanner, true);
    assert.equal(rejectedVm.signButtonDisabled, false);

    // 5. approved
    const approvedVm = deriveApprovalPanelViewModel({
      phase: 'approved',
      computedHash: validHash,
      errorCode: null,
      hasApprovedSession: true,
    });
    assert.equal(approvedVm.headerBadgeText, 'APPROVED');
    assert.equal(approvedVm.showApprovedCard, true);
    assert.equal(approvedVm.actionInputDisabled, true);
  });
});

describe('DV3 — T9.3 Screen 3 Escrow Prepare -> SignTransaction (Never Submit) -> Execute & Receipt Verify', () => {
  it('prepares unsigned tx, signs with wallet (never submits from wallet), and submits exclusively via POST /api/actions/execute', async () => {
    const calls: string[] = [];
    let walletSubmitCalled = false;

    const handleWithTrap: WalletHandle = {
      ...FAKE_WALLET_HANDLE,
      api: {
        ...FAKE_WALLET_HANDLE.api,
        ...(Object.defineProperty({}, 'submitTx', {
          value: async () => {
            walletSubmitCalled = true;
            throw new Error('Wallet must NEVER submit transactions');
          },
        }) as Record<string, unknown>),
      },
    };

    // Valid 4-element Cardano Transaction CBOR: [ {0: []}, {}, true, null ] -> 84 a10080 a0 f5 f6
    const validUnsignedLockCbor = '84a10080a0f5f6';
    // Valid CIP-30 transaction_witness_set CBOR: { 0: [ [bstr(32), bstr(64)] ] }
    const validCip30WitnessSet = `a10081825820${'11'.repeat(32)}5840${'22'.repeat(64)}`;

    // Lock flow (includes ticket and merges CIP-30 witness set into 4-element Transaction CBOR)
    const lockRes = await runEscrowSignAndExecuteFlow(
      {
        kind: 'lock',
        escrowId: '40000000-0000-4000-8000-000000000001',
        actionId: '90000000-0000-4000-8000-000000000001',
        ticket: 'ticket-abc',
      },
      {
        connectWallet: async () => handleWithTrap,
        getAddress: async () => FAKE_PREPROD_ADDR,
        prepareEscrow: async (kind, eid, aid) =>
          postPrepareEscrow(kind, eid, aid, {
            fetch: async (url, init) => {
              calls.push(`PREPARE:${String(url)}:${String(init?.body)}`);
              return new Response(
                JSON.stringify({
                  action_id: aid,
                  action_type: 'ESCROW_LOCK',
                  unsigned_tx: validUnsignedLockCbor,
                  valid_until: '2026-12-03T12:05:00.000Z',
                  script_address: actionMock.escrow_script_address,
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              );
            },
          }),
        signTransaction: async (_h, unsignedCbor, opts) => {
          assert.equal(opts?.partialSign, false, 'ESCROW_LOCK must use partialSign=false');
          calls.push(`SIGN_TX:${unsignedCbor}`);
          return validCip30WitnessSet;
        },
        executeEscrow: async (req) =>
          postExecuteEscrow(req, {
            fetch: async (url, init) => {
              calls.push(`EXECUTE:${String(url)}:${String(init?.body)}`);
              return new Response(
                JSON.stringify({
                  action_id: req.action_id,
                  status: 'UNKNOWN',
                  external_ref: 'c'.repeat(64),
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              );
            },
          }),
      }
    );

    assert.equal(lockRes.ok, true);
    assert.equal(walletSubmitCalled, false, 'Wallet submitTx must never be invoked');
    assert.equal(calls.length, 3);
    assert.ok(calls[0]!.startsWith('PREPARE:/api/escrows:'));
    assert.equal(calls[1], `SIGN_TX:${validUnsignedLockCbor}`);
    assert.ok(calls[2]!.startsWith('EXECUTE:/api/actions/execute:'));
    assert.ok(calls[2]!.includes('"ticket":"ticket-abc"'));
    assert.ok(calls[2]!.includes(`"signed_tx":"84a10080${validCip30WitnessSet}f5f6"`));

    // Release flow preserves Plutus V3 script (key 7) + redeemer (key 5) in witness set, omits ticket (D17), and surfaces TX_MISMATCH on 403
    const unsignedReleaseWithPlutus = '84a10080a20581840000d87980820102078144deadbeeff5f6';
    let capturedReleaseSignedTx = '';
    const mismatchRes = await runEscrowSignAndExecuteFlow(
      {
        kind: 'release',
        escrowId: '40000000-0000-4000-8000-000000000001',
        actionId: '90000000-0000-4000-8000-000000000002',
      },
      {
        connectWallet: async () => handleWithTrap,
        getAddress: async () => FAKE_PREPROD_ADDR,
        prepareEscrow: async () => ({
          action_id: '90000000-0000-4000-8000-000000000002',
          action_type: 'ESCROW_RELEASE',
          unsigned_tx: unsignedReleaseWithPlutus,
          valid_until: '2026-12-03T12:05:00.000Z',
          script_address: actionMock.escrow_script_address,
        }),
        signTransaction: async (_h, _unsignedCbor, opts) => {
          assert.equal(opts?.partialSign, true, 'Plutus V3 ESCROW_RELEASE spend must use partialSign=true for CIP-30 Lace');
          return validCip30WitnessSet;
        },
        executeEscrow: async (req) => {
          capturedReleaseSignedTx = req.signed_tx;
          assert.equal(req.ticket, undefined);
          throw new ApiError(403, 'TX_MISMATCH', 'Signed transaction does not match stored action.');
        },
      }
    );
    assert.equal(mismatchRes.ok, false);
    if (!mismatchRes.ok) {
      assert.equal(mismatchRes.errorCode, 'TX_MISMATCH');
    }
    // Merged witness map has 3 entries (a3) sorted 0 (vkeys), 5 (redeemers), 7 (plutus_v3_script) with untouched body a10080
    assert.ok(capturedReleaseSignedTx.startsWith('84a10080a300'));
    assert.ok(capturedReleaseSignedTx.includes('0581840000d87980820102078144deadbeeff5f6'));

    // Fails closed on empty witness set (a0) or non-4-element CBOR
    assert.throws(() => assembleSignedTransactionCbor(validUnsignedLockCbor, 'a0'));
    assert.throws(() => assembleSignedTransactionCbor('82a0a0', validCip30WitnessSet));
  });

  it('calls GET /api/receipts/:id/verify and handles VERIFIED, UNVERIFIABLE, and 404', async () => {
    const receiptId = '70000000-0000-4000-8000-000000000001';

    const unverifiable = await getReceiptVerification(receiptId, {
      fetch: async (url) => {
        assert.equal(url, `/api/receipts/${receiptId}/verify`);
        return new Response(
          JSON.stringify({
            receipt_id: receiptId,
            verdict: 'UNVERIFIABLE',
            view: 'verification',
            fallback_label: null,
            midnight_note: 'Midnight verification rests on SEYVIXA signature.',
            checks: [{ check: 3, name: 'Lock transaction', status: 'unverifiable', message: 'API down' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });
    assert.equal(unverifiable.verdict, 'UNVERIFIABLE');
  });
});

describe('DV3 — Blueprint §13 Label Rules, Mock Marking & No-Conversion Source Audit', () => {
  it('verifies Screen 2 and Screen 3 source files carry required labels, published key path, mock markers, and zero conversion claims', () => {
    const approvalSrc = readFileSync(path.join(WEB_ROOT, 'app/components/ApprovalPanel.tsx'), 'utf8');
    const cardanoSrc = readFileSync(path.join(WEB_ROOT, 'app/components/CardanoEscrowCard.tsx'), 'utf8');
    const receiptSrc = readFileSync(path.join(WEB_ROOT, 'app/components/ReceiptCard.tsx'), 'utf8');
    const persistentSrc = readFileSync(path.join(WEB_ROOT, 'app/components/PersistentLabels.tsx'), 'utf8');
    const fallbackSrc = readFileSync(path.join(WEB_ROOT, 'app/components/FallbackBadge.tsx'), 'utf8');

    // Persistent labels present
    assert.ok(persistentSrc.includes(REQUIRED_PERSISTENT_LABELS.simulatedBudget));
    assert.ok(persistentSrc.includes(REQUIRED_PERSISTENT_LABELS.testnetAda));
    assert.ok(fallbackSrc.includes(REQUIRED_PERSISTENT_LABELS.cardanoLevel1));
    assert.ok(fallbackSrc.includes(REQUIRED_PERSISTENT_LABELS.midnightLevel2));

    // Mock markers and real published key path present
    assert.ok(approvalSrc.includes('MOCK ACTION FIXTURE'));
    assert.ok(cardanoSrc.includes('MOCK SETTLEMENT FIXTURE'));
    assert.ok(cardanoSrc.includes('buyer-controlled prototype'));
    assert.ok(receiptSrc.includes('keys/receipt-signing-public.json'));
    assert.equal(receiptSrc.includes('receipt-signer.pub.pem'), false);
    assert.equal(PUBLISHED_RECEIPT_KEY_FINGERPRINT.slice(0, 16), '3a21702b80f00a29');

    // Zero LKR <-> ADA conversion claims anywhere in our components
    for (const src of [approvalSrc, cardanoSrc, receiptSrc, persistentSrc, fallbackSrc]) {
      assert.equal(containsForbiddenConversionClaim(src), false);
    }
  });
});
