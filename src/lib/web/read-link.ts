import { AppError } from "../errors";
import { Fields } from "../fields";
import { readBody } from "../http";
import { imageKind, type ImageKind } from "../images";
import { readRecipe, type RecipeInput } from "../recipe-input";
import type { LinkReason } from "../types";
import { fetchPublic, FetchFailure, problemWith } from "./fetch-public";
import { readRecipePage } from "./recipe-page";

const MAX_URL = 2000;
const PAGE_BYTES = 2_000_000;
const PHOTO_BYTES = 5_000_000;
/** For the page, its redirects and its photo together. */
const TIME_LIMIT_MS = 10_000;

export type LinkPhoto = { bytes: Buffer; kind: ImageKind };
export type ReadLink = { url: string; host: string } & (
  | { recipe: RecipeInput; photo: LinkPhoto | null }
  | { recipe: null; reason: LinkReason; title: string | null }
);

function textIn(body: Buffer, contentType: string): string {
  const charset = contentType.match(/charset=["']?([\w-]+)/i)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

/** A recipe without its photo is still worth having, so a photo that fails is left out. */
async function photoAt(address: string | null, signal: AbortSignal): Promise<LinkPhoto | null> {
  if (address === null) return null;
  try {
    const { body } = await fetchPublic(new URL(address), { accept: "image/webp,image/jpeg,image/png", maxBytes: PHOTO_BYTES, signal });
    const kind = imageKind(body);
    return kind === null || kind.extension === "heic" ? null : { bytes: body, kind };
  } catch (error) {
    console.error("recipe photo left out:", error instanceof Error ? error.message : "unknown error");
    return null;
  }
}

function linkIn(body: Record<string, unknown>): URL {
  const fields = new Fields(body);
  const text = fields.text("url", { max: MAX_URL });
  const url = URL.canParse(text) ? new URL(text) : null;
  const problem = url ? problemWith(url) : "has to start with http:// or https://";
  if (text !== "" && problem) fields.problem("url", problem);
  else if (url && url.href.length > MAX_URL) fields.problem("url", `has to be ${MAX_URL} characters or fewer once it is encoded`);
  fields.done();
  return url as URL;
}

/** Reads the page behind a link. Without a usable recipe it says why, so a bot can finish it. */
export async function readLink(request: Request): Promise<ReadLink> {
  const url = linkIn(await readBody(request));
  const link = { url: url.href, host: url.hostname.replace(/^www\./, "") };
  const signal = AbortSignal.timeout(TIME_LIMIT_MS);
  try {
    const page = await fetchPublic(url, { accept: "text/html,application/xhtml+xml", maxBytes: PAGE_BYTES, signal });
    const { title, recipe, image } = readRecipePage(textIn(page.body, page.contentType), page.url.href);
    if (!recipe) return { ...link, recipe: null, reason: "no_recipe", title };
    const input = readRecipe({ ...recipe, source_url: link.url, source_host: link.host, source_kind: "imported" });
    return { ...link, recipe: input, photo: await photoAt(image, signal) };
  } catch (error) {
    if (error instanceof FetchFailure) return { ...link, recipe: null, reason: error.reason, title: null };
    // The page's own recipe broke a rule for recipes, which is nothing the sender can fix.
    if (error instanceof AppError && error.code === "invalid") return { ...link, recipe: null, reason: "no_recipe", title: null };
    throw error;
  }
}
