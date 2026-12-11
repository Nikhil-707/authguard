import { createHash, createPrivateKey } from "node:crypto";

export function reviewerConfiguration() {
  const credential = process.env.AUTHGUARD_REVIEWER_TOKEN;
  const key = process.env.AUTHGUARD_AUDIT_PRIVATE_KEY;
  const reviewerDatabase = process.env.AUTHGUARD_AUDIT_DB;
  if (credential === undefined && key === undefined && !reviewerDatabase) {
    const auditDatabase = process.env.AUTHGUARD_DEMO_AUDIT_DB;
    const secret = process.env.AUTHGUARD_DEMO_SIGNING_SECRET;
    if ((secret !== undefined || auditDatabase) && (!secret || secret.length < 32)) {
      return { mode: "unconfigured" } as const;
    }
    // The public fallback is limited to the in-memory fixture demo.
    const seed = createHash("sha256").update("AuthGuard synthetic demo v1\0" + (secret ?? "public")).digest();
    const prefix = Buffer.from("302e020100300506032b657004220420", "hex");
    const privateKey = createPrivateKey({ key: Buffer.concat([prefix, seed]), format: "der", type: "pkcs8" });
    return { mode: "demo", key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), auditDatabase } as const;
  }
  if (credential && credential.length >= 32 && key) {
    return { mode: "reviewer", credential, key: key.replace(/\\n/g, "\n"), auditDatabase: reviewerDatabase } as const;
  }
  return { mode: "unconfigured" } as const;
}
