import { appRead } from "@/lib/http";
import { getRecipe } from "@/lib/recipes";

export const GET = appRead(async ({ q, id }) => ({ recipe: await getRecipe(q, id) }));
