import { currentPerson } from "./person";
import { connected, createStore, say, storage } from "./store";

export type Change = { method: "POST" | "PATCH" | "DELETE"; path: string; body?: Record<string, unknown>; label: string };
export type Queued = Change & { id: string; user: string; at: string };
/**
 * "waiting" means it is kept on this phone and goes out once there is a connection. When a request arrived twice,
 * the reply only says so, which is why any part of the data can be missing.
 */
export type Outcome<T> = { state: "saved"; data: Partial<T> } | { state: "waiting"; id: string };
type Waiter = { resolve: (outcome: Outcome<unknown>) => void; reject: (error: Error) => void };

const KEY = "meals.queue";
const RETRY_MS = 15_000;
const TRY_LATER = [408, 429, 502, 503, 504];

export const waiting = createStore<Queued[]>([]);
/** Saved by the server, and shown on top of data that was read before that. */
export const settled = createStore<Queued[]>([]);
export const signedOut = createStore(false);
const waiters = new Map<string, Waiter>();
let sending: string | null = null;
let running = false;
let retry: ReturnType<typeof setTimeout> | undefined;
let whenDrained: () => Promise<void> = async () => undefined;

function load(): Queued[] {
  try {
    const value: unknown = JSON.parse(storage.read(KEY) ?? "null");
    return Array.isArray(value) ? (value as Queued[]) : waiting.get();
  } catch {
    return [];
  }
}
function save(queue: Queued[]): void {
  storage.write(KEY, JSON.stringify(queue));
  waiting.set(queue);
}

/** randomUUID only exists on https, and the app has to work on a plain home address too. */
export function newId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const fields = (change: Change) => Object.keys(change.body ?? {}).sort().join();
/** Ten taps on + become one edit, as long as the earlier one has not left yet. */
function replaces(last: Queued | undefined, next: Queued): boolean {
  return last !== undefined && last.id !== sending && next.method === "PATCH" && next.path.startsWith("/api/pantry/")
    && last.method === "PATCH" && last.path === next.path && last.user === next.user && fields(last) === fields(next);
}

function finish(id: string, act: (waiter: Waiter) => void): boolean {
  const waiter = waiters.get(id);
  waiters.delete(id);
  if (waiter) act(waiter);
  return waiter !== undefined;
}

export function send<T>(change: Change): Promise<Outcome<T>> {
  const next: Queued = { ...change, id: newId(), user: currentPerson(), at: new Date().toISOString() };
  const queue = load();
  const last = queue.at(-1);
  const merged = replaces(last, next);
  if (merged && last) finish(last.id, ({ resolve }) => resolve({ state: "waiting", id: next.id }));
  const result = new Promise<Outcome<T>>((resolve, reject) => {
    waiters.set(next.id, { resolve: resolve as Waiter["resolve"], reject });
  });
  save([...(merged ? queue.slice(0, -1) : queue), next]);
  void flush();
  return result;
}

/** Takes back a change that has not left this phone. */
export function withdraw(id: string): boolean {
  const queue = load();
  if (id === sending || !queue.some((change) => change.id === id)) return false;
  save(queue.filter((change) => change.id !== id));
  return true;
}

type Delivery = { result: "saved"; data: unknown } | { result: "refused"; message: string } | { result: "later" };

async function deliver(change: Queued): Promise<Delivery> {
  try {
    const response = await fetch(change.path, {
      method: change.method,
      headers: { "content-type": "application/json", "x-request-id": change.id, "x-meals-user": change.user },
      body: JSON.stringify(change.body ?? {}),
      redirect: "manual",
    });
    connected.set(true);
    // The home sign-in answers an expired session by sending the phone to its own page.
    signedOut.set(response.type === "opaqueredirect" || response.status === 401);
    if (signedOut.get() || TRY_LATER.includes(response.status)) return { result: "later" };
    const data: unknown = await response.json().catch(() => null);
    if (response.ok) return { result: "saved", data };
    const message = typeof data === "object" && data !== null && "message" in data ? String(data.message) : "The app could not save it.";
    return { result: "refused", message };
  } catch {
    connected.set(false);
    return { result: "later" };
  }
}

/** True when nothing is left to send. */
async function sendAll(): Promise<boolean> {
  for (let next = load()[0]; next; next = load()[0]) {
    const change = next;
    sending = change.id;
    const delivery = await deliver(change);
    sending = null;
    if (delivery.result === "later") {
      for (const { id } of load()) finish(id, ({ resolve }) => resolve({ state: "waiting", id }));
      clearTimeout(retry);
      retry = setTimeout(() => void flush(), RETRY_MS);
      return false;
    }
    if (delivery.result === "saved") {
      settled.set([...settled.get().slice(-200), change]);
      finish(change.id, ({ resolve }) => resolve({ state: "saved", data: delivery.data ?? {} }));
    } else if (!finish(change.id, ({ reject }) => reject(new Error(delivery.message)))) {
      say(`${change.label} was not saved. ${delivery.message}`, true);
    }
    save(load().filter(({ id }) => id !== change.id));
  }
  return true;
}

/** One tab sends at a time, in the order the changes were made. */
export async function flush(): Promise<void> {
  if (running || load().length === 0) return;
  running = true;
  let drained = false;
  try {
    drained = navigator.locks ? await navigator.locks.request("meals.queue", sendAll) : await sendAll();
  } finally {
    running = false;
  }
  if (!drained) return;
  if (load().length > 0) return flush();
  await whenDrained();
}

/** Picks up what an earlier visit left behind, and sends again whenever there may be a connection. */
export function startQueue(onDrained: () => Promise<void>): () => void {
  whenDrained = onDrained;
  waiting.set(load());
  const again = () => void flush();
  const offline = () => connected.set(false);
  const wake = () => {
    if (document.visibilityState === "visible") again();
  };
  const otherTab = (event: StorageEvent) => {
    if (event.key === KEY) waiting.set(load());
  };
  if (!navigator.onLine) offline();
  window.addEventListener("online", again);
  window.addEventListener("offline", offline);
  window.addEventListener("storage", otherTab);
  document.addEventListener("visibilitychange", wake);
  again();
  return () => {
    clearTimeout(retry);
    window.removeEventListener("online", again);
    window.removeEventListener("offline", offline);
    window.removeEventListener("storage", otherTab);
    document.removeEventListener("visibilitychange", wake);
  };
}
