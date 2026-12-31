import { useMemo } from "react";
import { useApi } from "@/client/api";
import { canMake, shelfFrom, type CanMake, type MakeState, type Shelf } from "@/lib/food/can-make";
import type { PantryItem } from "@/lib/types";
import type { AsyncResult } from "@/primitives/AsyncView";
import { Cannot, Missing, Ready } from "./icons";
import { Tag } from "./pieces";

export const MAKE_LABELS: Record<MakeState, string> = { can: "Can make", few: "Missing 1 to 2 items", cannot: "Can't make" };

/** The pantry ready to compare with. It stays pending or failed until there is one, so no state is guessed. */
export function useShelf(): AsyncResult<Shelf> {
  const pantry = useApi<{ items: PantryItem[] }>("/api/pantry");
  return useMemo(() => (pantry.status === "success" ? { status: "success", data: shelfFrom(pantry.data.items) } : pantry), [pantry]);
}

const items = (count: number) => `${count} ${count === 1 ? "item" : "items"}`;

export function MakeTag({ result }: { result: CanMake | null }) {
  if (result === null) return null;
  const { state, missing } = result;
  if (state === "can") return <Tag icon={<Ready size={18} />} tone="good">{MAKE_LABELS.can}</Tag>;
  if (state === "few") return <Tag icon={<Missing size={18} />} tone="attention">Missing {items(missing.length)}: {missing.join(", ")}</Tag>;
  return <Tag icon={<Cannot size={18} />}>{MAKE_LABELS.cannot}, missing {items(missing.length)}</Tag>;
}

export function RecipeMakeTag({ names }: { names: string[] }) {
  const shelf = useShelf();
  return shelf.status === "success" ? <MakeTag result={canMake(names, shelf.data)} /> : null;
}
