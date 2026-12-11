import { DatabaseSync } from "node:sqlite";
import type { AuditLogEntry } from "../engine/auditLedger";

export function syncAuditReceipt(entry: AuditLogEntry, scope: string, filename = process.env.AUTHGUARD_AUDIT_DB) {
  if (!filename) return "session_only" as const;
  try {
    const db = new DatabaseSync(filename);
    try {
      db.exec("PRAGMA busy_timeout = 1500");
      db.exec("CREATE TABLE IF NOT EXISTS audit_receipts (scope TEXT, hash TEXT, receipt TEXT NOT NULL, PRIMARY KEY (scope, hash))");
      db.prepare("INSERT OR IGNORE INTO audit_receipts (scope, hash, receipt) VALUES (?, ?, ?)")
        .run(scope, entry.hash, JSON.stringify(entry));
    } finally {
      db.close();
    }
    return "synced" as const;
  } catch {
    return "sync_unavailable" as const;
  }
}
