import { appRead, appWriteOf } from "@/lib/http";
import { importLink, openImports } from "@/lib/links";
import { readLink } from "@/lib/web/read-link";

export const GET = appRead(({ q }) => openImports(q));
export const POST = appWriteOf(readLink, importLink, 201);
