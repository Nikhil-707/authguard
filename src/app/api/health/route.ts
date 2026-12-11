import { createAuditLedger } from "../../../engine/auditLedger";
import { z } from "zod";
import { healthResponseSchema } from "../../../contracts/status";
import { apiResult, withPublicRateLimit } from "../boundary";
import { loadFixtures } from "../../../data/fixtures";

export const runtime = "nodejs";

const querySchema = z.strictObject({});

export const GET = withPublicRateLimit((request) => {
  if (!querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams)).success) {
    return apiResult({ error: "INVALID_HEALTH_QUERY" }, 400);
  }
  try {
    loadFixtures();
    const configured = (process.env.AUTHGUARD_REVIEWER_TOKEN?.length ?? 0) >= 32;
    const key = process.env.AUTHGUARD_AUDIT_PRIVATE_KEY;
    if (key && configured) createAuditLedger(key.replace(/\\n/g, "\n"));
    return apiResult(healthResponseSchema.parse({ status: key && configured ? "ready" : "setup_required" }));
  } catch {
    return apiResult({ status: "degraded", error: "HEALTH_CHECK_FAILED" }, 503);
  }
});
