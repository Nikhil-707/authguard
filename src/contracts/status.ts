import { z } from "zod";
import { isDate } from "../domain/types.ts";
import { hashSchema } from "./audit.ts";

const date = z.string().refine(isDate);
const quantity = z.number().int().nonnegative();

export const healthResponseSchema = z.strictObject({
  status: z.enum(["ready", "setup_required", "degraded"]),
  mode: z.enum(["demo", "reviewer", "unconfigured"]),
  build: z.strictObject({ version: z.string(), id: z.string(), node: z.string() }),
  deterministicEngine: z.enum(["pass", "fail", "unavailable"]),
  policyRuleCount: quantity,
  auditChainIntegrity: z.enum(["pass", "fail", "unavailable"]),
  auditStorage: z.enum(["session_only", "initialization_pending", "persistent", "unavailable"]),
  zeroExternalApiDependencies: z.literal(true),
});

export const policiesResponseSchema = z.strictObject({
  asOf: date, version: hashSchema, activeCount: quantity,
  policies: z.array(z.strictObject({
    id: z.string(), payer: z.string(), code: z.string(), diagnoses: z.array(z.string()),
    from: date, through: date.optional(), minPt: quantity.optional(), neuroBypass: z.boolean().optional(),
    preventive: z.boolean().optional(), cap: quantity.optional(), period: z.string().optional(),
    rems: z.string().optional(), attendance: z.boolean().optional(), persistentSymptoms: z.boolean().optional(),
    advancedJointDisease: z.boolean().optional(), requiresObjectiveDeficit: z.boolean().optional(),
    action: z.enum(["REVIEW", "AUTO_APPROVE", "REJECT_OBSOLETE", "MANUAL_REVIEW"]),
    redirect: z.string().optional(), active: z.boolean(),
  })),
});

export type PoliciesResponse = z.infer<typeof policiesResponseSchema>;
export const apiErrorSchema = z.strictObject({ error: z.string() });
