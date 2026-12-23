"use client";

import { auditVerificationSchema, auditVerifyInputSchema, type AuditLogEntry } from "../contracts/audit";
import { demoTriageInputSchema, IDEMPOTENCY_HEADER, triageInputSchema, triageResponseSchema, type TriageResponse } from "../contracts/triage";
import { apiErrorSchema } from "../contracts/status";
import type { StructuredOverrides } from "../engine/clinicalParser";
import type { Simulation } from "../data/simulation";

export type { TriageResponse } from "../contracts/triage";

export function createTriageSession(reviewerToken?: string, chainId = crypto.randomUUID()) {
  let chain: readonly AuditLogEntry[] = [];
  let continuation: string | undefined;
  let pending = false;
  const headers = { "content-type": "application/json", ...(reviewerToken && { authorization: "Bearer " + reviewerToken }) };
  const getHead = () => chain.at(-1)?.hash ?? null;

  async function submit(input: {
    note: string; memberId?: string; form?: StructuredOverrides; appeal?: boolean;
    requestRef: string; expectedPolicyVersion?: string; presetId?: string; simulation?: Simulation; workspaceSlot?: number;
  }): Promise<TriageResponse> {
    if (pending) throw new Error("TRIAGE_ALREADY_PENDING");
    pending = true;
    try {
      const prevHash = getHead();
      const { presetId, simulation, workspaceSlot, note, memberId, form, ...submission } = input;
      const envelope = { ...submission, chainId, prevHash, clientIdempotencyCache: continuation };
      const payload = reviewerToken
        ? triageInputSchema.parse({ ...envelope, note, memberId, form })
        : demoTriageInputSchema.parse(simulation ? { ...envelope, simulation } : { ...envelope, presetId });
      const response = await fetch("/api/triage", {
        method: "POST", headers: { ...headers, [IDEMPOTENCY_HEADER]: input.requestRef,
          ...(workspaceSlot !== undefined && { "x-authguard-workspace-slot": String(workspaceSlot) }) },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const failure = apiErrorSchema.safeParse(await response.json().catch(() => null));
        throw new Error(failure.success ? failure.data.error : "TRIAGE_REQUEST_FAILED_" + response.status);
      }
      const result = triageResponseSchema.parse(await response.json());
      const entry = result.auditEntry;
      if (entry.chainId !== chainId || entry.requestRef !== input.requestRef) throw new Error("TRIAGE_RESPONSE_MISMATCH");
      const existing = chain[entry.sequence];
      if (existing) {
        if (existing.hash !== entry.hash) throw new Error("AUDIT_REPLAY_MISMATCH");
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

  function exportAudit() {
    return auditVerifyInputSchema.parse({ chainId, entries: chain, expectedHead: getHead() });
  }

  async function verify(simulateTamper = false) {
    const payload = exportAudit();
    if (simulateTamper) {
      const first = payload.entries[0];
      const firstDigit = first.hash[0] === "0" ? "1" : "0";
      payload.entries[0] = { ...first, hash: firstDigit + first.hash.slice(1) };
    }
    const response = await fetch("/api/audit/verify", {
      method: "POST", headers,
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error("AUDIT_VERIFICATION_FAILED_" + response.status);
    return auditVerificationSchema.parse(await response.json());
  }

  return { submit, verify, exportAudit, getHead, getEntries: () => chain.map((entry) => ({ ...entry, reasonCodes: [...entry.reasonCodes] })) };
}
