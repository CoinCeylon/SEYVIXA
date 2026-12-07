export type AgentStatus = 'active' | 'suspended' | 'pending' | 'disconnected';
export type AgentType = 'External LLM' | 'Custom Autonomous' | 'Procurement Agent' | 'Workflow Subagent' | 'Data Pipeline';
export type ProviderType = 'OpenAI' | 'Anthropic' | 'Google Gemini' | 'MCP Server' | 'A2A Protocol' | 'Custom Enterprise';

export interface Agent {
  id: string;
  name: string;
  provider: ProviderType;
  type: AgentType;
  status: AgentStatus;
  permissionLevel: 'Restricted' | 'Standard' | 'Elevated' | 'Admin';
  spendingLimitLKR: number;
  currentSpendLKR: number;
  lastActive: string;
  actionCount: number;
  avatarColor: string;
  description: string;
  createdDate: string;
  allowedActions: string[];
  blockedActionsCount: number;
}

export type PassportStatus = 'active' | 'expired' | 'revoked' | 'pending_renewal';

export interface PermissionPassport {
  id: string;
  passportNumber: string;
  agentId: string;
  agentName: string;
  permissions: string[];
  spendingLimitLKR: number;
  currentUsageLKR: number;
  expiryDate: string;
  requiresHumanApprovalAboveLKR: number;
  status: PassportStatus;
  issuedAt: string;
  delegationAllowed: boolean;
  zkProofRef: string;
}

export type ActionValidationResult = 'ALLOW' | 'BLOCK' | 'APPROVAL';

export interface SecurityEvent {
  id: string;
  timestamp: string;
  agentId: string;
  agentName: string;
  actionType: string;
  targetResource: string;
  costLKR?: number;
  result: ActionValidationResult;
  riskScore: number; // 0-100
  reason: string;
  ruleViolated?: string;
  intentDriftScore: number; // 0-100%
  approvalStatus?: 'pending' | 'approved' | 'rejected';
}

export interface SupplierOffer {
  id: string;
  name: string;
  rating: number;
  priceLKR: number;
  deliveryDays: number;
  complianceScore: number;
  isRecommended: boolean;
  notes: string;
  verifiedMerchant: boolean;
}

export interface ProcurementTask {
  id: string;
  title: string;
  description: string;
  budgetLKR: number;
  assignedAgent: string;
  status: 'researching' | 'negotiating' | 'awaiting_approval' | 'escrow_locked' | 'completed' | 'blocked';
  createdDate: string;
  suppliers: SupplierOffer[];
  selectedSupplierId?: string;
  totalSavedLKR?: number;
  guardianCheck: 'PASSED' | 'WARNING' | 'FLAGGED';
}

export interface MoneyGuardTransaction {
  id: string;
  txHash: string;
  agentName: string;
  merchant: string;
  amountLKR: number;
  category: string;
  timestamp: string;
  status: 'Authorized' | 'Blocked' | 'Held in Escrow' | 'Flagged Duplicate';
  limitExceeded?: boolean;
  requiresReview?: boolean;
  cardanoProofHash?: string;
}

export interface EscrowContract {
  id: string;
  contractId: string;
  title: string;
  agentName: string;
  supplier: string;
  amountLKR: number;
  status: 'Locked in Escrow' | 'Released' | 'Refunded' | 'Disputed';
  network: 'Cardano Testnet (Preprod)';
  cardanoScriptAddress: string;
  txHash: string;
  conditions: {
    id: string;
    description: string;
    met: boolean;
    verificationType: 'Proof-to-Release' | 'Midnight ZK Credential' | 'Human Inspection';
  }[];
  lockedAt: string;
  autoReleaseDeadline: string;
}

export interface PrivacyCredential {
  id: string;
  credentialName: string;
  category: 'Enterprise Identity' | 'Credit Rating' | 'KYC Authority' | 'Corporate Tax ID';
  protocol: 'Midnight ZK (Zero-Knowledge)';
  issuer: string;
  publicVerificationHash: string;
  disclosedAttributes: string[];
  hiddenProtectedAttributes: string[];
  status: 'Verified Valid' | 'Revoked' | 'Refreshed';
  lastProofGenerated: string;
}

export interface TrustReplayItem {
  id: string;
  timestamp: string;
  agentId: string;
  agentName: string;
  requestedPermission: string;
  validationResult: ActionValidationResult;
  executionResult: 'Success' | 'Halted' | 'Overridden' | 'Timed Out';
  cardanoTxHash?: string;
  midnightProofHash?: string;
  details: string;
  category: 'Security' | 'Commerce' | 'Authority' | 'Privacy';
}

export interface ProofPackReport {
  id: string;
  reportCode: string;
  title: string;
  dateGenerated: string;
  agentsAuditedCount: number;
  totalActionsEvaluated: number;
  violationsPrevented: number;
  blockchainAnchorHash: string;
  verifiedOnMidnight: boolean;
  fileSize: string;
}
