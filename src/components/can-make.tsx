import { useEffect, useMemo } from "react";
import { follow, hrefFor } from "@/client/address";
import { retry, useApi, useTask } from "@/client/api";
import { createStore } from "@/client/store";
import { canMake, MAKE_STATES, shelfFrom, type CanMake, type MakeState, type Shelf } from "@/lib/food/can-make";
import type { PantryItem } from "@/lib/types";
import type { AsyncResult } from "@/primitives/AsyncView";
import { Button, Tile } from "@/primitives/controls";
import { Alert, Cannot, Clock, Jar, Missing, Ready } from "./icons";
import { Tag } from "./pieces";

export const UNCLEAR = "Not enough detail to tell";
export const MAKE_LABELS: Record<MakeState, string> = { can: "Can make", few: "Missing 1 or 2 items", cannot: "Can't make" };
const ICONS = { can: Ready, few: Missing, cannot: Cannot };
const TILE_LABELS = { ...MAKE_LABELS, few: "Missing 1-2" };
const NAMED = 3;
const LATE_MS = 3000;
const PANTRY = "/api/pantry";
const inWords = new Intl.ListFormat("en-US");

/** Shared by all screens, so a slow pantry is waited for once and not again on each of them. */
const late = createStore(false);

/** The pantry ready to compare with. After a few seconds without an answer it counts as failed, so it holds nothing else up. */
export function useShelf(): AsyncResult<Shelf> {
  const pantry = useApi<{ items: PantryItem[] }>(PANTRY);
  const isLate = late.use();
  useEffect(() => {
    if (pantry.status !== "pending") return late.set(false);
    const timer = setTimeout(() => late.set(true), LATE_MS);
    return () => clearTimeout(timer);
  }, [pantry.status]);
  return useMemo(() => {
    if (pantry.status === "success") return { status: "success", data: shelfFrom(pantry.data.items) };
    return pantry.status === "pending" && isLate ? { status: "error", error: new Error("The pantry is slow to load.") } : pantry;
  }, [pantry, isLate]);
}

/** Null until there is food to compare with. An empty pantry is said once for the whole list, not on every recipe. */
export const stockOf = (shelf: AsyncResult<Shelf>): Shelf | null => (shelf.status === "success" && shelf.data.length > 0 ? shelf.data : null);

/** Undefined without a pantry to compare with, and null when the ingredients do not say enough. */
export type Make = CanMake | null | undefined;
export const makeOf = (names: readonly string[], stock: Shelf | null): Make => (stock ? canMake(names, stock) : undefined);

/** What can be made comes first, then what needs the least. Recipes that need the same keep their order. */
export const byNeed = (a: { make: Make }, b: { make: Make }) => (a.make?.missing.length ?? Infinity) - (b.make?.missing.length ?? Infinity) || 0;

function State({ state, children }: { state: MakeState; children: string }) {
  const Icon = ICONS[state];
  return (
    <span className={`make-state ${state}`}>
      <Icon />
      <span>{children}</span>
    </span>
  );
}

const stateText = ({ state, missing }: CanMake) => (state === "few" ? `Missing ${missing.length} ${missing.length === 1 ? "item" : "items"}` : MAKE_LABELS[state]);

/** For a recipe in a list. Long lists of missing food are cut, because the recipe's own page names all of it. */
export function MakeTag({ make }: { make: Make }) {
  if (make === undefined) return null;
  if (make === null) return <Tag icon={<Alert size={18} />}>{UNCLEAR}</Tag>;
  const { missing } = make;
  const named = missing.length > NAMED ? [...missing.slice(0, NAMED - 1), `${missing.length - NAMED + 1} more`] : missing;
  return (
    <span className="make">
      <State state={make.state}>{stateText(make)}</State>
      {missing.length > 0 && <span className="needs">Needs {inWords.format(named)}</span>}
    </span>
  );
}

function Verdict({ names, shelf }: { names: string[]; shelf: Shelf }) {
  const make = canMake(names, shelf);
  if (make === null) return <Tag icon={<Alert size={18} />}>{UNCLEAR}</Tag>;
  const { state, missing } = make;
  if (missing.length === 0) return <><State state={state}>{stateText(make)}</State><p>You have everything for this.</p></>;
  if (shelf.length === 0) return <><State state="cannot">{MAKE_LABELS.cannot}</State><p>Your pantry is empty.</p></>;
  return <><State state={state}>{stateText(make)}</State><p>You still need {inWords.format(missing)}.</p></>;
}

/** What is said in place of an answer, once for a whole screen. */
function Unread({ error }: { error: unknown }) {
  const { busy, run } = useTask();
  return (
    <>
      <Tag icon={<Alert size={18} />} tone="attention">{"Can't tell what you can make"}</Tag>
      <p>{error instanceof Error ? error.message : "The pantry did not load."}</p>
      <Button disabled={busy} onClick={() => run(() => retry(PANTRY))}>Load the pantry again</Button>
    </>
  );
}

export function MakePanel({ names, shelf }: { names: string[]; shelf: AsyncResult<Shelf> }) {
  return (
    <div className="make-panel">
      {shelf.status === "pending" && <Tag icon={<Clock size={18} />}>Checking the pantry</Tag>}
      {shelf.status === "error" && <Unread error={shelf.error} />}
      {shelf.status === "success" && <Verdict names={names} shelf={shelf.data} />}
    </div>
  );
}

type FilterProps = { value: MakeState | "all"; counts: Record<MakeState, number>; onChange: (value: MakeState | "all") => void };

/** How many recipes are in each state. Tapping one shows only those, and tapping it again shows all. */
export function MakeFilter({ value, counts, onChange }: FilterProps) {
  return (
    <div className="tiles" role="group" aria-label="With this pantry" data-filter="">
      {MAKE_STATES.map((state) => {
        const Icon = ICONS[state];
        return (
          <Tile key={state} pressed={value === state} onChange={(on) => onChange(on ? state : "all")}>
            <span className={`tile-count ${state}`}><Icon size={20} />{counts[state]}</span>
            <span className="tile-label">{TILE_LABELS[state]}</span>
          </Tile>
        );
      })}
    </div>
  );
}

/** Above a list of recipes, when there is no pantry to compare them with. */
export function PantryNote({ shelf }: { shelf: AsyncResult<Shelf> }) {
  if (shelf.status === "error") return <div className="make-panel"><Unread error={shelf.error} /></div>;
  if (shelf.status === "pending" || shelf.data.length > 0) return null;
  return (
    <div className="make-panel">
      <State state="cannot">{"Can't make any yet"}</State>
      <p>Your pantry is empty. Add what you have, and each recipe shows if you can make it and what is missing.</p>
      <a className="button plain" href={hrefFor({ view: "pantry" })} onClick={(event) => follow(event, { view: "pantry" })}>
        <Jar />
        Fill the pantry
      </a>
    </div>
  );
}
