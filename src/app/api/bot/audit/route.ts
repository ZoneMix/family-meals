import { recentAudit } from "@/lib/audit";
import { numberParam } from "@/lib/fields";
import { botRead } from "@/lib/http";

export const GET = botRead(({ q, url }) => recentAudit(q, numberParam(url, "limit", 500) ?? 50));
