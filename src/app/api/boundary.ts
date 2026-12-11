import { createHash, timingSafeEqual } from "node:crypto";
import { AuditConflict, createAuditLedger } from "../../engine/auditLedger";

const sha = (value: string) => createHash("sha256").update(value).digest();
const headers = { "cache-control": "no-store" };

export function apiResult(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}

export function withReviewer(handler: (context: {
  body: unknown; ledger: ReturnType<typeof createAuditLedger>; scope: string;
}) => Response, limit: number) {
  return async function POST(request: Request) {
    const credential = process.env.AUTHGUARD_REVIEWER_TOKEN;
    const key = process.env.AUTHGUARD_AUDIT_PRIVATE_KEY;
    if (!credential || credential.length < 32 || !key) return apiResult({ error: "REVIEWER_CONFIGURATION_REQUIRED" }, 503);
    if (!timingSafeEqual(sha(request.headers.get("authorization") ?? ""), sha("Bearer " + credential))) {
      return apiResult({ error: "UNAUTHORIZED" }, 401);
    }
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return apiResult({ error: "JSON_REQUIRED" }, 415);
    }
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    let body: unknown;
    try {
      if (!reader) return apiResult({ error: "REQUEST_BODY_REQUIRED" }, 400);
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > limit) {
          await reader.cancel();
          return apiResult({ error: "REQUEST_TOO_LARGE" }, 413);
        }
        chunks.push(chunk.value);
      }
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return apiResult({ error: "INVALID_BODY" }, 400);
    }
    try {
      // Hashed bearer scope supports one authorized reviewer per installation.
      const scope = sha("authguard:reviewer:v1\0" + credential).toString("hex");
      return handler({ body, ledger: createAuditLedger(key.replace(/\\n/g, "\n")), scope });
    } catch (error) {
      if (error instanceof AuditConflict) return apiResult({ error: error.message }, 409);
      return apiResult({ error: "TRIAGE_UNAVAILABLE" }, 503);
    }
  };
}
