import { expiryEditSchema } from "../../../../contracts/workspace";
import { syntheticAuthorizations } from "../../../../data/presets";
import { openWorkspace } from "../../../../data/workspaceStore";
import { apiResult, withPublicRateLimit, withReviewer } from "../../boundary";
import { workspaceFile } from "../../localWorkspace";

export const runtime = "nodejs";

export const GET = withPublicRateLimit((request: Request) => {
  const filename = workspaceFile(request.headers);
  if (!filename) return apiResult({ error: "WORKSPACE_DISABLED" }, 404);
  try {
    const store = openWorkspace(filename);
    try { return apiResult(store.listExpiry()); }
    finally { store.close(); }
  } catch {
    return apiResult({ error: "WORKSPACE_UNAVAILABLE" }, 503);
  }
});

export const POST = withReviewer(({ body, headers }) => {
  const filename = workspaceFile(headers);
  if (!filename || headers.get("origin") !== "http://127.0.0.1:3100") {
    return apiResult({ error: "WORKSPACE_DISABLED" }, 404);
  }
  const edit = expiryEditSchema.safeParse(body);
  if (!edit.success || !syntheticAuthorizations.some((entry) => entry.reference === edit.data.reference)) {
    return apiResult({ error: "INVALID_AUTHORIZATION_EDIT" }, 400);
  }
  const store = openWorkspace(filename);
  try { store.saveExpiry(edit.data.reference, edit.data.expiresOn); }
  finally { store.close(); }
  return apiResult(edit.data);
}, 1024);
