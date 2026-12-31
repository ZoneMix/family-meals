import { appWrite } from "@/lib/http";
import { dismissLink } from "@/lib/links";

export const POST = appWrite(dismissLink);
