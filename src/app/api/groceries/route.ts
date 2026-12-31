import { getGroceries } from "@/lib/groceries";
import { appRead } from "@/lib/http";

export const GET = appRead(({ q, url }) => getGroceries(q, url.searchParams.get("week_start")));
