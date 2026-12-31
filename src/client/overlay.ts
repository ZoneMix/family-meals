import { addTo } from "@/lib/food/allocate";
import { normalizedName } from "@/lib/food/names";
import { weigh } from "@/lib/food/units";
import {
  SLOTS, type GroceryList, type LinkImports, type PantryItem, type PantryPhoto, type PhotoImport, type PlanReply, type Recipe, type RecipeCard,
  type SlotKey, type Slots,
} from "@/lib/types";
import type { Queued } from "./queue";

type Cards = readonly RecipeCard[];
const NEW = "new-";
/** Added on this phone and not sent yet, so the server has no row to change. */
export const isUnsent = (id: string) => id.startsWith(NEW);

function planWith(reply: PlanReply, change: Queued, cards: Cards): PlanReply {
  const body = change.body ?? {};
  if (body.week_start !== reply.week_start) return reply;
  const { plan } = reply;
  if (change.path === "/api/plan") {
    const sent = (body.slots ?? {}) as Partial<Slots>;
    const slots = { ...plan.slots, ...sent };
    const cooked_slots = Object.fromEntries(Object.entries(plan.cooked_slots).filter(([key]) => slots[key as SlotKey] === plan.slots[key as SlotKey]));
    const targets = (body.targets ?? {}) as Record<string, object>;
    const { batch1_day = plan.batch1_day, batch2_day = plan.batch2_day, status = plan.status } = body as Partial<typeof plan>;
    return {
      ...reply,
      targets: reply.targets.map((target) => {
        const next = { ...target, ...targets[target.person_key] };
        return { ...next, needs_info: ![next.kcal, next.protein_min, next.protein_max, next.carbs, next.fat].some((value) => value !== "") };
      }),
      plan: { ...plan, slots, cooked_slots, batch1_day, batch2_day, status, meals: mealsFor(plan.meals, slots, cards) },
    };
  }
  const recipeId = change.path.match(/^\/api\/recipes\/([^/]+)\/cooked$/)?.[1];
  const slot = SLOTS.find(({ key }) => key === body.slot)?.key;
  if (!recipeId || !slot) return reply;
  const cooked = { at: change.at, actor: change.user, recipe_id: recipeId };
  return {
    ...reply,
    plan: { ...plan, cooked_slots: { ...plan.cooked_slots, [slot]: cooked }, meals: plan.meals.map((meal) => (meal.slot === slot ? { ...meal, cooked } : meal)) },
  };
}

function mealsFor(meals: PlanReply["plan"]["meals"], slots: Slots, cards: Cards) {
  return meals.map((meal) => {
    const id = slots[meal.slot];
    if (id === meal.recipe_id) return meal;
    const card = cards.find((recipe) => recipe.id === id);
    return { ...meal, recipe_id: id, title: card?.title ?? null, high_protein: card?.high_protein ?? false, macros: card?.macros ?? null, cooked: null };
  });
}

function put(items: PantryItem[], next: PantryItem): PantryItem[] {
  const known = items.some(({ id }) => id === next.id);
  return known ? items.map((item) => (item.id === next.id ? next : item)) : [...items, next];
}

function pantryWith(items: PantryItem[], change: Queued): PantryItem[] {
  const body = change.body ?? {};
  const id = change.path.match(/^\/api\/pantry\/([^/]+)$/)?.[1];
  if (id && change.method === "DELETE") return items.filter((item) => item.id !== id);
  const known = items.find((item) => (id ? item.id === id : item.normalized_name === normalizedName(String(body.name ?? ""))));
  if (id) return known ? put(items, { ...known, ...body, updated_by: change.user }) : items;
  const blank: PantryItem = {
    id: `${NEW}${change.id}`, name: String(body.name), normalized_name: normalizedName(String(body.name)), quantity: 0, unit: "count", grams: null,
    category: String(body.category ?? body.section ?? "Pantry"), is_staple: false, updated_by: change.user, updated_at: change.at,
  };
  if (change.path === "/api/pantry" && change.method === "POST") {
    const { add, ...sent } = body;
    const next = { ...(known ?? blank), ...sent };
    const { name, quantity, unit } = next;
    return put(items, add ? { ...next, ...addTo(known ?? null, { quantity, unit, grams: weigh(quantity, unit, name)?.grams ?? null }) } : next);
  }
  if (change.path !== "/api/groceries/bought") return items;
  const grams = Number(body.grams);
  return put(items, { ...(known ?? blank), ...addTo(known ?? null, { quantity: grams, unit: "g", grams }) });
}

function groceriesWith(list: GroceryList, change: Queued): GroceryList {
  if (change.path !== "/api/groceries/bought") return list;
  const sections = list.sections
    .map((group) => ({ ...group, items: group.items.filter(({ name }) => name !== change.body?.name) }))
    .filter(({ items }) => items.length > 0);
  return { ...list, sections, item_count: sections.reduce((sum, { items }) => sum + items.length, 0) };
}

type Imports = { imports: PhotoImport[]; pending_count: number };
function importsWith(reply: Imports, change: Queued): Imports {
  const id = change.path.match(/^\/api\/pantry\/photo-imports\/([^/]+)\/(apply|dismiss)$/)?.[1];
  const imports = reply.imports.filter((entry) => entry.id !== id);
  return { imports, pending_count: reply.pending_count - (reply.imports.length - imports.length) };
}

function linksWith(reply: LinkImports, change: Queued): LinkImports {
  const reviewed = change.path.match(/^\/api\/recipes\/([^/]+)\/(approve|discard)$/)?.[1];
  const dismissed = change.path.match(/^\/api\/link-imports\/([^/]+)\/dismiss$/)?.[1];
  return { links: reply.links.filter(({ id }) => id !== dismissed), recipes: reply.recipes.filter(({ id }) => id !== reviewed) };
}

const photosWith = (reply: { photos: PantryPhoto[] }, change: Queued) =>
  change.method === "DELETE" ? { ...reply, photos: reply.photos.filter(({ id }) => change.path !== `/api/pantry/photos/${id}`) } : reply;

/** What was corrected shows once the server has read it. Until then only the review itself is over. */
const recipeWith = (reply: { recipe: Recipe }, change: Queued) =>
  change.path === `/api/recipes/${reply.recipe.id}/approve` ? { recipe: { ...reply.recipe, awaiting_review: false } } : reply;

/** What a screen shows is the last data from the server with this phone's own changes on top. */
export function withChanges(path: string, data: unknown, changes: readonly Queued[], cards: Cards): unknown {
  const [address] = path.split("?");
  if (address === "/api/plan") return changes.reduce((reply, change) => planWith(reply, change, cards), data as PlanReply);
  if (address === "/api/pantry") return { items: changes.reduce(pantryWith, (data as { items: PantryItem[] }).items) };
  if (address === "/api/groceries") return changes.reduce(groceriesWith, data as GroceryList);
  if (address === "/api/pantry/photo-imports") return changes.reduce(importsWith, data as Imports);
  if (address === "/api/pantry/photos") return changes.reduce(photosWith, data as { photos: PantryPhoto[] });
  if (address === "/api/link-imports") return changes.reduce(linksWith, data as LinkImports);
  if (/^\/api\/recipes\/[^/]+$/.test(address ?? "")) return changes.reduce(recipeWith, data as { recipe: Recipe });
  return data;
}
