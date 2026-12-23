import { createHash, timingSafeEqual } from "node:crypto";
import { AuditConflict, createAuditLedger } from "../../engine/auditLedger";
import { reviewerConfiguration } from "./configuration";

const sha = (value: string) => createHash("sha256").update(value).digest();
const headers = { "cache-control": "no-store" };
export const TRIAGE_BODY_LIMIT = 180_000;
export const VERIFY_BODY_LIMIT = 750_000;
const WINDOW_MS = 60_000;

function throttle(limit: number) {
  let window = -1;
  let count = 0;
  return () => {
    const now = Date.now();
    const currentWindow = Math.floor(now / WINDOW_MS);
    if (currentWindow !== window) {
      window = currentWindow;
      count = 0;
    }
    const reset = Math.ceil(((currentWindow + 1) * WINDOW_MS - now) / 1000);
    const rejected = count >= limit;
    if (!rejected) count++;
    const remaining = limit - count;
    const applyHeaders = (response: Response) => {
      response.headers.set("RateLimit-Limit", String(limit));
      response.headers.set("RateLimit-Remaining", String(remaining));
      response.headers.set("RateLimit-Reset", String(reset));
      if (rejected) response.headers.set("Retry-After", String(reset));
      return response;
    };
    return { rejected, applyHeaders };
  };
}

export function withPublicRateLimit<R extends Response | Promise<Response>>(handler: (request: Request) => R) {
  const limit = throttle(120);
  return (request: Request) => {
    const quota = limit();
    if (quota.rejected) return quota.applyHeaders(apiResult({ error: "RATE_LIMITED" }, 429));
    const response = handler(request);
    return (response instanceof Response ? quota.applyHeaders(response) : response.then(quota.applyHeaders)) as R;
  };
}

export function apiResult(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}

export function withReviewer(handler: (context: {
  body: unknown; headers: Headers; ledger: ReturnType<typeof createAuditLedger>; scope: string;
  demo: boolean; auditDatabase?: string;
}) => Response | Promise<Response>, limit: number) {
  const authorizedLimit = throttle(120);
  const rejectedLimit = throttle(120);
  return function POST(request: Request) {
    const configuration = reviewerConfiguration();
    const authorized = configuration.mode === "demo" || configuration.mode === "reviewer"
      && timingSafeEqual(sha(request.headers.get("authorization") ?? ""), sha("Bearer " + configuration.credential));
    const quota = authorized ? authorizedLimit() : rejectedLimit();
    if (quota.rejected) return quota.applyHeaders(apiResult({ error: "RATE_LIMITED" }, 429));
    if (configuration.mode === "unconfigured") return quota.applyHeaders(apiResult({ error: "REVIEWER_CONFIGURATION_REQUIRED" }, 503));
    if (!authorized) return quota.applyHeaders(apiResult({ error: "UNAUTHORIZED" }, 401));
    return processRequest(request, configuration).then(quota.applyHeaders);
  };

  async function processRequest(request: Request, configuration: Exclude<ReturnType<typeof reviewerConfiguration>, { mode: "unconfigured" }>) {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return apiResult({ error: "JSON_REQUIRED" }, 415);
    }
    const declaredSize = request.headers.get("content-length");
    if (declaredSize !== null && Number(declaredSize) > limit) {
      return apiResult({ error: "REQUEST_TOO_LARGE" }, 413);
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
          void reader.cancel().catch(() => undefined);
          return apiResult({ error: "REQUEST_TOO_LARGE" }, 413);
        }
        chunks.push(chunk.value);
      }
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    } catch {
      return apiResult({ error: "INVALID_BODY" }, 400);
    }
    try {
      const scope = configuration.mode === "demo" ? sha("authguard:public-demo:v1").toString("hex")
        : sha("authguard:reviewer:v1\0" + configuration.credential).toString("hex");
      return await handler({
        body, headers: request.headers, ledger: createAuditLedger(configuration.key), scope,
        demo: configuration.mode === "demo", auditDatabase: configuration.auditDatabase,
      });
    } catch (error) {
      if (error instanceof AuditConflict) return apiResult({ error: error.message }, 409);
      return apiResult({ error: "TRIAGE_UNAVAILABLE" }, 503);
    }
  }
}
