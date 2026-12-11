import type { NextConfig } from "next";

const config: NextConfig = {
  outputFileTracingIncludes: {
    "/api/triage": ["./raw_intake_samples/**/*"],
    "/api/policies": ["./raw_intake_samples/**/*"],
    "/api/health": ["./raw_intake_samples/**/*"],
  },
};
export default config;
