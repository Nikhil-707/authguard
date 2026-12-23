import { z } from "zod";
import { isDate, verdicts } from "../domain/types.ts";
import { diagnosisPattern, procedurePattern } from "../engine/clinicalParser.ts";
import { redactionCategories } from "../security/phiFirewall.ts";
import { auditEntrySchema, hashSchema } from "./audit.ts";
import { stage3Presets } from "../data/presets.ts";
import { simulationSchema } from "../data/simulation.ts";

const submissionFields = {
  appeal: z.boolean().optional(),
  chainId: z.uuid(), requestRef: z.uuid(),
  prevHash: hashSchema.nullable().optional(), expectedPolicyVersion: hashSchema.optional(),
  clientIdempotencyCache: z.string().min(1).max(20_000).optional(),
};

export const demoTriageInputSchema = z.union([
  z.strictObject({ ...submissionFields, presetId: z.enum(stage3Presets.map(({ id }) => id)) }),
  z.strictObject({ ...submissionFields, simulation: simulationSchema }),
]);

export const triageInputSchema = z.strictObject({
  note: z.string().max(24_000).refine((note) => note.trim().length > 0),
  memberId: z.string().trim().regex(/^[\w-]{1,40}$/).optional(),
  form: z.strictObject({
    serviceDate: z.string().refine(isDate).optional(),
    payer: z.string().trim().min(1).max(100).optional(),
    procedure: z.string().trim().toUpperCase().regex(procedurePattern).optional(),
    diagnoses: z.array(z.string().trim().toUpperCase().regex(diagnosisPattern)).min(1).max(16).optional(),
    units: z.number().int().positive().optional(),
  }).optional(),
  ...submissionFields,
});

const offset = z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]);
const criterion = z.strictObject({
  code: z.string(), status: z.enum(["pass", "fail", "waived", "unknown", "skipped"]),
  evidence: offset.optional(),
});
const redirect = z.strictObject({ verdict: z.literal("OBSOLETE_CODE_REDIRECT"), suggestedCode: z.string().optional() });
const date = z.string().refine(isDate);
export const triageResponseSchema = z.strictObject({
  auditEntry: auditEntrySchema, clientIdempotencyCache: z.string().min(1).max(20_000), replayed: z.boolean(),
  storage: z.enum(["session_only", "synced", "sync_unavailable"]),
  determination: z.strictObject({
    verdict: z.enum(verdicts), policyVersion: hashSchema, ruleId: z.string().optional(), redirect: redirect.optional(),
    eligibility: z.enum(["covered", "terminated", "not_yet_effective", "unresolved", "not_evaluated"]),
    criteria: z.array(criterion),
    clinicalPreview: z.strictObject({
      verdict: z.literal("DOCUMENTATION_DEFICIENT"), criteria: z.array(criterion),
    }).optional(),
  }),
  redactionManifest: z.strictObject({
    redactions: z.array(z.strictObject({
      category: z.enum(redactionCategories), replacement: z.string(), originalRange: offset, sanitizedRange: offset,
    })),
  }),
  packet: z.strictObject({
    kind: z.enum(["PROVIDER_RFI", "CRITERIA_SUMMARY"]), checklist: z.array(z.string()), letter: z.string(),
  }).optional(),
  review: z.strictObject({
    serviceDate: date.optional(),
    coverage: z.strictObject({ effective: date, termination: date }).optional(),
    policy: z.strictObject({
      payer: z.string(), override: z.boolean(), minPt: z.number().optional(),
      cap: z.number().optional(), period: z.string().optional(),
    }).optional(),
    completedPtWeeks: z.number().optional(), units: z.number().optional(),
  }).optional(),
});
export type TriageResponse = z.infer<typeof triageResponseSchema>;
export const idempotencyKeySchema = z.string().regex(/^[A-Za-z0-9._~-]{1,128}$/);
export const IDEMPOTENCY_HEADER = "Idempotency-Key";
