import { appRead, appWrite } from "@/lib/http";
import { removePhoto, servePantryPhoto } from "@/lib/pantry-photos";

export const GET = appRead(servePantryPhoto);
export const DELETE = appWrite(removePhoto);
