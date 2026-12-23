import { z } from "zod";
import { slotSchema } from "../../../contracts/workspace";
import { simulationSchema } from "../../../data/simulation";
import { openWorkspace } from "../../../data/workspaceStore";
import { apiResult, withPublicRateLimit, withReviewer } from "../boundary";
import { workspaceFile } from "../localWorkspace";

export const runtime = "nodejs";

export const GET = withPublicRateLimit((request: Request) => {
  const filename = workspaceFile(request.headers);
  if (!filename) return apiResult({ error: "WORKSPACE_DISABLED" }, 404);
  try {
    const store = openWorkspace(filename);
    try { return apiResult(store.list()); }
    finally { store.close(); }
  } catch {
    return apiResult({ error: "WORKSPACE_UNAVAILABLE" }, 503);
  }
});

const saveSchema = z.strictObject({ slot: slotSchema, simulation: simulationSchema });

export const POST = withReviewer(({ body, headers }) => {
  const filename = workspaceFile(headers);
  if (!filename || headers.get("origin") !== "http://127.0.0.1:3100") {
    return apiResult({ error: "WORKSPACE_DISABLED" }, 404);
  }
  const draft = saveSchema.safeParse(body);
  if (!draft.success) return apiResult({ error: "INVALID_DRAFT" }, 400);
  const store = openWorkspace(filename);
  try { store.save(draft.data.slot, draft.data.simulation); }
  finally { store.close(); }
  return apiResult({ saved: true });
}, 2048);
