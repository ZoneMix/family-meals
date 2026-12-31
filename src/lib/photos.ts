import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { sql } from "./db";
import { photosFolder } from "./images";
import { RECIPE_ID } from "./recipes";

const TYPES: Record<string, string> = {
  ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".heic": "image/heic",
};
const FILE_NAME = /^[a-z0-9-]+\.(webp|jpg|jpeg|png|heic)$/;

/** The file's place in the photo folder, or null for any name that could point elsewhere. */
export function photoPath(folder: string, fileName: string): string | null {
  if (!FILE_NAME.test(fileName)) return null;
  const root = path.resolve(/* turbopackIgnore: true */ folder);
  const file = path.resolve(root, fileName);
  return file.startsWith(root + path.sep) ? file : null;
}

const refuse = (status: number, message: string) =>
  Response.json({ error: status === 400 ? "bad_id" : "not_found", message }, { status, headers: { "cache-control": "no-store" } });

/** Sends a photo out of `folder`, or 404 with `missing` when there is none by that name. */
export async function sendPhoto(asked: Headers, folder: string, fileName: string, missing: string): Promise<Response> {
  const file = photoPath(folder, fileName);
  if (!file) return refuse(404, missing);
  try {
    const { size, mtimeMs } = await stat(/* turbopackIgnore: true */ file);
    const etag = `"${size.toString(36)}-${Math.trunc(mtimeMs).toString(36)}"`;
    const headers = {
      "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
      "cache-control": "private, max-age=86400",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
      etag,
    };
    if (asked.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    return new Response(new Uint8Array(await readFile(/* turbopackIgnore: true */ file)), { headers });
  } catch {
    return refuse(404, missing);
  }
}

export async function servePhoto(request: Request, id: string): Promise<Response> {
  if (!RECIPE_ID.test(id)) return refuse(400, "A recipe id holds only lowercase letters, digits and hyphens.");
  const [recipe] = await sql<{ photo_filename: string | null }>("select photo_filename from recipes where id = $1", [id]);
  return sendPhoto(request.headers, photosFolder(), recipe?.photo_filename ?? "", "This recipe has no photo.");
}
