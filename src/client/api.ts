import { useCallback, useEffect, useMemo, useState } from "react";
import type { RecipeCard } from "@/lib/types";
import type { AsyncResult } from "@/primitives/AsyncView";
import { withChanges } from "./overlay";
import { settled, signedOut, waiting } from "./queue";
import { connected, createStore } from "./store";

/** `includes` names the saved changes the data already holds, so none is counted twice. */
type Entry = { data: unknown; includes: ReadonlySet<string> } | { problem: Error };
const cache = createStore<ReadonlyMap<string, Entry>>(new Map());
const shown = new Map<string, number>();
const lastLive = new Map<string, ReadonlySet<string>>();
const CARDS = "/api/recipes";

async function read(path: string): Promise<Entry> {
  const includes = new Set(settled.get().map(({ id }) => id));
  try {
    const response = await fetch(path, { redirect: "manual", headers: { accept: "application/json" } });
    // The service worker marks what it saved earlier, which is all there is without a connection.
    const live = !response.headers.has("x-meals-saved");
    connected.set(live);
    signedOut.set(response.type === "opaqueredirect" || response.status === 401);
    const data: unknown = await response.json().catch(() => null);
    if (response.ok && data !== null) {
      if (live) lastLive.set(path, includes);
      return { data, includes: lastLive.get(path) ?? new Set() };
    }
    const message = typeof data === "object" && data !== null && "message" in data ? String(data.message) : "This did not load.";
    return { problem: new Error(message) };
  } catch {
    connected.set(false);
    return { problem: new Error("This needs a connection the first time it opens.") };
  }
}

async function refresh(paths: string[]): Promise<void> {
  const entries = await Promise.all(paths.map(async (path) => [path, await read(path)] as const));
  const next = new Map(cache.get());
  for (const [path, entry] of entries) {
    const before = next.get(path);
    if ("data" in entry || !before || "problem" in before) next.set(path, entry);
  }
  cache.set(next);
}

/** Screens that are not open forget what they had, so opening one after a change never shows old data. */
export async function refreshShown(): Promise<void> {
  cache.set(new Map([...cache.get()].filter(([path]) => shown.has(path) || path === CARDS)));
  await refresh([...shown.keys()]);
}

function watch(path: string): () => void {
  shown.set(path, (shown.get(path) ?? 0) + 1);
  if (shown.get(path) === 1) void refresh([path]);
  return () => {
    const left = (shown.get(path) ?? 1) - 1;
    if (left > 0) shown.set(path, left);
    else shown.delete(path);
  };
}

export function useApi<T>(path: string): AsyncResult<T> {
  const entries = cache.use();
  const queue = waiting.use();
  const saved = settled.use();
  useEffect(() => watch(path), [path]);
  const entry = entries.get(path);
  const cards = entries.get(CARDS);
  return useMemo((): AsyncResult<T> => {
    if (!entry) return { status: "pending" };
    if ("problem" in entry) return { status: "error", error: entry.problem };
    const known = cards && "data" in cards ? (cards.data as { recipes: RecipeCard[] }).recipes : [];
    const ids = new Set(queue.map(({ id }) => id));
    const changes = [...saved.filter(({ id }) => !entry.includes.has(id) && !ids.has(id)), ...queue];
    return { status: "success", data: withChanges(path, entry.data, changes, known) as T };
  }, [entry, cards, queue, saved, path]);
}

export const retry = (path: string): Promise<void> => refresh([path]);

/** Runs a button's work once at a time and keeps what went wrong next to it. */
export function useTask(): { busy: boolean; problem: string | null; run: (work: () => Promise<void>) => void } {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = useCallback((work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    work()
      .catch((error: unknown) => setProblem(error instanceof Error ? error.message : "That did not work. Try again."))
      .finally(() => setBusy(false));
  }, []);
  return { busy, problem, run };
}
