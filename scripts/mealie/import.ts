import { tx, type Query } from "../../src/lib/db.ts";
import { readCanvas } from "./canvas.ts";
import { idPicker, rowFromCanvas, rowFromMealie, type Existing, type Row } from "./merge.ts";
import { eachOf, readMealie, savePhoto } from "./source.ts";

export type ImportOptions = { baseUrl: string; photosDir: string; canvas: string | null };
export type ImportSummary = {
  total_mealie: number;
  upserted: number;
  photos_saved: number;
  photos_existing: number;
  photo_errors: number;
};

const FIELDS = [
  "mealie_id", "title", "source_host", "source_url", "source_kind", "meal_type", "servings", "prep_minutes", "high_protein",
  "macros", "ingredients", "steps", "kid_info",
] as const;
const JSON_FIELDS = new Set<string>(["macros", "ingredients", "steps", "kid_info"]);

const columns = [...FIELDS, "photo_filename"];
const places = columns.map((field, index) => `$${index + 2}${JSON_FIELDS.has(field) ? "::jsonb" : ""}`);
const tuple = (table: string) => columns.map((field) => `${table}.${field}`).join(", ");
const UPSERT = `insert into recipes (id, ${columns.join(", ")}, created_by) values ($1, ${places.join(", ")}, 'import')
  on conflict (id) do update set ${columns.map((field) => `${field} = excluded.${field}`).join(", ")}, updated_at = now()
  where (${tuple("recipes")}) is distinct from (${tuple("excluded")})`;

async function save(q: Query, row: Row, photo: string | null): Promise<void> {
  const values = FIELDS.map((field) => {
    const value = row[field];
    return JSON_FIELDS.has(field) && value !== null ? JSON.stringify(value) : value;
  });
  await q(UPSERT, [row.id, ...values, photo]);
}

const readExisting = (q: Query) =>
  q<Existing>("select id, mealie_id, source_kind, meal_type, high_protein, macros, ingredients, kid_info from recipes");

/** Copies every Mealie recipe into the book. Running it again changes only what changed in Mealie. */
export async function importMealie({ baseUrl, photosDir, canvas }: ImportOptions): Promise<ImportSummary> {
  const extra = canvas === null ? { mealie: new Map(), added: [] } : readCanvas(canvas);
  const recipes = await readMealie(baseUrl);
  const { existing, picks } = await tx(async (q) => {
    const rows = await readExisting(q);
    const idFor = idPicker(rows);
    return { existing: new Map(rows.map((row) => [row.id, row])), picks: recipes.map((recipe) => ({ recipe, id: idFor(recipe.slug, recipe.id) })) };
  });
  const photos = await eachOf(picks, ({ recipe, id }) => savePhoto(baseUrl, photosDir, recipe, id));
  const rows = picks.map(({ recipe, id }, index) => ({
    row: rowFromMealie(recipe, id, extra.mealie.get(recipe.slug), existing.get(id)),
    photo: photos[index]?.fileName ?? null,
  }));
  const idForAdded = idPicker([...existing.values(), ...rows.map(({ row }) => row)]);
  const added = extra.added.map((recipe) => ({ row: rowFromCanvas(recipe, idForAdded(recipe.id, null)), photo: null }));
  const count = (outcome: string) => photos.filter((photo) => photo.outcome === outcome).length;
  const summary: ImportSummary = {
    total_mealie: recipes.length,
    upserted: rows.length + added.length,
    photos_saved: count("saved"),
    photos_existing: count("existing"),
    photo_errors: count("error"),
  };
  await tx(async (q) => {
    for (const { row, photo } of [...rows, ...added]) await save(q, row, photo);
    await q("insert into audit_log (actor, action, entity_type, details) values ('import', 'recipes.import', 'recipe', $1::jsonb)", [
      JSON.stringify(summary),
    ]);
  });
  return summary;
}
