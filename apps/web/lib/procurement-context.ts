'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchProcurementWithFallback, type ProcurementDetailResponse } from './api';
import { describeGatewayError } from './gateway-status';

export const DEFAULT_PROCUREMENT_ID = '40000000-0000-4000-8000-000000000001';
const STORAGE_KEY = 'seyvixa-procurement-id';

export interface ActiveProcurementState {
  procurementId: string;
  setProcurementId: (id: string) => void;
  clearProcurement: () => void;
  detail: ProcurementDetailResponse | null;
  source: 'api' | 'mock' | null;
  loading: boolean;
  error: string | null;
  signedOut: boolean;
  refresh: () => void;
}

/**
 * Shared active-procurement loader for AI module pages and /ai overview.
 * Scopes honestly to a single procurement (no list-procurements endpoint exists in apps/api).
 */
export function useActiveProcurement(): ActiveProcurementState {
  const [procurementId, setProcurementIdState] = useState<string>('');
  const [initialized, setInitialized] = useState(false);
  const [detail, setDetail] = useState<ProcurementDetailResponse | null>(null);
  const [source, setSource] = useState<'api' | 'mock' | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('procurement_id')?.trim();
      const fromStorage = window.sessionStorage.getItem(STORAGE_KEY)?.trim();
      const initial = fromUrl || fromStorage || DEFAULT_PROCUREMENT_ID;
      setProcurementIdState(initial);
    } catch {
      setProcurementIdState(DEFAULT_PROCUREMENT_ID);
    } finally {
      setInitialized(true);
    }
  }, []);

  const load = useCallback(async (id: string) => {
    if (!id) {
      setDetail(null);
      setSource(null);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchProcurementWithFallback(id);
      if (
        res.source === 'mock' &&
        res.error &&
        res.error.includes('404') &&
        id !== DEFAULT_PROCUREMENT_ID
      ) {
        // Stale procurement ID (e.g. after switching databases) — auto-recover to the default procurement.
        try {
          window.sessionStorage.removeItem(STORAGE_KEY);
        } catch {
          // ignore
        }
        setProcurementIdState(DEFAULT_PROCUREMENT_ID);
        return;
      }
      if (res.source !== 'api') {
        // Never render hardcoded mock fixtures in the live UI — only show real database data or an error.
        setDetail(null);
        setSource(null);
        setError(res.error ?? 'Could not reach the database gateway.');
        return;
      }
      setDetail(res.data);
      setSource('api');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialized) return;
    void load(procurementId);
  }, [initialized, procurementId, load]);

  const setProcurementId = useCallback((nextId: string) => {
    const trimmed = nextId.trim();
    setProcurementIdState(trimmed);
    try {
      if (trimmed) window.sessionStorage.setItem(STORAGE_KEY, trimmed);
      else window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const clearProcurement = useCallback(() => {
    setProcurementId('');
  }, [setProcurementId]);

  const signedOut = error !== null && describeGatewayError(error).problem === 'signed-out';

  return {
    procurementId,
    setProcurementId,
    clearProcurement,
    detail,
    source,
    loading,
    error,
    signedOut,
    refresh: () => void load(procurementId),
  };
}
