import { z } from "zod";
import { verdicts } from "../domain/types.ts";

export const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const MAX_AUDIT_ENTRIES = 500;
const idSchema = z.uuid();
const auditEntryFields = {
  chainId: idSchema, sequence: z.number().int().nonnegative(),
  prevHash: hashSchema.nullable(), requestRef: idSchema,
  verdict: z.enum(verdicts),
  policyVersion: hashSchema, ruleId: z.string().regex(/^[RS]\d{2}$/).optional(),
  reasonCodes: z.array(z.string().regex(/^[A-Z_]{2,64}$/)).max(30),
  keyId: z.string().regex(/^[a-f0-9]{16}$/), hash: hashSchema, signature: z.string().regex(/^[\w-]{86}$/),
};
export const auditEntrySchema = z.discriminatedUnion("schemaVersion", [
  z.strictObject({ schemaVersion: z.literal(1), ...auditEntryFields }),
  z.strictObject({ schemaVersion: z.literal(2), scopeBinding: hashSchema, ...auditEntryFields }),
  z.strictObject({ schemaVersion: z.literal(3), scopeBinding: hashSchema, operationBinding: hashSchema, ...auditEntryFields }),
]);
export type AuditLogEntry = z.infer<typeof auditEntrySchema>;

export const auditVerifyInputSchema = z.strictObject({
  chainId: idSchema, entries: z.array(auditEntrySchema).min(1).max(MAX_AUDIT_ENTRIES),
  expectedHead: hashSchema.optional(),
});

export const auditVerificationSchema = z.strictObject({
  valid: z.boolean(), head: hashSchema.nullable(),
  failedIndex: z.number().int().nonnegative().optional(),
  reason: z.enum(["INVALID_AUDIT_ENTRY", "AUDIT_SCOPE_MISMATCH", "EXPECTED_HEAD_MISMATCH"]).optional(),
});
