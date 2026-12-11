import { createHash, createHmac, createPrivateKey, createPublicKey, sign, verify, type KeyObject } from "node:crypto";
import { z } from "zod";
import type { TriageDetermination } from "../domain/types";

export const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const MAX_AUDIT_ENTRIES = 500;
const idSchema = z.uuid();
const auditEntryFields = {
  chainId: idSchema, sequence: z.number().int().nonnegative(),
  prevHash: hashSchema.nullable(), requestRef: idSchema,
  verdict: z.enum(["FAST_TRACK_APPROVED", "CRITERIA_SATISFIED", "DOCUMENTATION_DEFICIENT", "INELIGIBLE_MEMBER",
    "OBSOLETE_CODE_REDIRECT", "SECURITY_QUARANTINED", "ESCALATE_UNKNOWN_CPT"]),
  policyVersion: hashSchema, ruleId: z.string().regex(/^[RS]\d{2}$/).optional(),
  reasonCodes: z.array(z.string().regex(/^[A-Z_]{2,64}$/)).max(30),
  keyId: z.string().regex(/^[a-f0-9]{16}$/), hash: hashSchema, signature: z.string().regex(/^[\w-]{86}$/),
};
export const auditEntrySchema = z.discriminatedUnion("schemaVersion", [
  z.strictObject({ schemaVersion: z.literal(1), ...auditEntryFields }),
  z.strictObject({ schemaVersion: z.literal(2), scopeBinding: hashSchema, ...auditEntryFields }),
]);
export type AuditLogEntry = z.infer<typeof auditEntrySchema>;

const replayItem = z.strictObject({ fingerprint: hashSchema, entry: auditEntrySchema });
const replaySchema = z.strictObject({
  chainId: idSchema, scope: hashSchema, recent: z.array(replayItem).min(1).max(8),
});
type Replay = z.infer<typeof replaySchema>;

export class AuditConflict extends Error {}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") {
    return "{" + Object.entries(value).filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, item]) => JSON.stringify(key) + ":" + canonical(item)).join(",") + "}";
  }
  return JSON.stringify(value);
}

const digest = (domain: string, value: unknown) =>
  createHash("sha256").update(domain + "\0" + canonical(value)).digest("hex");
const bindScope = (chainId: string, scope: string) =>
  digest("authguard:audit-scope:v2", { chainId, scope });

function verifySignature(key: KeyObject, message: Buffer, signature: string) {
  const bytes = Buffer.from(signature, "base64url");
  return bytes.toString("base64url") === signature && verify(null, message, key, bytes);
}

