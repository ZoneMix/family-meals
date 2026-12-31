import { useSyncExternalStore } from "react";

/** A value outside React that components can follow. */
export function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const get = () => value;
  const set = (next: T) => {
    if (Object.is(next, value)) return;
    value = next;
    listeners.forEach((listener) => listener());
  };
  return { get, set, use: () => useSyncExternalStore(subscribe, get, () => initial) };
}

/** Safari in private mode and full storage both throw. The app then works without remembering. */
export const storage = {
  read(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write(key: string, value: string): boolean {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
};

export const connected = createStore(true);

export type Notice = { id: number; text: string; trouble: boolean };
export const notices = createStore<Notice[]>([]);
let lastNotice = 0;
const SHOWN_MS = 6000;

export function dismissNotice(id: number): void {
  notices.set(notices.get().filter((notice) => notice.id !== id));
}

/** Trouble stays until it is dismissed. Anything else goes away by itself. */
export function say(text: string, trouble = false): void {
  const id = ++lastNotice;
  notices.set([...notices.get().slice(-2), { id, text, trouble }]);
  if (!trouble) setTimeout(() => dismissNotice(id), SHOWN_MS);
}
