import { addBought } from "@/lib/groceries";
import { appWrite } from "@/lib/http";

export const POST = appWrite(addBought);
