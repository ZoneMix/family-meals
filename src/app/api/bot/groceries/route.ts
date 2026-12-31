import { getGroceries } from "@/lib/groceries";
import { botRead } from "@/lib/http";

export const GET = botRead(({ q, url }) => getGroceries(q, url.searchParams.get("week_start")));
