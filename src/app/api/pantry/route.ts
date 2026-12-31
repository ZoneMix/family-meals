import { appRead, appWrite } from "@/lib/http";
import { listPantry, upsertPantry } from "@/lib/pantry";

export const GET = appRead(({ q }) => listPantry(q));
export const POST = appWrite(upsertPantry);
