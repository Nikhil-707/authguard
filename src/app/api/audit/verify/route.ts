import { z } from "zod";
import { auditEntrySchema, hashSchema, MAX_AUDIT_ENTRIES } from "../../../../engine/auditLedger";
import { apiResult, withReviewer } from "../../boundary";

export const runtime = "nodejs";

const input = z.strictObject({
  chainId: z.uuid(), entries: z.array(auditEntrySchema).min(1).max(MAX_AUDIT_ENTRIES),
  expectedHead: hashSchema.optional(),
});

export const POST = withReviewer(({ body, ledger, scope }) => {
  const parsed = input.safeParse(body);
  if (!parsed.success) return apiResult({ error: "INVALID_AUDIT_INPUT" }, 400);
  const { entries, chainId, expectedHead } = parsed.data;
  return apiResult(ledger.verifyLedgerIntegrity(entries, chainId, expectedHead, scope));
}, 750_000);
