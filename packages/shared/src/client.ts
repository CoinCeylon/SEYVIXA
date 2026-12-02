// packages/shared/src/client.ts — Typed HTTP Client for SEYVIXA Gateway API (T9.9, Blueprint §4.3, §7)
// Provides type-safe request serialization and response validation for Screen 1 and client components.

import {
  createProcurementRequestSchema,
  createQuoteRequestSchema,
  procurementDetailResponseSchema,
  type CreateProcurementRequest,
  type CreateQuoteRequest,
  type ProcurementDetailResponse,
} from "./procurement-api.ts";
import { procurementSchema, supplierQuoteSchema, type Procurement, type SupplierQuote } from "./tables.ts";

export type ApiClientOptions = {
  baseUrl?: string;
  fetch?: typeof fetch;
  headers?: Record<string, string>;
  credentials?: "include" | "omit" | "same-origin";
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function createApiClient(options: ApiClientOptions = {}) {
  const baseUrl = (options.baseUrl ?? "").replace(/\/+$/, "");
  const chosenFetch = options.fetch ?? (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : undefined);

  if (!chosenFetch) {
    throw new Error("fetch is not available in the current environment.");
  }
  const activeFetch = chosenFetch;

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const headers = {
      "Content-Type": "application/json",
      ...options.headers,
      ...init?.headers,
    };

    const res = await activeFetch(url, {
      credentials: options.credentials ?? "same-origin",
      ...init,
      headers,
    });

    const isJson = res.headers.get("content-type")?.includes("application/json");
    const data = isJson ? await res.json() : await res.text();

    if (!res.ok) {
      const errCode = (data && typeof data === "object" && "error" in data) ? String(data.error) : `HTTP_${res.status}`;
      const errMsg = (data && typeof data === "object" && "message" in data) ? String(data.message) : errCode;
      throw new ApiError(res.status, errCode, errMsg, data);
    }

    return data as T;
  }

  return {
    async createProcurement(input: CreateProcurementRequest): Promise<Procurement> {
      const parsed = createProcurementRequestSchema.parse(input);
      const data = await request<unknown>("/api/procurements", {
        method: "POST",
        body: JSON.stringify(parsed),
      });
      return procurementSchema.parse(data);
    },

    async getProcurement(id: string): Promise<ProcurementDetailResponse> {
      const data = await request<unknown>(`/api/procurements/${encodeURIComponent(id)}`, {
        method: "GET",
      });
      return procurementDetailResponseSchema.parse(data);
    },

    async createQuote(input: CreateQuoteRequest): Promise<SupplierQuote> {
      const parsed = createQuoteRequestSchema.parse(input);
      const data = await request<unknown>("/api/quotes", {
        method: "POST",
        body: JSON.stringify(parsed),
      });
      return supplierQuoteSchema.parse(data);
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
