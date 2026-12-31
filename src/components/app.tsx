"use client";

import { useEffect } from "react";
import { follow, hrefFor, placeOf, useAddress, type Address, type View } from "@/client/address";
import { refreshShown, useApi } from "@/client/api";
import { choosePerson, GUEST, HouseholdContext, useHousehold, usePerson } from "@/client/person";
import { signedOut, startQueue, waiting } from "@/client/queue";
import { connected, dismissNotice, notices } from "@/client/store";
import type { Household, LinkImports, PhotoImport } from "@/lib/types";
import { Button, Segments } from "@/primitives/controls";
import { BookScreen } from "./book";
import { GroceriesScreen } from "./groceries";
import { Alert, Book, Calendar, Cart, Close, Jar, Offline, Sending, Tick } from "./icons";
import { ImportsScreen, LinkScreen } from "./link-imports";
import { PantryScreen } from "./pantry";
import { Blocks, Tag } from "./pieces";
import { PlanScreen } from "./plan";
import { RecipeScreen } from "./recipe";

const PLACES: { view: View; label: string; Icon: typeof Book }[] = [
  { view: "book", label: "Book", Icon: Book },
  { view: "plan", label: "Plan", Icon: Calendar },
  { view: "pantry", label: "Pantry", Icon: Jar },
  { view: "groceries", label: "Groceries", Icon: Cart },
];

const edits = (count: number) => `${count} ${count === 1 ? "edit" : "edits"} waiting`;

function Connection() {
  const online = connected.use();
  const out = signedOut.use();
  const count = waiting.use().length;
  return (
    <div className="connection" role="status">
      {out ? (
        <Tag icon={<Alert size={18} />} tone="attention">Signed out{count > 0 && `, ${edits(count)}`}</Tag>
      ) : !online ? (
        <Tag icon={<Offline size={18} />} tone="attention">Offline{count > 0 && `, ${edits(count)}`}</Tag>
      ) : count > 0 ? (
        <Tag icon={<Sending size={18} />}>Sending {count} {count === 1 ? "edit" : "edits"}</Tag>
      ) : null}
      {out && <Button look="quiet" onClick={() => window.location.reload()}>Sign in</Button>}
    </div>
  );
}

function Count({ count = 0, what }: { count?: number; what?: string }) {
  if (what === undefined) return null;
  return (
    <>
      <span className="count">{count > 0 && count}</span>
      {count > 0 && <span className="sr">{what}</span>}
    </>
  );
}

function WhoIsHere() {
  const { people } = useHousehold();
  const person = usePerson();
  if (people.length === 0) return null;
  const options = [...people.map(({ key, name }) => ({ value: key, label: name })), { value: GUEST, label: "Guest" }];
  return <Segments label="Who is using this phone" value={person} options={options} onChange={choosePerson} />;
}

function Nav({ address }: { address: Address | null }) {
  const imports = useApi<{ imports: PhotoImport[]; pending_count: number }>("/api/pantry/photo-imports?status=pending");
  const links = useApi<LinkImports>("/api/link-imports");
  const toReview: Partial<Record<View, { count: number; what: string }>> = {
    book: { count: links.status === "success" ? links.data.recipes.length : 0, what: "imported recipes to review" },
    pantry: { count: imports.status === "success" ? imports.data.pending_count : 0, what: "photo imports to review" },
  };
  return (
    <nav aria-label="Screens">
      {PLACES.map(({ view, label, Icon }) => (
        <a
          key={view}
          href={hrefFor({ view, week: address?.week ?? null })}
          aria-current={placeOf(address?.view) === view ? "page" : undefined}
          onClick={(event) => follow(event, { view, recipe: null })}
        >
          <Icon size={24} />
          <span>{label}</span>
          <Count {...toReview[view]} />
        </a>
      ))}
    </nav>
  );
}

function Notices() {
  return (
    <div className="notices" role="status">
      {notices.use().map(({ id, text, trouble }) => (
        <p key={id} className="notice">
          {trouble ? <Alert /> : <Tick />}
          <span>{text}</span>
          <Button look="icon" label="Dismiss message" onClick={() => dismissNotice(id)}>
            <Close size={18} />
          </Button>
        </p>
      ))}
    </div>
  );
}

function Screen({ address }: { address: Address | null }) {
  if (address === null) return <Blocks count={4} tall />;
  if (address.recipe) return <RecipeScreen key={address.recipe} id={address.recipe} week={address.week} />;
  if (address.view === "plan") return <PlanScreen week={address.week} />;
  if (address.view === "pantry") return <PantryScreen />;
  if (address.view === "groceries") return <GroceriesScreen week={address.week} />;
  if (address.view === "link") return <LinkScreen />;
  if (address.view === "imports") return <ImportsScreen />;
  return <BookScreen />;
}

export function App({ household }: { household: Household }) {
  const address = useAddress();
  useEffect(() => startQueue(refreshShown), []);
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === "visible") void refreshShown();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    // Once the worker takes over, reading again lets it save what is on screen for later.
    const saveForLater = () => void refreshShown();
    if (process.env.NODE_ENV === "production") {
      navigator.serviceWorker?.addEventListener("controllerchange", saveForLater);
      void navigator.serviceWorker?.register("/sw.js").catch(() => undefined);
    }
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      navigator.serviceWorker?.removeEventListener("controllerchange", saveForLater);
    };
  }, []);
  return (
    <HouseholdContext value={household}>
      <header>
        <div className="top">
          <p className="brand">Family Meals</p>
          <WhoIsHere />
        </div>
        <Connection />
        <Nav address={address} />
      </header>
      <main>
        <Screen address={address} />
      </main>
      <Notices />
    </HouseholdContext>
  );
}
