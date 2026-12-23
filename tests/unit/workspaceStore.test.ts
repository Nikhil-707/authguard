import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { loadFixtures } from "../../src/data/fixtures";
import { openWorkspace } from "../../src/data/workspaceStore";

test("reopens a saved draft and retains the original reviewed inputs without duplicating retries", () => {
  const directory = mkdtempSync(join(tmpdir(), "authguard-workspace-"));
  const filename = join(directory, "workspace.sqlite");
  const simulation = { scenario: "lumbar" as const, weeks: 0, units: 1, attendance: false };
  const review = { requestRef: "ad77e043-f342-4dad-9a56-a2164df58243", simulation,
    verdict: "DOCUMENTATION_DEFICIENT" as const, policyVersion: "test-version" };
  try {
    const first = openWorkspace(filename);
    try {
      first.saveExpiry("AUTH-DEMO-014", "2027-01-01");
      const { rules, version } = loadFixtures();
      first.archivePolicy(version, rules);
      first.archivePolicy(version, rules);
      expect(() => first.archivePolicy(version, [])).toThrow("POLICY_SNAPSHOT_CONFLICT");
      first.save(0, simulation);
      expect(first.record(0, review)).toBe(true);
    } finally { first.close(); }

    const reopened = openWorkspace(filename);
    try {
      expect(reopened.listExpiry()).toEqual([{ reference: "AUTH-DEMO-014", expiresOn: "2027-01-01" }]);
      expect(reopened.policyVersions()).toEqual([loadFixtures().version]);
      const updated = { ...simulation, weeks: 6 };
      reopened.save(0, updated);
      expect(reopened.record(0, review)).toBe(true);
      expect(reopened.record(0, { ...review, simulation: updated })).toBe(false);
      expect(reopened.list()).toEqual([{ slot: 0, simulation: updated, reviews: [review] }]);
    } finally { reopened.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
