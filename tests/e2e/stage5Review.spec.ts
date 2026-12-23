import { expect, test, type Page } from "@playwright/test";
import { stage3Presets } from "../../src/data/presets";

const verdictLabels = [
  "Criteria satisfied", "Documentation needed", "Member ineligible", "Security quarantined",
  "Fast-track approved", "Criteria satisfied", "Documentation needed", "Escalate unknown CPT",
];
test.use({ timezoneId: "Pacific/Honolulu" });

async function openWorkbench(page: Page) {
  await page.goto("/");
  await expect(page.getByText("System ready")).toBeVisible();
  await page.getByRole("button", { name: "Reviewer access" }).click();
  await page.getByLabel("Reviewer token").fill("synthetic-playwright-reviewer-token");
  await page.getByRole("button", { name: "Use credential" }).click();
}

test("@smoke renders eight presets and four tabs without browser errors", async ({ page }, testInfo) => {
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || /hydrat/i.test(message.text())) {
      browserErrors.push(message.location().url + " " + message.text());
    }
  });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await openWorkbench(page);
  const cockpit = page.getByRole("tabpanel", { name: "Referrals" });
  await cockpit.getByRole("button", { name: stage3Presets[3].label }).click();
  await cockpit.getByRole("button", { name: stage3Presets[4].label }).click();
  await cockpit.getByRole("button", { name: stage3Presets[7].label }).click();
  await expect(cockpit.getByLabel("Member reference")).toHaveValue(stage3Presets[7].memberId);
  const note = cockpit.getByRole("region", { name: "PHI-sanitized referral" });
  await expect(note).toContainText("22856");
  await expect(cockpit.getByText("Prompt injection detected")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("referrals-ready.png"), fullPage: true });

  for (const [index, preset] of [...stage3Presets.entries()].reverse()) {
    await cockpit.getByRole("button", { name: preset.label }).click();
    await expect(cockpit.getByRole("button", { name: preset.label })).toHaveAttribute("aria-pressed", "true");
    await expect(cockpit.getByLabel("Member reference")).toHaveValue(preset.memberId);
    await expect(cockpit.getByRole("heading", { name: "Ready to review" })).toBeVisible();
    await cockpit.getByRole("button", { name: "Review referral" }).click();
    const outcome = cockpit.locator(".outcome");
    await expect(outcome).toHaveAttribute("aria-busy", "false");
    await expect(outcome.getByText(verdictLabels[index], { exact: true }).first()).toBeVisible();
    if (index === 1) {
      await outcome.getByRole("link", { name: "View information request" }).click();
      await expect(outcome.getByRole("heading", { name: "Request for information" })).toBeVisible();
      await expect(outcome.getByRole("button", { name: "Copy packet" })).toBeVisible();
    }
    await page.screenshot({ path: testInfo.outputPath(preset.id + ".png"), fullPage: true });
  }

  for (const [name, heading, file] of [
    ["Payer rules", "Policy rules", "policy"],
    ["Expiring authorizations", "Authorization expiry", "radar"],
    ["Audit history", "Session audit receipts", "ledger"],
  ]) {
    await page.getByRole("tab", { name: new RegExp(name) }).click();
    const panel = page.getByRole("tabpanel", { name: new RegExp(name) });
    await expect(panel.getByRole("heading", { name: heading })).toBeVisible();
    if (file === "policy") {
      await expect(panel.getByRole("row", { name: /^R02/ })).toBeVisible();
      await expect(panel.getByRole("row", { name: /^R16/ })).toContainText("Any procedure");
      await expect(panel.getByRole("row", { name: /^R16/ })).toContainText("Any diagnosis");
      await expect(panel.getByRole("row", { name: /^R16/ })).toContainText("No PT or unit requirement");
      await expect(panel.getByRole("row", { name: /^R14/ })).toContainText("M54 family");
    }
    if (file === "radar") {
      const date = panel.getByLabel("As of date");
      const record = panel.getByRole("row", { name: /AUTH-DEMO-021/ });
      await date.fill("2026-12-16");
      await expect(record).toContainText("Expires today");
      await date.fill("2026-12-17");
      await expect(record).toContainText("Expired");
      await date.fill("2026-12-11");
    }
    if (file === "ledger") {
      await expect(panel.getByText("8 signed decisions")).toBeVisible();
      await panel.getByRole("button", { name: "Verify chain" }).click();
      await expect(panel.getByText("Chain verified. All signatures and links match.")).toBeVisible();
    }
    await page.screenshot({ path: testInfo.outputPath(file + ".png"), fullPage: true });
  }
  for (const width of [1440, 900, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const name of ["Referrals", "Payer rules", "Expiring authorizations", "Audit history"]) {
      await page.getByRole("tab", { name: new RegExp(name) }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  }
  await page.getByRole("tab", { name: "Referrals" }).click();
  await page.screenshot({ path: testInfo.outputPath("referrals-mobile.png"), fullPage: true });
  expect(browserErrors).toEqual([]);
});

test("@smoke never labels a pending policy snapshot with the newly selected date", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Payer rules" }).click();
  const matrix = page.getByRole("tabpanel", { name: "Payer rules" });
  const oldRule = matrix.getByRole("row", { name: /^R01/ });
  const newRule = matrix.getByRole("row", { name: /^R02/ });
  await expect(newRule.getByText("Active", { exact: true })).toBeVisible();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/policies?asOf=2026-06-30", async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await matrix.getByLabel("As of date").fill("2026-06-30");
    await expect(matrix.getByText("Loading policy rules…")).toBeVisible();
    await expect(newRule).not.toBeVisible();
  } finally {
    release();
  }
  await expect(oldRule.getByText("Active", { exact: true })).toBeVisible();
  await expect(newRule.getByText("Inactive", { exact: true })).toBeVisible();
});

test("@smoke a verification result applies only to the head sent for verification", async ({ page }) => {
  await openWorkbench(page);
  const cockpit = page.getByRole("tab", { name: "Referrals" });
  const ledger = page.getByRole("tab", { name: /Audit history/ });
  const run = page.getByRole("button", { name: "Review referral" });
  await run.click();
  await expect(page.locator("#view-3 .tab-count")).toHaveText("1");
  await ledger.click();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/audit/verify", async (route) => {
    const response = await route.fetch();
    await pending;
    await route.fulfill({ response });
  });
  const verify = page.getByRole("button", { name: "Verify chain" });
  const request = page.waitForRequest("**/api/audit/verify");
  await verify.click();
  await request;
  await cockpit.click();
  await run.click();
  await expect(page.locator("#view-3 .tab-count")).toHaveText("2");
  await ledger.click();
  release();
  await expect(verify).toBeEnabled();
  await expect(page.getByText("Chain verified. All signatures and links match.")).toHaveCount(0);
});
