import { apiResult } from "../boundary";

export function GET() {
  return apiResult({ status: "alive" });
}
