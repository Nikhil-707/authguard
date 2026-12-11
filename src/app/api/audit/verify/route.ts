import { auditVerificationSchema, auditVerifyInputSchema } from "../../../../contracts/audit";
import { apiResult, VERIFY_BODY_LIMIT, withReviewer } from "../../boundary";

export const runtime = "nodejs";

export const POST = withReviewer(({ body, ledger, scope }) => {
  const parsed = auditVerifyInputSchema.safeParse(body);
  if (!parsed.success) return apiResult({ error: "INVALID_AUDIT_INPUT" }, 400);
  const { entries, chainId, expectedHead } = parsed.data;
  return apiResult(auditVerificationSchema.parse(ledger.verifyLedgerIntegrity(entries, chainId, expectedHead, scope)));
}, VERIFY_BODY_LIMIT);
