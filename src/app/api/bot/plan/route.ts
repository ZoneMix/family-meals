import { botRead, botWrite } from "@/lib/http";
import { getPlan } from "@/lib/plan";
import { changePlan } from "@/lib/plan-changes";

export const GET = botRead(({ q, url }) => getPlan(q, url.searchParams.get("week_start")));
export const PATCH = botWrite(changePlan);
