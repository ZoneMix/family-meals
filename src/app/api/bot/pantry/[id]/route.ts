import { botWrite } from "@/lib/http";
import { changePantry, removePantry } from "@/lib/pantry";

export const PATCH = botWrite(changePantry);
export const DELETE = botWrite(removePantry);
