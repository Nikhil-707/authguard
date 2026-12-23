import type { AuditLogEntry } from "../engine/auditLedger";
import { accessSync, constants, lstatSync } from "node:fs";
import { dirname } from "node:path";

export async function probeAuditStorage(filename: string) {
  accessSync(dirname(filename), constants.W_OK);
  const file = lstatSync(filename, { throwIfNoEntry: false });
  if (!file) return "initialization_pending" as const;
  if (!file.isFile()) throw new Error("Audit database must be a regular file");
  accessSync(filename, constants.R_OK | constants.W_OK);
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 250");
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name IN ('audit_receipts', 'audit_operations')").all();
    for (const { name } of tables) {
      if (name === "audit_receipts") db.prepare("SELECT scope, hash, receipt FROM audit_receipts LIMIT 0").all();
      if (name === "audit_operations") db.prepare("SELECT scope, operation_key, hash FROM audit_operations LIMIT 0").all();
    }
    return tables.length === 2 ? "persistent" as const : "initialization_pending" as const;
  } finally {
    db.close();
  }
}

export async function syncAuditReceipt(entry: AuditLogEntry, scope: string, operationKey?: string, filename?: string) {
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
