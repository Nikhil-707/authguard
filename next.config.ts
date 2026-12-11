import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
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
    }];
  },
  outputFileTracingIncludes: {
    "/api/triage": ["./raw_intake_samples/**/*"],
    "/api/policies": ["./raw_intake_samples/**/*"],
    "/api/health": ["./raw_intake_samples/**/*"],
  },
};
export default config;
