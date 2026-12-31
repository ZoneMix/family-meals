import type { GroceryItem, PantryItem } from "@/lib/types";
import { send, withdraw } from "./queue";
import { createStore, say } from "./store";

type Bought = { key: number; week: string; name: string; grams: number; change: { waitingId: string } | { item: PantryItem; before: PantryItem | null } | null };

/** What was checked off since the app was opened, so a wrong tap can be taken back. */
export const bought = createStore<Bought[]>([]);
let last = 0;
const drop = (key: number) => bought.set(bought.get().filter((entry) => entry.key !== key));

export async function buy(item: GroceryItem, week: string, store: string): Promise<void> {
  const key = ++last;
  bought.set([{ key, week, name: item.name, grams: item.grams, change: null }, ...bought.get()]);
  try {
    const outcome = await send<{ item?: PantryItem; before?: PantryItem | null }>({
      method: "POST",
      path: "/api/groceries/bought",
      body: { name: item.name, grams: item.grams, section: item.section, store },
      label: `${item.name} as bought`,
    });
    const saved = outcome.state === "saved" && outcome.data.item ? { item: outcome.data.item, before: outcome.data.before ?? null } : null;
    const change = outcome.state === "waiting" ? { waitingId: outcome.id } : saved;
    bought.set(bought.get().map((entry) => (entry.key === key ? { ...entry, change } : entry)));
  } catch (error) {
    drop(key);
    say(`${item.name} was not saved. ${error instanceof Error ? error.message : ""}`, true);
  }
}

/** Puts the shelf back to what it was before this item was checked off. */
export async function unbuy({ key, name, change }: Bought): Promise<void> {
  if (change === null) return;
  if ("waitingId" in change) {
    if (withdraw(change.waitingId)) drop(key);
    else say(`${name} was already sent. Change it in the pantry.`, true);
    return;
  }
  const path = `/api/pantry/${change.item.id}`;
  const { before } = change;
  try {
    if (before === null) await send({ method: "DELETE", path, label: name });
    else await send({ method: "PATCH", path, body: { quantity: before.quantity, unit: before.unit, grams: before.grams }, label: name });
    drop(key);
  } catch (error) {
    say(`${name} was not taken back. ${error instanceof Error ? error.message : ""}`, true);
  }
}
