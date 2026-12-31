import { normalizedName } from "./food/names";
import { canonicalUnit } from "./food/units";
import type { ImportItem, ImportLine, PantryItem } from "./types";

/** What each line of a photo import would do to the pantry as it is now. */
export function diffAgainst(items: ImportItem[], pantry: PantryItem[]): ImportLine[] {
  const shelf = new Map(pantry.map((item) => [item.normalized_name, item]));
  return items.map((line, index) => {
    const now = shelf.get(normalizedName(line.item));
    if (!now) return { ...line, index, change: "new", current: null };
    const same = now.quantity === line.quantity && canonicalUnit(now.unit) === canonicalUnit(line.unit);
    const current = { id: now.id, name: now.name, quantity: now.quantity, unit: now.unit };
    return { ...line, index, change: same ? "same" : "update", current };
  });
}
