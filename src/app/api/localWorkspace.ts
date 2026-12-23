import { reviewerConfiguration } from "./configuration";

export function workspaceFile(headers: Headers) {
  const filename = process.env.AUTHGUARD_LOCAL_WORKSPACE;
  if (!filename || reviewerConfiguration().mode !== "demo") return undefined;
  const host = headers.get("host");
  if (host !== "127.0.0.1:3100") return undefined;
  const origin = headers.get("origin");
  if (origin && origin !== "http://" + host) return undefined;
  return filename;
}
