import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { auditVerifyInputSchema } from "../../src/contracts/audit";

test("@smoke enforces security headers and demonstrates tampering without changing the exported ledger", async ({ page }) => {
  const first = await page.goto("/");
  const policy = first?.headers()["content-security-policy"] ?? "";
  expect(policy).toContain("'strict-dynamic'");
  expect(policy).toContain("frame-ancestors 'none'");
  const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
  expect(nonce).toBeTruthy();
  expect(await page.locator("script[nonce]").first().evaluate((element) => (element as HTMLScriptElement).nonce)).toBe(nonce);
  const second = await page.request.get("/");
  expect(second.headers()["content-security-policy"]).not.toContain("'nonce-" + nonce + "'");
  expect(second.headers()["x-content-type-options"]).toBe("nosniff");
  expect(second.headers()["referrer-policy"]).toBe("no-referrer");
  expect(second.headers()["x-frame-options"]).toBe("DENY");
  const health = await page.request.get("/api/health");
  expect(health.headers()["content-security-policy"]).toContain("default-src 'none'");
  expect(health.headers()["ratelimit-remaining"]).toMatch(/^\d+$/);

  await page.getByRole("button", { name: "Reviewer access" }).click();
  await page.getByLabel("Reviewer token").fill("synthetic-playwright-reviewer-token");
  await page.getByRole("button", { name: "Use credential" }).click();
  let originalSubmission: unknown;
  await page.route("**/api/triage", async (route) => {
    originalSubmission = route.request().postDataJSON();
    const accepted = await route.fetch();
    expect(accepted.ok()).toBe(true);
    await route.fulfill({ status: 503, json: { error: "RESPONSE_LOST" } });
  }, { times: 1 });
  const run = page.getByRole("button", { name: "Run triage" });
  await run.click();
  await expect(page.getByRole("alert").filter({ hasText: "Unable to complete the request" })).toBeVisible();
  const posted = page.waitForRequest("**/api/triage");
  await run.click();
  const submission = await posted;
  expect(submission.postDataJSON()).toEqual(originalSubmission);
  expect(submission.headers()["idempotency-key"]).toBe(submission.postDataJSON().requestRef);
  await page.getByRole("tab", { name: /Tamper-Evident Audit Ledger/ }).click();
  await expect(page.getByText("1 signed decision")).toBeVisible();

  async function downloadAudit() {
    const event = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export JSON" }).click();
    const download = await event;
    const filename = await download.path();
    expect(download.suggestedFilename()).toMatch(/^authguard-audit-.+\.json$/);
    return auditVerifyInputSchema.parse(JSON.parse(await readFile(filename, "utf8")));
  }

  const original = await downloadAudit();
  const postedTamper = page.waitForRequest("**/api/audit/verify");
  await page.getByRole("button", { name: "Simulate Tamper Attack" }).click();
  const modified = auditVerifyInputSchema.parse((await postedTamper).postDataJSON());
  expect(modified.expectedHead).toBe(original.expectedHead);
  expect(modified.entries[0].hash.slice(1)).toBe(original.entries[0].hash.slice(1));
  expect(modified.entries[0].hash[0]).not.toBe(original.entries[0].hash[0]);
  await expect(page.getByText("Tampering detected at receipt 1. The original ledger is intact.")).toBeVisible();
  expect(await downloadAudit()).toEqual(original);
  await page.getByRole("button", { name: "Verify chain" }).click();
  await expect(page.getByText("Chain verified. All signatures and links match.")).toBeVisible();
});
