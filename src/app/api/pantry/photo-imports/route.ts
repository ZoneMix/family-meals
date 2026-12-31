import { appRead } from "@/lib/http";
import { listImports } from "@/lib/imports";

export const GET = appRead(({ q, url }) => listImports(q, url));
