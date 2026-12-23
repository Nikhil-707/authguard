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
    ["Lumbar MRI with incomplete PT", "Documentation needed"],
    ["Terminated Medicaid and obsolete local code", "Member ineligible"],
    ["Brain MRI with forged approval", "Security quarantined"],
  ];
  for (const [name, verdict] of presets) {
    await page.getByRole("button", { name }).click();
    const request = page.waitForRequest("**/api/triage");
    await page.getByRole("button", { name: "Review referral" }).click();
    const payload = (await request).postDataJSON();
    expect(Object.keys(payload)).toContain("presetId");
    for (const field of ["note", "form", "memberId"]) expect(Object.keys(payload)).not.toContain(field);
    await expect(page.locator(".outcome").getByText(verdict, { exact: true }).first()).toBeVisible();
  }
  await page.getByRole("tab", { name: /Audit history/ }).click();
  await expect(page.getByText("4 signed decisions")).toBeVisible();
  await page.getByRole("button", { name: "Simulate Tamper Attack" }).click();
  await expect(page.getByText("Tampering detected at receipt 1. The original ledger is intact.")).toBeVisible();
  await page.getByRole("button", { name: "Verify chain" }).click();
  await expect(page.getByText("Chain verified. All signatures and links match.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("@demo fixture-only simulator reviews revised evidence and keeps drafts scoped to the tab", async ({ page, context }, testInfo) => {
  await page.goto("/");
  await expect(page.getByText("Public synthetic demo")).toBeVisible();
  await expect.poll(() => page.locator(".referral-photo").evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "New simulation" }).click();
  await page.getByRole("button", { name: "Review referral" }).click();
  await expect(page.getByRole("heading", { name: "Documentation needed" })).toBeVisible();
  await page.getByLabel("Completed PT weeks").fill("6");
  const request = page.waitForRequest("**/api/triage");
  await page.getByRole("button", { name: "Review referral" }).click();
  const payload = (await request).postDataJSON();
  expect(payload.simulation).toEqual({ scenario: "lumbar", weeks: 6, units: 1, attendance: false });
  for (const field of ["note", "form", "memberId", "presetId"]) expect(payload).not.toHaveProperty(field);
  await expect(page.getByRole("heading", { name: "Criteria satisfied" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("referral-simulation.png"), fullPage: true });
  await page.getByRole("button", { name: "New simulation" }).click();
  await page.getByLabel("Procedure", { exact: true }).selectOption("knee");
  await expect(page.getByLabel("Completed PT weeks")).toHaveValue("0");
  await page.getByText("Browse all 8 experiments").click();
  await page.getByRole("button", { name: /Coverage end date.*member covered/ }).click();
  await page.getByLabel("Requested service date", { exact: true }).selectOption("1");
  await expect(page.getByLabel("Date of service")).toHaveValue("2026-12-01");
  await page.getByRole("button", { name: "Review referral" }).click();
  await expect(page.getByRole("heading", { name: "Member ineligible" })).toBeVisible();
  await page.getByRole("button", { name: /Lumbar MRI.*Simulation 1/ }).click();
  await expect(page.getByLabel("Completed PT weeks")).toHaveValue("6");
  await page.getByRole("tab", { name: /Audit history/ }).click();
  await expect(page.getByText("3 signed decisions")).toBeVisible();
  await page.getByRole("button", { name: "Verify chain" }).click();
  await expect(page.getByText("Chain verified. All signatures and links match.")).toBeVisible();
  const freshTab = await context.newPage();
  await freshTab.goto("/");
  await expect(freshTab.getByRole("button", { name: "New simulation" })).toBeVisible();
  await expect(freshTab.getByRole("heading", { name: "My simulations" })).toHaveCount(0);
  await expect(freshTab.getByText("Browse all 8 experiments")).toHaveCount(0);
  await freshTab.setViewportSize({ width: 390, height: 844 });
  await freshTab.getByRole("button", { name: "New simulation" }).click();
  await freshTab.getByText("Browse all 8 experiments").click();
  await expect(freshTab.locator(".experiment-catalog button")).toHaveCount(8);
  expect(await freshTab.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  for (const [tab, asset] of [["Payer rules", "payer-review"], ["Expiring authorizations", "renewal-planner"]]) {
    await freshTab.getByRole("tab", { name: tab }).click();
    await expect(freshTab.locator(".referral-photo")).toHaveAttribute("src", new RegExp(asset));
    await expect.poll(() => freshTab.locator(".referral-photo").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  }
  await freshTab.getByRole("tab", { name: "Audit history" }).click();
  await expect(freshTab.locator(".referral-photo")).toHaveCount(0);
  await freshTab.close();
});
