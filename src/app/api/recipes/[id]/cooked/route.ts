import { cookRecipe } from "@/lib/cooking";
import { appWrite } from "@/lib/http";

export const POST = appWrite(cookRecipe);
