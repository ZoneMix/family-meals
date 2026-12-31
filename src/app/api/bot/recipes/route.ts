import { botRead, botWrite } from "@/lib/http";
import { createRecipe, searchRecipes } from "@/lib/recipes";

export const GET = botRead(({ q, url }) => searchRecipes(q, url));
export const POST = botWrite(createRecipe, 201);
