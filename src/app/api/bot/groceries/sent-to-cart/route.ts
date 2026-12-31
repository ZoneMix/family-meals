import { markSentToCart } from "@/lib/groceries";
import { botWrite } from "@/lib/http";

export const POST = botWrite(markSentToCart);
