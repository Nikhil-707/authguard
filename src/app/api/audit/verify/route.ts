import { z } from "zod";
import { auditEntrySchema, hashSchema } from "../../../../engine/auditLedger";
import { apiResult, withReviewer } from "../../boundary";

export const runtime = "nodejs";

const input = z.strictObject({
  chainId: z.uuid(), entries: z.array(auditEntrySchema).min(1).max(500),
  expectedHead: hashSchema.optional(),
});

export const POST = withReviewer(({ body, ledger }) => {
  const parsed = input.safeParse(body);
  if (!parsed.success) return apiResult({ error: "INVALID_AUDIT_INPUT" }, 400);
  const { entries, chainId, expectedHead } = parsed.data;
  return apiResult(ledger.verifyLedgerIntegrity(entries, chainId, expectedHead));
}, 750_000);
