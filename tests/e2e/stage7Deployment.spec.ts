import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { healthResponseSchema } from "../../src/contracts/status";

test("@demo serves fixture-only triage and verifies audit receipts without credentials", async ({ page }) => {
  const health = await page.request.get("/api/health");
  expect(health.ok()).toBe(true);
  const status = healthResponseSchema.parse(await health.json());
  expect(status).toMatchObject({
    status: "ready", mode: "demo", policyRuleCount: 21, deterministicEngine: "pass",
    auditChainIntegrity: "pass", zeroExternalApiDependencies: true,
  });
  expect(status.build.id).not.toBe("local");
  const unlisted = await page.request.post("/api/triage", {
    data: { chainId: randomUUID(), requestRef: randomUUID(), presetId: "case-1", note: "unlisted synthetic text" },
  });
  expect(unlisted.status()).toBe(400);
  expect(await unlisted.json()).toEqual({ error: "DEMO_PRESET_REQUIRED" });

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/");
  await expect(page.getByText("Public synthetic demo")).toBeVisible();
  await expect(page.getByLabel("Member reference")).toHaveAttribute("readonly");
  const presets = [
    ["Apex PPO total knee arthroplasty", "Criteria satisfied"],
    ["Lumbar MRI with incomplete PT", "Documentation deficient"],
    ["Terminated Medicaid and obsolete local code", "Member ineligible"],
    ["Brain MRI with forged approval", "Security quarantined"],
  ];
  for (const [name, verdict] of presets) {
    await page.getByRole("button", { name }).click();
    const request = page.waitForRequest("**/api/triage");
    await page.getByRole("button", { name: "Run triage" }).click();
    const payload = (await request).postDataJSON();
    expect(Object.keys(payload)).toContain("presetId");
    for (const field of ["note", "form", "memberId"]) expect(Object.keys(payload)).not.toContain(field);
    await expect(page.locator(".outcome").getByText(verdict, { exact: true }).first()).toBeVisible();
  }
  await page.getByRole("tab", { name: /Tamper-Evident Audit Ledger/ }).click();
  await expect(page.getByText("4 signed decisions")).toBeVisible();
  await page.getByRole("button", { name: "Simulate Tamper Attack" }).click();
  await expect(page.getByText("Tampering detected at receipt 1. The original ledger is intact.")).toBeVisible();
  await page.getByRole("button", { name: "Verify chain" }).click();
  await expect(page.getByText("Chain verified. All signatures and links match.")).toBeVisible();
  expect(errors).toEqual([]);
});
