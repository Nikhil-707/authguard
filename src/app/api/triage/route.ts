import { z } from "zod";
import { loadFixtures } from "../../../data/fixtures";
import { syncAuditReceipt } from "../../../data/auditStore";
import { isDate } from "../../../domain/types";
import { hashSchema } from "../../../engine/auditLedger";
import { diagnosisPattern, procedurePattern } from "../../../engine/clinicalParser";
import { assessIntake } from "../../../engine/triage";
import { apiResult, withReviewer } from "../boundary";

export const runtime = "nodejs";

const input = z.strictObject({
  note: z.string().max(24_000).refine((note) => note.trim().length > 0),
  memberId: z.string().trim().regex(/^[\w-]{1,40}$/).optional(),
  form: z.strictObject({
    serviceDate: z.string().refine(isDate).optional(),
    payer: z.string().trim().min(1).max(100).optional(),
    procedure: z.string().trim().toUpperCase().regex(procedurePattern).optional(),
    diagnoses: z.array(z.string().trim().toUpperCase().regex(diagnosisPattern)).min(1).max(16).optional(),
    units: z.number().int().positive().optional(),
  }).optional(),
  appeal: z.boolean().optional(),
  chainId: z.uuid(), requestRef: z.uuid(),
  prevHash: hashSchema.nullable().optional(), expectedPolicyVersion: hashSchema.optional(),
  clientIdempotencyCache: z.string().min(1).max(20_000).optional(),
});

export const POST = withReviewer(({ body, ledger, scope }) => {
  const parsed = input.safeParse(body);
  if (!parsed.success) return apiResult({ error: "INVALID_TRIAGE_INPUT" }, 400);
  const { note, memberId, form, appeal, chainId, requestRef, prevHash, clientIdempotencyCache, expectedPolicyVersion } = parsed.data;
  const fixtures = loadFixtures();
  if (expectedPolicyVersion && expectedPolicyVersion !== fixtures.version) {
    return apiResult({ error: "POLICY_VERSION_CONFLICT" }, 409);
  }
  const result = assessIntake({ note, memberId, form, appeal }, fixtures);
  const audit = ledger.append({
    chainId, requestRef, prevHash, token: clientIdempotencyCache, scope,
    fingerprint: ledger.fingerprint({ note, memberId, form, appeal, chainId, scope, policyVersion: fixtures.version }),
    determination: result.determination,
  });
  return apiResult({ ...result, ...audit, storage: syncAuditReceipt(audit.auditEntry, scope) });
}, 180_000);
