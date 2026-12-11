import { generateKeyPairSync } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const { privateKey } = generateKeyPairSync("ed25519");
const externalBaseUrl = process.env.AUTHGUARD_SMOKE_BASE_URL;
const baseURL = externalBaseUrl ?? "http://127.0.0.1:4179";
const nextCommand = process.env.AUTHGUARD_SMOKE_DEV === "1" ? "dev" : "start";

export default defineConfig({
  testDir: "./tests/e2e",
  webServer: externalBaseUrl ? undefined : {
    command: "node node_modules/next/dist/bin/next " + nextCommand + " --hostname 127.0.0.1 --port 4179",
    url: baseURL,
    env: {
      AUTHGUARD_REVIEWER_TOKEN: "synthetic-playwright-reviewer-token",
      AUTHGUARD_AUDIT_PRIVATE_KEY: privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
      AUTHGUARD_AUDIT_DB: "",
      NEXT_TELEMETRY_DISABLED: "1",
      OPENAI_API_KEY: "",
    },
  },
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.AUTHGUARD_SMOKE_BROWSER },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
