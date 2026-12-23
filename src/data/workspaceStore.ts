import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expiryEditsSchema, workspaceSchema } from "../contracts/workspace";
import type { Simulation } from "./simulation";
import type { PolicyRule, Verdict } from "../domain/types";

export function openWorkspace(filename: string) {
  mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS authorization_expiry (reference TEXT PRIMARY KEY, expires_on TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS policy_snapshots (version TEXT PRIMARY KEY, rules TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS simulations (slot INTEGER PRIMARY KEY, draft TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS simulation_reviews (
      request_ref TEXT PRIMARY KEY, slot INTEGER NOT NULL, review TEXT NOT NULL
    );
  `);
  return {
    close: () => db.close(),
    saveExpiry(reference: string, expiresOn: string) {
      db.prepare("INSERT INTO authorization_expiry VALUES (?, ?) ON CONFLICT(reference) DO UPDATE SET expires_on = excluded.expires_on").run(reference, expiresOn);
    },
    listExpiry() {
      return expiryEditsSchema.parse(db.prepare("SELECT reference, expires_on AS expiresOn FROM authorization_expiry ORDER BY reference").all());
    },
    archivePolicy(version: string, rules: readonly PolicyRule[]) {
      const payload = JSON.stringify(rules);
      db.prepare("INSERT INTO policy_snapshots VALUES (?, ?) ON CONFLICT(version) DO NOTHING").run(version, payload);
      if (db.prepare("SELECT rules FROM policy_snapshots WHERE version = ?").get(version)?.rules !== payload) {
        throw new Error("POLICY_SNAPSHOT_CONFLICT");
      }
    },
    policyVersions() {
      return db.prepare("SELECT version FROM policy_snapshots ORDER BY rowid DESC").all().map((row) => String(row.version));
    },
    save(slot: number, simulation: Simulation) {
      db.prepare("INSERT INTO simulations VALUES (?, ?) ON CONFLICT(slot) DO UPDATE SET draft = excluded.draft")
        .run(slot, JSON.stringify(simulation));
    },
    record(slot: number, review: { requestRef: string; simulation: Simulation; verdict: Verdict; policyVersion: string }) {
      const payload = JSON.stringify(review);
      db.prepare("INSERT INTO simulation_reviews VALUES (?, ?, ?) ON CONFLICT(request_ref) DO NOTHING")
        .run(review.requestRef, slot, payload);
      const stored = db.prepare("SELECT slot, review FROM simulation_reviews WHERE request_ref = ?").get(review.requestRef);
      return stored?.slot === slot && stored.review === payload;
    },
    list() {
      const reviews = db.prepare("SELECT slot, review FROM simulation_reviews ORDER BY rowid DESC").all();
      return workspaceSchema.parse(db.prepare("SELECT slot, draft FROM simulations ORDER BY slot").all().map((row) => ({
        slot: row.slot,
        simulation: JSON.parse(String(row.draft)),
        reviews: reviews.filter((review) => review.slot === row.slot).map((review) => JSON.parse(String(review.review))),
      })));
    },
  };
}
