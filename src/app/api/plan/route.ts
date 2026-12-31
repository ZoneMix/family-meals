import { appRead, appWrite } from "@/lib/http";
import { getPlan } from "@/lib/plan";
import { changePlan } from "@/lib/plan-changes";

export const GET = appRead(({ q, url }) => getPlan(q, url.searchParams.get("week_start")));
export const PATCH = appWrite(changePlan);
