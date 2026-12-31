import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export type ImageKind = { extension: "jpg" | "png" | "webp" | "heic"; type: string };

const HEIC_BRANDS = ["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"];

/** What an image is by its own first bytes. A name or a content type can say anything. */
export function imageKind(bytes: Uint8Array): ImageKind | null {
  const text = Buffer.from(bytes.subarray(0, 12)).toString("latin1");
  if (text.startsWith("\xff\xd8\xff")) return { extension: "jpg", type: "image/jpeg" };
  if (text.startsWith("\x89PNG\r\n\x1a\n")) return { extension: "png", type: "image/png" };
  if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") return { extension: "webp", type: "image/webp" };
  if (text.slice(4, 8) === "ftyp" && HEIC_BRANDS.includes(text.slice(8, 12))) return { extension: "heic", type: "image/heic" };
  return null;
}

export const photosFolder = () => process.env.PHOTOS_DIR?.trim() || (process.env.NODE_ENV === "production" ? "/data/photos" : ".photos");
export const pantryFolder = () => path.join(/* turbopackIgnore: true */ photosFolder(), "pantry");

/** `name` is always one this app made. Renamed into place, so half a photo never looks finished. */
export async function saveImage(folder: string, name: string, bytes: Uint8Array): Promise<void> {
  const file = path.join(/* turbopackIgnore: true */ folder, name);
  await mkdir(/* turbopackIgnore: true */ folder, { recursive: true });
  try {
    await writeFile(/* turbopackIgnore: true */ `${file}.part`, bytes);
    await rename(/* turbopackIgnore: true */ `${file}.part`, file);
  } catch (error) {
    await rm(/* turbopackIgnore: true */ `${file}.part`, { force: true });
    throw error;
  }
}

export async function removeImage(folder: string, name: string): Promise<void> {
  await rm(/* turbopackIgnore: true */ path.join(/* turbopackIgnore: true */ folder, name), { force: true });
}
