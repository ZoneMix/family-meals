import { botWrite } from "@/lib/http";
import { completeLink } from "@/lib/links";

export const POST = botWrite(completeLink, 201);
