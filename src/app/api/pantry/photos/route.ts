import { appRead, appWriteOf } from "@/lib/http";
import { listPhotos, readUploads, storePhotos } from "@/lib/pantry-photos";

export const GET = appRead(({ q, url }) => listPhotos(q, url));
export const POST = appWriteOf(readUploads, storePhotos, 201);
