import { appWrite } from "@/lib/http";
import { applyImport } from "@/lib/imports";

export const POST = appWrite(applyImport);
