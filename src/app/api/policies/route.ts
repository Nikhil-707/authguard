import { z } from "zod";
import { policiesResponseSchema } from "../../../contracts/status";
import { loadFixtures } from "../../../data/fixtures";
import { isDate } from "../../../domain/types";
import { apiResult, withPublicRateLimit } from "../boundary";

export const runtime = "nodejs";

const querySchema = z.strictObject({ asOf: z.string().refine(isDate).optional() });

export const GET = withPublicRateLimit((request) => {
  const params = new URL(request.url).searchParams;
  const query = querySchema.safeParse(Object.fromEntries(params));
  if (!query.success || new Set(params.keys()).size !== params.size) {
    return apiResult({ error: "INVALID_POLICY_QUERY" }, 400);
  }
  try {
    const { rules, version } = loadFixtures();
    const asOf = query.data.asOf ?? new Date().toISOString().slice(0, 10);
    const policies = rules.map((rule) => ({
      ...rule, active: rule.from <= asOf && (!rule.through || asOf <= rule.through),
    }));
    return apiResult(policiesResponseSchema.parse({ asOf, version, activeCount: policies.filter(({ active }) => active).length, policies }));
  } catch {
    return apiResult({ error: "POLICY_SNAPSHOT_UNAVAILABLE" }, 503);
  }
});
