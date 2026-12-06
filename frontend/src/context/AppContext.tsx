import React, { createContext, useContext, useState, useEffect } from 'react';
import { 
  Agent, 
  PermissionPassport, 
  SecurityEvent, 
  ProcurementTask, 
  MoneyGuardTransaction, 
  EscrowContract, 
  PrivacyCredential, 
  TrustReplayItem, 
  ProofPackReport 
} from '../types';
import { 
  INITIAL_AGENTS, 
  INITIAL_PASSPORTS, 
  INITIAL_SECURITY_EVENTS, 
  INITIAL_PROCUREMENT_TASKS, 
  INITIAL_MONEYGUARD_TRANSACTIONS, 
  INITIAL_ESCROW_CONTRACTS, 
  INITIAL_PRIVACY_CREDENTIALS, 
  INITIAL_TRUST_REPLAY, 
  INITIAL_PROOF_PACKS 
} from '../data/mockData';
import { toast } from 'sonner';
import confetti from 'canvas-confetti';

interface AppContextType {
  agents: Agent[];
  passports: PermissionPassport[];
  securityEvents: SecurityEvent[];
  procurementTasks: ProcurementTask[];
  transactions: MoneyGuardTransaction[];
  escrowContracts: EscrowContract[];
  privacyCredentials: PrivacyCredential[];
  trustReplay: TrustReplayItem[];
  proofPacks: ProofPackReport[];
  
  // Actions
  addAgent: (agent: Omit<Agent, 'id' | 'createdDate' | 'actionCount' | 'blockedActionsCount' | 'currentSpendLKR'>) => void;
  updateAgentStatus: (agentId: string, status: Agent['status']) => void;
  deleteAgent: (agentId: string) => void;
  createPassport: (passport: Omit<PermissionPassport, 'id' | 'passportNumber' | 'issuedAt' | 'currentUsageLKR' | 'zkProofRef'>) => void;
  approveSecurityEvent: (eventId: string) => void;
  rejectSecurityEvent: (eventId: string) => void;
  releaseEscrow: (contractId: string) => void;
  addProcurementTask: (task: Omit<ProcurementTask, 'id' | 'createdDate' | 'status' | 'guardianCheck' | 'suppliers'>) => void;
  resetDemoData: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [agents, setAgents] = useState<Agent[]>(() => {
    const saved = localStorage.getItem('seyvixa_agents');
    return saved ? JSON.parse(saved) : INITIAL_AGENTS;
  });

  const [passports, setPassports] = useState<PermissionPassport[]>(() => {
    const saved = localStorage.getItem('seyvixa_passports');
    return saved ? JSON.parse(saved) : INITIAL_PASSPORTS;
  });

  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>(() => {
    const saved = localStorage.getItem('seyvixa_security');
    return saved ? JSON.parse(saved) : INITIAL_SECURITY_EVENTS;
  });

  const [procurementTasks, setProcurementTasks] = useState<ProcurementTask[]>(() => {
    const saved = localStorage.getItem('seyvixa_procurement');
    return saved ? JSON.parse(saved) : INITIAL_PROCUREMENT_TASKS;
  });

  const [transactions, setTransactions] = useState<MoneyGuardTransaction[]>(() => {
    const saved = localStorage.getItem('seyvixa_transactions');
    return saved ? JSON.parse(saved) : INITIAL_MONEYGUARD_TRANSACTIONS;
  });

  const [escrowContracts, setEscrowContracts] = useState<EscrowContract[]>(() => {
    const saved = localStorage.getItem('seyvixa_escrow');
    return saved ? JSON.parse(saved) : INITIAL_ESCROW_CONTRACTS;
  });

  const [privacyCredentials, setPrivacyCredentials] = useState<PrivacyCredential[]>(() => {
    const saved = localStorage.getItem('seyvixa_privacy');
    return saved ? JSON.parse(saved) : INITIAL_PRIVACY_CREDENTIALS;
  });

  const [trustReplay, setTrustReplay] = useState<TrustReplayItem[]>(() => {
    const saved = localStorage.getItem('seyvixa_replay');
    return saved ? JSON.parse(saved) : INITIAL_TRUST_REPLAY;
  });

  const [proofPacks, setProofPacks] = useState<ProofPackReport[]>(() => {
    const saved = localStorage.getItem('seyvixa_proofpacks');
    return saved ? JSON.parse(saved) : INITIAL_PROOF_PACKS;
  });

  // Sync to localStorage
  useEffect(() => {
    localStorage.setItem('seyvixa_agents', JSON.stringify(agents));
  }, [agents]);

  useEffect(() => {
    localStorage.setItem('seyvixa_passports', JSON.stringify(passports));
  }, [passports]);

  useEffect(() => {
    localStorage.setItem('seyvixa_security', JSON.stringify(securityEvents));
  }, [securityEvents]);

  useEffect(() => {
    localStorage.setItem('seyvixa_escrow', JSON.stringify(escrowContracts));
  }, [escrowContracts]);

  const addAgent = (data: Omit<Agent, 'id' | 'createdDate' | 'actionCount' | 'blockedActionsCount' | 'currentSpendLKR'>) => {
    const newAgent: Agent = {
      ...data,
      id: `agt-${Date.now().toString().slice(-4)}`,
      createdDate: new Date().toISOString().split('T')[0],
      actionCount: 0,
      blockedActionsCount: 0,
      currentSpendLKR: 0,
    };
    setAgents(prev => [newAgent, ...prev]);
    toast.success(`Agent "${newAgent.name}" connected successfully.`);
  };

