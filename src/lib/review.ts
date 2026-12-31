import { audit } from "./audit";
import { AppError } from "./errors";
import type { Writing } from "./http";
import { photosFolder, removeImage } from "./images";
import { photoPath } from "./photos";
import { readRecipe } from "./recipe-input";
import { getRecipe } from "./recipes";
import type { Recipe } from "./types";

async function lockUnreviewed(call: Writing): Promise<Recipe> {
  await call.q("select 1 from recipes where id = $1 for update", [call.id]);
  const recipe = await getRecipe(call.q, call.id);
  if (!recipe.awaiting_review) throw new AppError(409, "reviewed", "This recipe is already in the book.");
  return recipe;
}

/** Puts an imported recipe in the book, with whatever the person corrected. Fields left out stay as they were read. */
export async function approveRecipe(call: Writing): Promise<{ recipe: Recipe }> {
  const before = await lockUnreviewed(call);
  const { high_protein, source_host, ...kept } = before;
  const input = readRecipe({
    ...kept,
    // Both follow from another field, so a corrected one works them out again.
    ...(call.body.macros === undefined && { high_protein }),
    ...(call.body.source_url === undefined && { source_host }),
    ...call.body,
    source_kind: before.source_kind,
  });
  await call.q(
    `update recipes set title = $2, source_host = $3, source_url = $4, meal_type = $5, servings = $6, prep_minutes = $7, high_protein = $8,
       macros = $9::jsonb, ingredients = $10::jsonb, steps = $11::jsonb, awaiting_review = false, updated_at = now() where id = $1`,
    [before.id, input.title, input.source_host, input.source_url, input.meal_type, input.servings, input.prep_minutes, input.high_protein,
      JSON.stringify(input.macros), JSON.stringify(input.ingredients), JSON.stringify(input.steps)],
  );
  await audit(call, {
    action: "recipe.approve", type: "recipe", id: before.id,
    details: { title: input.title, imported_by: before.created_by, changed: Object.keys(call.body) },
  });
  return { recipe: await getRecipe(call.q, before.id) };
}

/** Deletes an import nobody wants. A recipe in the book cannot be deleted this way. */
export async function discardRecipe(call: Writing): Promise<{ ok: true; id: string }> {
  const { id, title, source_url, photo_filename } = await lockUnreviewed(call);
  await call.q("delete from recipes where id = $1", [id]);
  await audit(call, { action: "recipe.discard", type: "recipe", id, details: { title, source_url } });
  const shared = await call.q("select 1 from recipes where photo_filename = $1 limit 1", [photo_filename]);
  if (shared.length === 0 && photo_filename?.startsWith("imported-") && photoPath(photosFolder(), photo_filename)) {
    call.afterCommit(() => removeImage(photosFolder(), photo_filename));
  }
  return { ok: true, id };
}
