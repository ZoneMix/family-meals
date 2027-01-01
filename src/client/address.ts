import { useMemo, useSyncExternalStore, type MouseEvent } from "react";

/** "link" and "imports" are parts of the book, so they have no place of their own in the menu. */
export const VIEWS = ["book", "plan", "pantry", "groceries", "link", "imports"] as const;
export type View = (typeof VIEWS)[number];
export const placeOf = (view: View | undefined) => (view === "link" || view === "imports" ? "book" : view);
export type Address = { view: View; recipe: string | null; week: string | null };

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

function read(search: string): Address {
  const params = new URLSearchParams(search);
  return { view: VIEWS.find((view) => view === params.get("view")) ?? "book", recipe: params.get("recipe"), week: params.get("week") };
}

/** Null until the page runs in the browser, because the saved page is the same file for every address. */
export function useAddress(): Address | null {
  const search = useSyncExternalStore<string | null>(subscribe, () => window.location.search, () => null);
  return useMemo(() => (search === null ? null : read(search)), [search]);
}

export function hrefFor(next: Partial<Address>): string {
  const params = new URLSearchParams();
  if (next.view && next.view !== "book") params.set("view", next.view);
  if (next.recipe) params.set("recipe", next.recipe);
  if (next.week) params.set("week", next.week);
  return params.size === 0 ? "/" : `/?${params}`;
}

export function go(next: Partial<Address>): void {
  const { view, week } = read(window.location.search);
  window.history.pushState({ meals: true }, "", hrefFor({ view, week, ...next }));
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

/** Like `go`, for a step that is over. Back then leads to the screen before it. */
export function swap(next: Partial<Address>): void {
  window.history.replaceState(window.history.state, "", hrefFor({ week: read(window.location.search).week, ...next }));
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

/** Opens a link inside the app, and leaves "open in a new tab" to the browser. */
export function follow(event: MouseEvent, next: Partial<Address>): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  go(next);
}

export function goBack(): void {
  const state: unknown = window.history.state;
  if (typeof state === "object" && state !== null && "meals" in state) window.history.back();
  else go({ recipe: null });
}
