import { audit } from "./audit";
import type { Query } from "./db";
import { AppError } from "./errors";
import { Fields, requireUuid } from "./fields";
import { addTo, canAdd, type Amount } from "./food/allocate";
import { normalizedName } from "./food/names";
import { guessSection } from "./food/sections";
import { canonicalUnit, round, weigh } from "./food/units";
import type { Writing } from "./http";
import type { PantryItem } from "./types";

const COLUMNS = `id, name, normalized_name, quantity::float8 as quantity, unit, grams::float8 as grams, category, is_staple,
  updated_by, updated_at`;

export const listPantry = async (q: Query): Promise<{ items: PantryItem[] }> => ({
  items: await q<PantryItem>(`select ${COLUMNS} from pantry_items order by category, lower(name), id`),
});

/** Locks the shelf in one order, so 2 people changing it at once take turns. */
export const lockPantry = (q: Query) => q<PantryItem>(`select ${COLUMNS} from pantry_items order by id for update`);

export async function findPantry(q: Query, name: string): Promise<PantryItem | null> {
  const [item] = await q<PantryItem>(`select ${COLUMNS} from pantry_items where normalized_name = $1 for update`, [
    normalizedName(name),
  ]);
  return item ?? null;
}

type PantryValues = Pick<PantryItem, "name" | "quantity" | "unit" | "grams" | "category" | "is_staple">;

export async function savePantry(q: Query, actor: string, item: PantryValues): Promise<PantryItem> {
  const [saved] = await q<PantryItem>(
    `insert into pantry_items (name, normalized_name, quantity, unit, grams, category, is_staple, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (normalized_name) do update set name = excluded.name, quantity = excluded.quantity, unit = excluded.unit,
       grams = excluded.grams, category = excluded.category, is_staple = excluded.is_staple,
       updated_by = excluded.updated_by, updated_at = now()
     returning ${COLUMNS}`,
    [item.name, normalizedName(item.name), item.quantity, item.unit, item.grams, item.category, item.is_staple, actor],
  );
  return saved as PantryItem;
}

export async function setAmount(q: Query, actor: string, id: string, amount: Amount): Promise<PantryItem> {
  const [saved] = await q<PantryItem>(
    `update pantry_items set quantity = $2, unit = $3, grams = $4, updated_by = $5, updated_at = now()
     where id = $1 returning ${COLUMNS}`,
    [id, amount.quantity, amount.unit, amount.grams, actor],
  );
  return saved as PantryItem;
}

/** The weight of a new amount: a known weight per piece carries over while the unit stays the same. */
export function weightFor(name: string, quantity: number, unit: string, before: Amount | null): number | null {
  const sameUnit = before !== null && canonicalUnit(before.unit) === canonicalUnit(unit);
  if (sameUnit && before.grams !== null && before.quantity > 0) return round((before.grams / before.quantity) * quantity);
  return weigh(quantity, unit, name)?.grams ?? null;
}

const amountOf = ({ quantity, unit, grams }: PantryItem): Amount => ({ quantity, unit, grams });

function readValues(body: Record<string, unknown>, before: PantryItem | null, adds = false): PantryValues {
  const fields = new Fields(body);
  const name = fields.text("name", { fallback: before?.name });
  if (name !== "" && normalizedName(name) === "") fields.problem("name", "has to hold a letter or a digit");
  const quantity = fields.number("quantity", { fallback: adds ? 1 : before?.quantity ?? 1 });
  const unit = fields.text("unit", { max: 40, fallback: before?.unit ?? "count" }) || "count";
  const amountChanged = adds || before === null || fields.has("quantity") || fields.has("unit");
  const grams = typeof fields.raw("grams") === "number"
    ? fields.number("grams")
    : amountChanged ? weightFor(name, quantity, unit, before) : before.grams;
  const values: PantryValues = {
    name,
    quantity,
    unit,
    grams,
    category: fields.text("category", { max: 60, fallback: before?.category ?? guessSection(name) }) || "Pantry",
    is_staple: fields.flag("is_staple", before?.is_staple),
  };
  fields.done();
  return values;
}

function sumOf(before: PantryItem | null, added: Amount): Amount {
  if (before && !canAdd(before, added)) {
    throw new AppError(422, "unit_mismatch", `The pantry counts this in "${before.unit}". Give the new amount in that unit, so the two add up.`);
  }
  return addTo(before, added);
}

/** A name that is already there is set to what was sent. With `add`, the amount goes on top of what is there now instead. */
export async function upsertPantry(call: Writing): Promise<{ item: PantryItem; created: boolean }> {
  const name = typeof call.body.name === "string" ? call.body.name : "";
  const fields = new Fields(call.body);
  const adds = fields.flag("add");
  fields.done();
  const before = await findPantry(call.q, name);
  const sent = readValues(call.body, before, adds);
  const { quantity, unit, grams } = sent;
  const item = await savePantry(call.q, call.actor, adds ? { ...sent, ...sumOf(before, { quantity, unit, grams }) } : sent);
  await audit(call, {
    action: "pantry.upsert", type: "pantry_item", id: item.id,
    details: { name: item.name, ...(adds && { added: { quantity, unit, grams } }), before: before && amountOf(before), after: amountOf(item) },
  });
  return { item, created: before === null };
}

async function lockItem(call: Writing): Promise<PantryItem> {
  const [item] = await call.q<PantryItem>(`select ${COLUMNS} from pantry_items where id = $1 for update`, [
    requireUuid(call.id, "pantry item"),
  ]);
  if (!item) throw new AppError(404, "not_found", "There is no pantry item with that id.");
  return item;
}

export async function changePantry(call: Writing): Promise<{ item: PantryItem }> {
  const before = await lockItem(call);
  const next = readValues(call.body, before);
  const other = await findPantry(call.q, next.name);
  if (other && other.id !== before.id) throw new AppError(409, "taken", `${other.name} is already in the pantry.`);
  const [item] = await call.q<PantryItem>(
    `update pantry_items set name = $2, normalized_name = $3, quantity = $4, unit = $5, grams = $6, category = $7, is_staple = $8,
       updated_by = $9, updated_at = now() where id = $1 returning ${COLUMNS}`,
    [before.id, next.name, normalizedName(next.name), next.quantity, next.unit, next.grams, next.category, next.is_staple, call.actor],
  );
  const saved = item as PantryItem;
  await audit(call, {
    action: "pantry.update", type: "pantry_item", id: saved.id,
    details: { name: saved.name, before: amountOf(before), after: amountOf(saved) },
  });
  return { item: saved };
}

export async function removePantry(call: Writing): Promise<{ ok: true; id: string }> {
  const item = await lockItem(call);
  await call.q("delete from pantry_items where id = $1", [item.id]);
  await audit(call, { action: "pantry.delete", type: "pantry_item", id: item.id, details: { name: item.name, before: amountOf(item) } });
  return { ok: true, id: item.id };
}
