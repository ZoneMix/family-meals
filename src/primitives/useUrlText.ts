import { useCallback, useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

/** Free text kept in the address, such as a search, so a refresh or the back button brings it back. */
export function useUrlText(key: string): [string, (next: string) => void] {
  const search = useSyncExternalStore(subscribe, () => window.location.search, () => "");
  const setValue = useCallback(
    (next: string) => {
      const url = new URL(window.location.href);
      if (next === "") url.searchParams.delete(key);
      else url.searchParams.set(key, next);
      window.history.replaceState(window.history.state, "", url);
      window.dispatchEvent(new PopStateEvent("popstate"));
    },
    [key],
  );
  return [new URLSearchParams(search).get(key) ?? "", setValue];
}
