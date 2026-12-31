import { appWrite } from "@/lib/http";
import { changePantry, removePantry } from "@/lib/pantry";

export const PATCH = appWrite(changePantry);
export const DELETE = appWrite(removePantry);
