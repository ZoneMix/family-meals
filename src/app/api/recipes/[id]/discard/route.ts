import { appWrite } from "@/lib/http";
import { discardRecipe } from "@/lib/review";

export const POST = appWrite(discardRecipe);
