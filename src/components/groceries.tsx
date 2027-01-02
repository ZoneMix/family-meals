import { useEffect, useState } from "react";
import { follow, hrefFor } from "@/client/address";
import { retry, useApi } from "@/client/api";
import { bought, buy, unbuy } from "@/client/bought";
import { formatGrams, formatPounds, formatTime, formatWeek, weekOn } from "@/client/format";
import { useActorName, useHousehold } from "@/client/person";
import { say, storage } from "@/client/store";
import type { GroceryItem, GroceryList } from "@/lib/types";
import { AsyncView } from "@/primitives/AsyncView";
import { Button, Check, Select } from "@/primitives/controls";
import { Calendar, Cart, Copy, Ready, Tick, Undo } from "./icons";
import { Blocks, Empty, Failure, Tag, WeekSwitch } from "./pieces";

const STORE_KEY = "meals.store";

function useStore() {
  const stores = [...new Set([...useHousehold().stores, "Other"])];
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => setSaved(storage.read(STORE_KEY)), []);
  const store = stores.find((name) => name === saved) ?? stores[0] ?? "Other";
  const choose = (next: string) => {
    storage.write(STORE_KEY, next);
    setSaved(next);
  };
  return { store, choose, options: stores.map((name) => ({ value: name, label: name })) };
}

const pounds = (item: GroceryItem) => `${item.estimated && item.grams >= 28 ? "about " : ""}${formatPounds(item.grams)}`;
const amount = (item: GroceryItem) => `${pounds(item)} (${formatGrams(item.grams)})`;

function plainList(list: GroceryList, store: string): string {
  const sections = list.sections.map(({ section, items }) => [section, ...items.map((item) => `- ${item.name}, ${amount(item)}`)].join("\n"));
  return [`Groceries from ${store}\n${formatWeek(list.week_start)}`, ...sections].join("\n\n");
}

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    say("The list is copied.");
  } catch {
    say("This browser did not allow copying. Open the app on its https address and try again.", true);
  }
}

function Line({ item, week, store }: { item: GroceryItem; week: string; store: string }) {
  return (
    <li className="row">
      <Check checked={false} onChange={() => void buy(item, week, store)}>
        <span className="buy">
          <span className="row-name" data-user-content="">{item.name}</span>
          <span className="buy-amount">{pounds(item)}</span>
          <span className="soft for" data-user-content="">
            <span>For {item.recipes[0]}</span>{item.recipes.length > 1 && <> <span>and {item.recipes.length - 1} more</span></>}
          </span>
          <span className="soft buy-amount">{formatGrams(item.grams)}</span>
        </span>
        {item.on_hand.length > 0 && <span className="soft">You have {item.on_hand.join(" and ")}</span>}
      </Check>
    </li>
  );
}

const useBought = (week: string) => bought.use().filter((entry) => entry.week === week);

function BoughtList({ week }: { week: string }) {
  const entries = useBought(week);
  if (entries.length === 0) return null;
  return (
    <section className="part">
      <h2>Bought and in the pantry</h2>
      <ul className="rows">
        {entries.map((entry) => (
          <li key={entry.key} className="row arrived">
            <span className="row-text">
              <Tag icon={<Tick size={18} />} tone="good"><span data-user-content="">{entry.name}</span></Tag>
              <span className="soft">{formatPounds(entry.grams)}</span>
            </span>
            <Button look="quiet" label={`Undo ${entry.name}`} disabled={entry.change === null} onClick={() => void unbuy(entry)}>
              <Undo size={18} />
              Undo
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function List({ list }: { list: GroceryList }) {
  const { store, choose, options } = useStore();
  const actorName = useActorName();
  const sent = list.sent_to_cart;
  const done = useBought(list.week_start).length;
  return (
    <>
      {sent && (
        <div className="sent">
          <Tag icon={<Cart />} tone="good">Sent to cart at {sent.store}</Tag>
          <span className="facts soft"><span>{formatTime(sent.timestamp)}</span><span>by {actorName(sent.actor)}</span></span>
          {sent.notes && <p data-user-content="">{sent.notes}</p>}
        </div>
      )}
      <div className="shop">
        <Select label="Store" value={store} options={options} onChange={choose} />
        <Button disabled={list.item_count === 0} onClick={() => void copy(plainList(list, store))}>
          <Copy />
          Copy plain list
        </Button>
      </div>
      {list.item_count + done > 0 && (
        <div className="tally">
          <p className="facts">
            <span>{list.item_count} to buy</span>
            {done > 0 && <span className="soft">{done} bought</span>}
          </p>
          {done > 0 && <progress value={done} max={list.item_count + done} aria-label="Bought so far" />}
        </div>
      )}
      {list.item_count === 0 && list.meals_planned > 0 && <Tag icon={<Ready />} tone="good">You have everything for this week.</Tag>}
      {list.item_count + done === 0 && !(list.meals_planned > 0) && (
        <Empty icon={<Cart size={32} />}>
          <p>Nothing to buy. Plan meals for this week, and what the pantry lacks shows up here.</p>
          <a className="button primary" href={hrefFor({ view: "plan", week: list.week_start })} onClick={(event) => follow(event, { view: "plan", week: list.week_start })}>
            <Calendar />
            Plan this week
          </a>
        </Empty>
      )}
      <div className="aisles">
        {list.sections.map(({ section, items }) => (
          <section key={section} className="part">
            <h2>{section}</h2>
            <ul className="rows">{items.map((item) => <Line key={item.key} item={item} week={list.week_start} store={store} />)}</ul>
          </section>
        ))}
      </div>
      <BoughtList week={list.week_start} />
    </>
  );
}

export function GroceriesScreen({ week }: { week: string | null }) {
  const path = `/api/groceries${week ? `?week_start=${week}` : ""}`;
  const list = useApi<GroceryList>(path);
  const shown = weekOn(week, list.status === "success" ? list.data : null);
  return (
    <section className="screen">
      {shown && <WeekSwitch week={shown} />}
      <AsyncView
        result={list}
        skeleton={<Blocks count={8} />}
        empty={null}
        error={(error) => <Failure error={error} onRetry={() => retry(path)} />}
      >
        {(list) => <List list={list} />}
      </AsyncView>
    </section>
  );
}
