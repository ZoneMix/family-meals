import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export type MealieRecipe = {
  id: string;
  slug: string;
  name: string;
  image: string | null;
  orgURL: string | null;
  recipeServings: number | null;
  recipeYieldQuantity: number | null;
  totalTimeSeconds: number | null;
  prepTimeSeconds: number | null;
  performTimeSeconds: number | null;
  recipeCategory: { name: string }[] | null;
  nutrition: Record<string, string | null> | null;
  recipeIngredient: { display: string | null; note: string | null }[] | null;
  recipeInstructions: { title: string | null; text: string | null }[] | null;
};
type Page = { total: number; total_pages: number; items: { slug: string }[] };

const RECIPES = "/api/explore/groups/home/recipes";
const TIMEOUT_MS = 30_000;
const AT_ONCE = 5;

/** The only way this importer talks to Mealie. It reads, and has no way to write. */
async function get(baseUrl: string, address: string): Promise<Response> {
  const response = await fetch(new URL(address, baseUrl), { method: "GET", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Mealie answered ${response.status} for ${address}`);
  return response;
}

export async function eachOf<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += AT_ONCE) {
    results.push(...(await Promise.all(items.slice(start, start + AT_ONCE).map(work))));
  }
  return results;
}

export async function readMealie(baseUrl: string): Promise<MealieRecipe[]> {
  const slugs = new Set<string>();
  for (let page = 1, last = 1; page <= last; page++) {
    const found = (await (await get(baseUrl, `${RECIPES}?page=${page}&perPage=50`)).json()) as Page;
    found.items.forEach(({ slug }) => slugs.add(slug));
    last = found.total_pages;
  }
  return eachOf([...slugs], async (slug) =>
    (await (await get(baseUrl, `${RECIPES}/${encodeURIComponent(slug)}`)).json()) as MealieRecipe,
  );
}

export type PhotoResult = { fileName: string | null; outcome: "saved" | "existing" | "none" | "error" };

async function download(baseUrl: string, recipe: MealieRecipe): Promise<Buffer> {
  const folder = `/api/media/recipes/${encodeURIComponent(recipe.id)}/images`;
  const version = encodeURIComponent(recipe.image ?? "");
  let reason: unknown;
  for (const name of ["min-original.webp", "original.webp"]) {
    try {
      const response = await get(baseUrl, `${folder}/${name}?version=${version}`);
      const type = response.headers.get("content-type") ?? "";
      if (!type.startsWith("image/")) throw new Error(`Mealie sent ${type || "no type"} instead of an image`);
      const photo = Buffer.from(await response.arrayBuffer());
      if (photo.length > 0) return photo;
      throw new Error("Mealie sent an empty image");
    } catch (error) {
      reason = error;
    }
  }
  throw reason;
}

export async function savePhoto(baseUrl: string, folder: string, recipe: MealieRecipe, id: string): Promise<PhotoResult> {
  const fileName = `${id}.webp`;
  const file = path.join(folder, fileName);
  const size = await stat(file).then((found) => found.size, () => 0);
  if (size > 0) return { fileName, outcome: "existing" };
  if (!recipe.image) return { fileName: null, outcome: "none" };
  try {
    const photo = await download(baseUrl, recipe);
    await mkdir(folder, { recursive: true });
    // Renamed into place, so a stopped import never leaves half a photo that later looks finished.
    await writeFile(`${file}.part`, photo);
    await rename(`${file}.part`, file);
    return { fileName, outcome: "saved" };
  } catch (error) {
    console.error(`photo for ${id}: ${error instanceof Error ? error.message : "unknown error"}`);
    return { fileName: null, outcome: "error" };
  }
}
