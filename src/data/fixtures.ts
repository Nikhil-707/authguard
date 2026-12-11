import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDate, payerKey, type MemberRecord, type PolicyRule } from "../domain/types.ts";
import { supplementalMembers, supplementalRules } from "./presets.ts";

function records(text: string): Record<string, string>[] {
  const source = text.trim();
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\n|\r|$)/y;
  const rows: string[][] = [];
  let row: string[] = [];
  while (true) {
    const match = field.exec(source);
    if (!match) throw new Error("Invalid fixture CSV");
    const [, quoted, unquoted, separator] = match;
    row.push((quoted?.replace(/""/g, '"') ?? unquoted).trim());
    if (separator === ",") continue;
    rows.push(row);
    if (!separator || field.lastIndex === source.length) break;
    row = [];
  }
  const [fields, ...data] = rows;
  return data.map((row) => {
    if (row.length !== fields.length) throw new Error("Invalid fixture CSV");
    return Object.fromEntries(fields.map((field, index) => [field, row[index]]));
  });
}

function date(value: string): string {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const normalized = match ? [match[3], match[1].padStart(2, "0"), match[2].padStart(2, "0")].join("-") : value;
  if (!isDate(normalized)) throw new Error("Invalid fixture date");
  return normalized;
}

function integer(value: string): number | undefined {
  if (/^(?:|n\/a|—)$/i.test(value)) return undefined;
  const match = /^(\d+)(?:\s*(?:weeks?|wks?))?$/i.exec(value);
  if (!match || !Number.isSafeInteger(Number(match[1]))) throw new Error("Invalid fixture quantity");
  return Number(match[1]);
}

function flag(value: string): boolean {
  if (/^(?:yes|y|true)$/i.test(value)) return true;
  if (/^(?:|no|n|false|0|n\/a|—)$/i.test(value)) return false;
  throw new Error("Invalid fixture boolean");
}

function action(value: string): PolicyRule["action"] {
  switch (value) {
    case "REVIEW": case "AUTO_APPROVE": case "REJECT_OBSOLETE": case "MANUAL_REVIEW":
      return value;
    default: throw new Error("Invalid fixture action");
  }
}

export function loadFixtures(root = join(process.cwd(), "raw_intake_samples")) {
  const rules = records(readFileSync(join(root, "payer_rules_messy.csv"), "utf8"))
    .map((row): PolicyRule => ({
      id: row.rule_id, payer: payerKey(row.payer), code: row.procedure_code.toUpperCase(),
      diagnoses: row.icd10_prefixes.toUpperCase().split(/[|;,]/).map((part) => part.trim()),
      from: date(row.valid_from), through: row.valid_through === "open" ? undefined : date(row.valid_through),
      minPt: integer(row.min_pt_weeks), neuroBypass: flag(row.neuro_bypass),
      preventive: flag(row.aca_preventive_auto_approve), cap: integer(row.max_units),
      period: row.unit_period.toLowerCase().replace(/^per /, ""),
      rems: row.rems_check === "TOUCH required" ? "TOUCH" : undefined,
      attendance: row.rule_id === "R06", persistentSymptoms: row.rule_id === "R06", action: action(row.action),
    })).concat(supplementalRules);
  const members = records(readFileSync(join(root, "member_roster.csv"), "utf8"))
    .map((row): MemberRecord => ({
      id: row.member_id, payer: payerKey(row.payer), effective: date(row.coverage_start), termination: date(row.coverage_end),
      rems: row.rems_program ? {
        program: row.rems_program, status: row.rems_status,
        through: row.rems_verified_through ? date(row.rems_verified_through) : undefined,
      } : undefined,
    })).concat(supplementalMembers);
  const originalReferrals = readFileSync(join(root, "sample_referrals.txt"), "utf8")
    .split(/--- (REF-\d+) ---/).slice(1);
  const referrals = originalReferrals.flatMap((id, index) => index % 2 === 0
    ? [{ id, note: originalReferrals[index + 1].trim() }] : []);
  const version = createHash("sha256").update(JSON.stringify({ rules, members })).digest("hex");
  return { rules, members, referrals, version };
}
