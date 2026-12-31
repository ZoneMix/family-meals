import { botRead, botWrite } from "@/lib/http";
import { listImports, submitImport } from "@/lib/imports";

export const GET = botRead(({ q, url }) => listImports(q, url));
export const POST = botWrite(submitImport, 201);
