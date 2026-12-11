import type { NextConfig } from "next";

const config: NextConfig = {
  outputFileTracingIncludes: { "/api/triage": ["./raw_intake_samples/**/*"] },
};
export default config;