  const updateAgentStatus = (agentId: string, status: Agent['status']) => {
    setAgents(prev => prev.map(a => a.id === agentId ? { ...a, status } : a));
    const agent = agents.find(a => a.id === agentId);
    toast.info(`Agent "${agent?.name || agentId}" status updated to ${status}.`);
  };

  const deleteAgent = (agentId: string) => {
    const agent = agents.find(a => a.id === agentId);
    setAgents(prev => prev.filter(a => a.id !== agentId));
    toast.warning(`Agent "${agent?.name || agentId}" disconnected and revoked.`);
  };

  const createPassport = (data: Omit<PermissionPassport, 'id' | 'passportNumber' | 'issuedAt' | 'currentUsageLKR' | 'zkProofRef'>) => {
    const randomHex = Math.random().toString(16).substring(2, 10);
    const newPassport: PermissionPassport = {
      ...data,
      id: `pass-${Date.now().toString().slice(-4)}`,
      passportNumber: `SEY-PASS-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      issuedAt: new Date().toISOString().split('T')[0],
      currentUsageLKR: 0,
      zkProofRef: `mid_zk_0x${randomHex}...88a`,
    };
    setPassports(prev => [newPassport, ...prev]);
    toast.success(`Permission Passport ${newPassport.passportNumber} issued with Midnight ZK proof.`);
  };

  const approveSecurityEvent = (eventId: string) => {
    const event = securityEvents.find(e => e.id === eventId);
    if (!event) return;

    setSecurityEvents(prev => prev.map(e => e.id === eventId ? { ...e, approvalStatus: 'approved', result: 'ALLOW' } : e));
    
    // Add to TrustReplay
    const newReplayItem: TrustReplayItem = {
      id: `tr-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString(),
      agentId: event.agentId,
      agentName: event.agentName,
      requestedPermission: event.actionType,
      validationResult: 'ALLOW',
      executionResult: 'Success',
      details: `Human-in-the-loop approved action: ${event.reason}`,
      category: 'Authority',
      cardanoTxHash: `cardano_preprod_tx_${Math.random().toString(16).slice(2, 12)}`,
    };
    setTrustReplay(prev => [newReplayItem, ...prev]);

    confetti({
      particleCount: 40,
      spread: 60,
      origin: { y: 0.8 }
    });
    toast.success(`Action approved! Cryptographic authorization published to Cardano ledger.`);
  };

  const rejectSecurityEvent = (eventId: string) => {
    setSecurityEvents(prev => prev.map(e => e.id === eventId ? { ...e, approvalStatus: 'rejected', result: 'BLOCK' } : e));
    toast.error(`Action blocked. Agent execution halted immediately.`);
  };

  const releaseEscrow = (contractId: string) => {
    setEscrowContracts(prev => prev.map(c => {
      if (c.id === contractId) {
        return {
          ...c,
          status: 'Released',
          conditions: c.conditions.map(cond => ({ ...cond, met: true }))
        };
      }
      return c;
    }));
    
    confetti({
      particleCount: 50,
      spread: 70,
      origin: { y: 0.7 }
    });
    toast.success(`Proof-to-Release validated! Cardano smart contract funds unlocked and transferred.`);
  };

  const addProcurementTask = (taskData: Omit<ProcurementTask, 'id' | 'createdDate' | 'status' | 'guardianCheck' | 'suppliers'>) => {
    const newTask: ProcurementTask = {
      ...taskData,
      id: `task-${Date.now().toString().slice(-4)}`,
      createdDate: new Date().toISOString().split('T')[0],
      status: 'researching',
      guardianCheck: 'PASSED',
      suppliers: [
        {
          id: `sup-${Date.now()}-1`,
          name: 'Verified Vendor Central LK',
          rating: 4.8,
          priceLKR: Math.floor(taskData.budgetLKR * 0.92),
          deliveryDays: 3,
          complianceScore: 97,
          isRecommended: true,
          notes: 'Auto-matched via DealSwarm procurement algorithm.',
          verifiedMerchant: true,
        },
        {
          id: `sup-${Date.now()}-2`,
          name: 'Alternative Supply Solutions',
          rating: 4.2,
          priceLKR: Math.floor(taskData.budgetLKR * 1.15),
          deliveryDays: 5,
          complianceScore: 84,
          isRecommended: false,
          notes: 'Exceeds budget cap. Guarded by MoneyGuard.',
          verifiedMerchant: false,
        }
      ]
    };
    setProcurementTasks(prev => [newTask, ...prev]);
    toast.success(`Procurement task "${newTask.title}" initiated on DealSwarm.`);
  };

  const resetDemoData = () => {
    localStorage.clear();
    setAgents(INITIAL_AGENTS);
    setPassports(INITIAL_PASSPORTS);
    setSecurityEvents(INITIAL_SECURITY_EVENTS);
    setProcurementTasks(INITIAL_PROCUREMENT_TASKS);
    setTransactions(INITIAL_MONEYGUARD_TRANSACTIONS);
    setEscrowContracts(INITIAL_ESCROW_CONTRACTS);
    setPrivacyCredentials(INITIAL_PRIVACY_CREDENTIALS);
    setTrustReplay(INITIAL_TRUST_REPLAY);
    setProofPacks(INITIAL_PROOF_PACKS);
    toast.info('Demo data restored to initial state.');
  };

  return (
    <AppContext.Provider value={{
      agents,
      passports,
      securityEvents,
      procurementTasks,
      transactions,
      escrowContracts,
      privacyCredentials,
      trustReplay,
      proofPacks,
      addAgent,
      updateAgentStatus,
      deleteAgent,
      createPassport,
      approveSecurityEvent,
      rejectSecurityEvent,
      releaseEscrow,
      addProcurementTask,
      resetDemoData
    }}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