export function createAuditLedger(privatePem: string, priorPublicKeys: readonly string[] = []) {
  const privateKey = createPrivateKey(privatePem);
  if (privateKey.asymmetricKeyType !== "ed25519") throw new Error("Audit key must be Ed25519");
  const identity = (key: KeyObject) => createHash("sha256").update(key.export({ type: "spki", format: "der" })).digest("hex").slice(0, 16);
  const publicKey = createPublicKey(privateKey);
  const keyId = identity(publicKey);
  const publicKeys = [publicKey, ...priorPublicKeys.map((pem) => createPublicKey(pem))];
  const keyring = new Map(publicKeys.map((key) => [identity(key), key]));
  const hmacKey = privateKey.export({ type: "pkcs8", format: "der" });
  const fingerprint = (request: unknown) => createHmac("sha256", hmacKey)
    .update("authguard:replay-fingerprint:v1\0" + canonical(request)).digest("hex");

  function verifyEntry(entry: AuditLogEntry) {
    const { hash, signature, ...payload } = entry;
    const key = keyring.get(entry.keyId);
    return key !== undefined && digest("authguard:audit-entry:v" + entry.schemaVersion, payload) === hash &&
      verifySignature(key, Buffer.from(hash, "hex"), signature);
  }

  function decode(token: string): Replay {
    const [encoded, signature, signer, extra] = token.split(".");
    const key = keyring.get(signer);
    if (!encoded || !signature || !key || extra !== undefined ||
      !verifySignature(key, Buffer.from("authguard:continuation:v1\0" + encoded), signature)) {
      throw new AuditConflict("INVALID_CONTINUATION");
    }
    let value: unknown;
    try {
      value = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    } catch {
      throw new AuditConflict("INVALID_CONTINUATION");
    }
    const parsed = replaySchema.safeParse(value);
    if (!parsed.success) throw new AuditConflict("INVALID_CONTINUATION");
    return parsed.data;
  }

  function append(args: {
    chainId: string; scope: string; requestRef: string; prevHash?: string | null; token?: string;
    fingerprint: string; determination: TriageDetermination;
  }) {
    const state = args.token ? decode(args.token) : { chainId: args.chainId, scope: args.scope, recent: [] };
    if (state.chainId !== args.chainId || state.scope !== args.scope) throw new AuditConflict("INVALID_CONTINUATION_SCOPE");
    const previous = state.recent.at(-1)?.entry;
    if (previous?.schemaVersion === 1) throw new AuditConflict("AUDIT_SCHEMA_CONFLICT");
    const replay = state.recent.find(({ entry }) => entry.requestRef === args.requestRef);
    if (replay) {
      if (replay.fingerprint !== args.fingerprint ||
          (args.prevHash !== undefined && args.prevHash !== replay.entry.prevHash && args.prevHash !== previous?.hash)) {
        throw new AuditConflict("IDEMPOTENCY_CONFLICT");
      }
      return { auditEntry: replay.entry, clientIdempotencyCache: args.token, replayed: true };
    }
    if (args.prevHash !== undefined && args.prevHash !== (previous?.hash ?? null)) {
      throw new AuditConflict("PREDECESSOR_CONFLICT");
    }
    const sequence = previous ? previous.sequence + 1 : 0;
    if (sequence >= MAX_AUDIT_ENTRIES) throw new AuditConflict("AUDIT_CHAIN_LIMIT");
    const payload = {
      schemaVersion: 2 as const, scopeBinding: bindScope(args.chainId, args.scope),
      chainId: args.chainId, sequence,
      prevHash: previous?.hash ?? null, requestRef: args.requestRef, verdict: args.determination.verdict,
      policyVersion: args.determination.policyVersion, ruleId: args.determination.ruleId,
      reasonCodes: [...new Set(args.determination.criteria.map(({ code }) => code))].sort(), keyId,
    };
    const hash = digest("authguard:audit-entry:v2", payload);
    const entry = auditEntrySchema.parse({
      ...payload, hash, signature: sign(null, Buffer.from(hash, "hex"), privateKey).toString("base64url"),
    });
    const encoded = Buffer.from(canonical({ ...state, recent: [...state.recent, { entry, fingerprint: args.fingerprint }].slice(-8) })).toString("base64url");
    const signature = sign(null, Buffer.from("authguard:continuation:v1\0" + encoded), privateKey).toString("base64url");
    return { auditEntry: entry, clientIdempotencyCache: [encoded, signature, keyId].join("."), replayed: false };
  }

  function verifyLedgerIntegrity(entries: readonly AuditLogEntry[], chainId: string, expectedHead?: string, scope?: string) {
    const scopeBinding = scope === undefined ? undefined : bindScope(chainId, scope);
    let head: string | null = null;
    for (const [index, entry] of entries.entries()) {
      if (!auditEntrySchema.safeParse(entry).success || entry.chainId !== chainId || entry.sequence !== index ||
          entry.prevHash !== head || !verifyEntry(entry)) {
        return { valid: false, head, failedIndex: index, reason: "INVALID_AUDIT_ENTRY" };
      }
      if (scopeBinding !== undefined && (entry.schemaVersion !== 2 || entry.scopeBinding !== scopeBinding)) {
        return { valid: false, head, failedIndex: index, reason: "AUDIT_SCOPE_MISMATCH" };
      }
      head = entry.hash;
    }
    const matches = expectedHead === undefined || expectedHead === head;
    return { valid: matches, head, reason: matches ? undefined : "EXPECTED_HEAD_MISMATCH" };
  }

  return { append, verifyLedgerIntegrity, fingerprint };
}
