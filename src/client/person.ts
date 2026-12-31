import { createContext, useContext, useEffect } from "react";
import type { Household } from "@/lib/types";
import { capitalized } from "./format";
import { createStore, storage } from "./store";

export const HouseholdContext = createContext<Household>({ people: [], kids: [], stores: [], servings: 1 });
export const useHousehold = () => useContext(HouseholdContext);

const KEY = "meals.person";
export const GUEST = "guest";
const store = createStore(GUEST);

export const currentPerson = () => storage.read(KEY) ?? GUEST;

export function choosePerson(person: string): void {
  storage.write(KEY, person);
  store.set(person);
}

/** Who holds this phone. Someone no longer in the household counts as a guest, as they do on the server. */
export function usePerson(): string {
  useEffect(() => store.set(currentPerson()), []);
  const person = store.use();
  return useHousehold().people.some(({ key }) => key === person) ? person : GUEST;
}

const OTHERS: Record<string, string> = { [GUEST]: "Guest", pwa: "Guest", import: "Mealie import" };

/** Names whoever made a change. A bot called "shopping-bot" shows as "Shopping bot". */
export function useActorName(): (actor: string) => string {
  const { people } = useHousehold();
  return (actor) => people.find(({ key }) => key === actor)?.name ?? OTHERS[actor] ?? capitalized(actor.replaceAll("-", " "));
}
