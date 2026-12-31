import { appRead, appWrite } from "@/lib/http";
import { createRecipe, recipeCards } from "@/lib/recipes";

export const GET = appRead(({ q }) => recipeCards(q));
export const POST = appWrite(createRecipe, 201);
