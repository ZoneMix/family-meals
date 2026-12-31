import { botRead } from "@/lib/http";
import { servePantryPhoto } from "@/lib/pantry-photos";

export const GET = botRead(servePantryPhoto);
