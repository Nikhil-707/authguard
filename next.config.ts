import type { NextConfig } from "next";
import { randomUUID } from "node:crypto";

const buildId = process.env.VERCEL_GIT_COMMIT_SHA || process.env.RENDER_GIT_COMMIT || randomUUID();

const config: NextConfig = {
  poweredByHeader: false,
  output: "standalone",
  generateBuildId: async () => buildId,
  env: { AUTHGUARD_BUILD_ID: buildId },
  devIndicators: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Frame-Options", value: "DENY" },
      ],
    }, {
      source: "/demo/index.html",
      headers: [{
        key: "Content-Security-Policy",
        value: "default-src 'none'; style-src 'self'; img-src 'self'; media-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      }],
    }, {
      source: "/demo/authguard-walkthrough-v2.webm",
      headers: [{ key: "Content-Type", value: "video/webm" }],
    }];
  },
  outputFileTracingIncludes: {
    "/api/triage": ["./raw_intake_samples/**/*"],
    "/api/policies": ["./raw_intake_samples/**/*"],
    "/api/health": ["./raw_intake_samples/**/*"],
  },
};
export default config;
