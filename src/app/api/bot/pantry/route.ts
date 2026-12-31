import { botRead, botWrite } from "@/lib/http";
import { listPantry, upsertPantry } from "@/lib/pantry";

export const GET = botRead(({ q }) => listPantry(q));
export const POST = botWrite(upsertPantry);
