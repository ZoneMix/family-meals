import { botWriteOf } from "@/lib/http";
import { importLink } from "@/lib/links";
import { readLink } from "@/lib/web/read-link";

export const POST = botWriteOf(readLink, importLink, 201);
