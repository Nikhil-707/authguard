import type { AuditLogEntry } from "../engine/auditLedger";

export async function syncAuditReceipt(entry: AuditLogEntry, scope: string, operationKey?: string, filename = process.env.AUTHGUARD_AUDIT_DB) {
  if (!filename) return "session_only" as const;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(filename);
    try {
      db.exec("PRAGMA busy_timeout = 1500");
      db.exec("CREATE TABLE IF NOT EXISTS audit_receipts (scope TEXT, hash TEXT, receipt TEXT NOT NULL, PRIMARY KEY (scope, hash))");
      db.exec("CREATE TABLE IF NOT EXISTS audit_operations (scope TEXT, operation_key TEXT, hash TEXT NOT NULL, PRIMARY KEY (scope, operation_key))");
      db.exec("BEGIN IMMEDIATE");
      if (operationKey) {
        db.prepare("INSERT OR IGNORE INTO audit_operations VALUES (?, ?, ?)").run(scope, operationKey, entry.hash);
        const stored = db.prepare("SELECT hash FROM audit_operations WHERE scope = ? AND operation_key = ?").get(scope, operationKey);
        if (stored?.hash !== entry.hash) {
          db.exec("ROLLBACK");
          return "conflict" as const;
        }
      }
      db.prepare("INSERT OR IGNORE INTO audit_receipts (scope, hash, receipt) VALUES (?, ?, ?)")
        .run(scope, entry.hash, JSON.stringify(entry));
      db.exec("COMMIT");
    } finally {
      db.close();
    }
    return "synced" as const;
  } catch {
    return "sync_unavailable" as const;
  }
}
