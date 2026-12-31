import { botRead } from "@/lib/http";
import { listLinks } from "@/lib/links";

export const GET = botRead(({ q, url }) => listLinks(q, url));
