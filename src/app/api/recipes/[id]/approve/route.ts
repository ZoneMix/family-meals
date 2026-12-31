import { appWrite } from "@/lib/http";
import { approveRecipe } from "@/lib/review";

export const POST = appWrite(approveRecipe);
