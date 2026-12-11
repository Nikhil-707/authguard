"use client";

import type { AuditLogEntry } from "../engine/auditLedger";
import type { StructuredOverrides } from "../engine/clinicalParser";
import type { TriageDetermination } from "../domain/types";
import type { RedactionManifest } from "../security/phiFirewall";
import type { assessIntake } from "../engine/triage";

export interface TriageResponse {
  auditEntry: AuditLogEntry;
  clientIdempotencyCache: string;
  replayed: boolean;
  determination: TriageDetermination;
  redactionManifest: RedactionManifest;
  review?: ReturnType<typeof assessIntake>["review"];
  storage: "session_only" | "synced" | "sync_unavailable";
  packet?: { kind: string; checklist: string[]; letter: string };
}

export function createTriageSession(reviewerToken: string, chainId = crypto.randomUUID()) {
  let chain: readonly AuditLogEntry[] = [];
  let continuation: string | undefined;
  let pending = false;
  const headers = { "content-type": "application/json", authorization: "Bearer " + reviewerToken };
  const getHead = () => chain.at(-1)?.hash ?? null;

  async function submit(input: {
    note: string; memberId?: string; form?: StructuredOverrides; appeal?: boolean;
    requestRef: string;
  }): Promise<TriageResponse> {
    if (pending) throw new Error("TRIAGE_ALREADY_PENDING");
    pending = true;
    try {
      const prevHash = getHead();
      const response = await fetch("/api/triage", {
        method: "POST", headers,
        body: JSON.stringify({ ...input, chainId, prevHash, clientIdempotencyCache: continuation }),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(typeof failure?.error === "string" ? failure.error : "TRIAGE_REQUEST_FAILED_" + response.status);
      }
      const result: TriageResponse = await response.json();
      const entry = result.auditEntry;
      if (entry.chainId !== chainId || entry.requestRef !== input.requestRef) throw new Error("TRIAGE_RESPONSE_MISMATCH");
      if (result.replayed) {
        if (chain[entry.sequence]?.hash !== entry.hash) throw new Error("AUDIT_REPLAY_MISMATCH");
      } else {
        if (entry.prevHash !== prevHash || entry.sequence !== chain.length) throw new Error("AUDIT_CHAIN_MISMATCH");
        chain = [...chain, entry];
      }
      continuation = result.clientIdempotencyCache;
      return result;
    } finally {
      pending = false;
    }
  }

  async function verify() {
    if (!chain.length) throw new Error("AUDIT_CHAIN_EMPTY");
    const response = await fetch("/api/audit/verify", {
      method: "POST", headers,
      body: JSON.stringify({ chainId, entries: chain, expectedHead: getHead() }),
    });
    if (!response.ok) throw new Error("AUDIT_VERIFICATION_FAILED_" + response.status);
    return response.json() as Promise<{ valid: boolean; head: string | null; failedIndex?: number; reason?: string }>;
  }

  return { submit, verify, getHead, getEntries: () => chain.map((entry) => ({ ...entry, reasonCodes: [...entry.reasonCodes] })) };
}
