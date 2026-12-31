import { audit } from "./audit";
import type { Query } from "./db";
import { AppError } from "./errors";
import { choiceParam, numberParam } from "./fields";
import { withFlags } from "./flags";
import type { Writing } from "./http";
import { readRecipe, type RecipeInput } from "./recipe-input";
import { MEAL_TYPES, type Recipe, type RecipeCard, type RecipeFlags } from "./types";

type Unflagged<T> = Omit<T, keyof RecipeFlags>;

const COLUMNS = `id, title, source_host, source_url, source_kind, meal_type, servings::float8 as servings, prep_minutes,
  high_protein, macros, ingredients, steps, kid_info, photo_filename, awaiting_review, created_by, created_at, updated_at`;
/** Hidden recipes, and imported ones nobody has reviewed yet, are not in the book. */
const IN_BOOK = "hidden = false and awaiting_review = false";
export const RECIPE_ID = /^[a-z0-9-]+$/;

export async function searchRecipes(q: Query, url: URL): Promise<{ recipes: Recipe[]; count: number }> {
  const words = (url.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 200);
  const recipes = await q<Unflagged<Recipe>>(
    `select ${COLUMNS} from recipes
     where ${IN_BOOK}
       and ($1::text is null or meal_type = $1)
       and ($2::float8 is null or (macros ->> 'protein')::float8 >= $2)
       and ($3::float8 is null or (macros ->> 'kcal')::float8 <= $3)
       and ($4 = '' or strpos(lower(title), $4) > 0 or exists (
         select 1 from jsonb_array_elements(ingredients) as line where strpos(lower(line ->> 'name'), $4) > 0))
     order by title, id`,
    [choiceParam(url, "meal_type", MEAL_TYPES), numberParam(url, "min_protein"), numberParam(url, "max_kcal"), words],
  );
  return { recipes: recipes.map(withFlags), count: recipes.length };
}

/** What the recipe book needs to draw, search and score every recipe, without the steps. */
export const recipeCards = async (q: Query): Promise<{ recipes: RecipeCard[] }> => ({ recipes: await cardsWhere(q, IN_BOOK) });
export const unreviewedCards = (q: Query): Promise<RecipeCard[]> => cardsWhere(q, "hidden = false and awaiting_review");

async function cardsWhere(q: Query, condition: string): Promise<RecipeCard[]> {
  const recipes = await q<Unflagged<RecipeCard>>(
    `select id, title, source_host, source_kind, meal_type, servings::float8 as servings, prep_minutes, high_protein, macros,
       photo_filename is not null as has_photo,
       coalesce((select jsonb_agg(line ->> 'name' order by position)
         from jsonb_array_elements(ingredients) with ordinality as lines(line, position)), '[]'::jsonb) as ingredient_names
     from recipes where ${condition} order by title, id`,
  );
  return recipes.map(withFlags);
}

export async function getRecipe(q: Query, id: string): Promise<Recipe> {
  const [recipe] = RECIPE_ID.test(id)
    ? await q<Unflagged<Recipe>>(`select ${COLUMNS} from recipes where id = $1 and hidden = false`, [id])
    : [];
  if (!recipe) throw new AppError(404, "not_found", "There is no recipe with that id.");
  return withFlags(recipe);
}

export async function recipesByIds(q: Query, ids: string[]): Promise<Map<string, Recipe>> {
  if (ids.length === 0) return new Map();
  const found = await q<Unflagged<Recipe>>(
    `select ${COLUMNS} from recipes where ${IN_BOOK} and id in (select jsonb_array_elements_text($1::jsonb))`,
    [JSON.stringify(ids)],
  );
  return new Map(found.map((recipe) => [recipe.id, withFlags(recipe)]));
}

const slugify = (title: string) =>
  title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "") || "recipe";

export const createRecipe = async (call: Writing): Promise<{ recipe: Recipe }> => ({ recipe: await addRecipe(call, readRecipe(call.body)) });

/** Phones keep photos under a recipe's id, so the id of a deleted import would show its photo on another recipe. */
async function deletedIds(q: Query, base: string): Promise<Set<string | null>> {
  const rows = await q<{ entity_id: string | null }>("select entity_id from audit_log where action = 'recipe.discard' and starts_with(entity_id, $1)", [base]);
  return new Set(rows.map(({ entity_id }) => entity_id));
}

/** An imported recipe always waits for a person to review it, whoever sends it. */
export async function addRecipe(call: Writing<unknown>, { id: wanted, ...input }: RecipeInput): Promise<Recipe> {
  const base = wanted ?? slugify(input.title);
  const values = [
    input.title, input.source_host, input.source_url, input.source_kind, input.meal_type, input.servings, input.prep_minutes,
    input.high_protein, JSON.stringify(input.macros), JSON.stringify(input.ingredients), JSON.stringify(input.steps),
    input.kid_info && JSON.stringify(input.kid_info), input.photo_filename, call.actor, input.source_kind === "imported",
  ];
  const deleted = wanted === null ? await deletedIds(call.q, base) : new Set();
  for (let copy = 1; copy <= 100 + deleted.size; copy++) {
    const id = copy === 1 ? base : `${base}-${copy}`;
    if (deleted.has(id)) continue;
    const [recipe] = await call.q<Unflagged<Recipe>>(
      `insert into recipes (id, title, source_host, source_url, source_kind, meal_type, servings, prep_minutes, high_protein,
         macros, ingredients, steps, kid_info, photo_filename, created_by, awaiting_review)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb, $13::jsonb, $14, $15, $16)
       on conflict (id) do nothing returning ${COLUMNS}`,
      [id, ...values],
    );
    if (recipe) {
      await audit(call, { action: "recipe.create", type: "recipe", id: recipe.id, details: { title: recipe.title, source_kind: recipe.source_kind } });
      return withFlags(recipe);
    }
    if (wanted) throw new AppError(409, "taken", `There is already a recipe with the id ${wanted}.`);
  }
  throw new AppError(409, "taken", "Too many recipes share that title. Send an id.");
}
