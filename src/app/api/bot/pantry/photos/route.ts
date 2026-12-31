import { botRead } from "@/lib/http";
import { listPhotos } from "@/lib/pantry-photos";

export const GET = botRead(({ q, url }) => listPhotos(q, url));
