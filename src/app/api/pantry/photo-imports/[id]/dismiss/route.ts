import { appWrite } from "@/lib/http";
import { dismissImport } from "@/lib/imports";

export const POST = appWrite(dismissImport);
