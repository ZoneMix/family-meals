import { useState } from "react";
import { retry, useApi } from "@/client/api";
import { SECTIONS } from "@/lib/food/sections";
import type { PantryItem, PhotoImport } from "@/lib/types";
import { AsyncView } from "@/primitives/AsyncView";
import { Button, Input, Select, Toggle } from "@/primitives/controls";
import { useUrlState } from "@/primitives/useUrlState";
import { useUrlText } from "@/primitives/useUrlText";
import { AddItem } from "./add-item";
import { Barcode, Jar, Plus } from "./icons";
import { ImportReview } from "./import-review";
import { ItemRow } from "./item-row";
import { AddFood } from "./pantry-photos";
import { Blocks, Empty, Failure } from "./pieces";
import { ScanItem } from "./scan";

const PENDING = "/api/pantry/photo-imports?status=pending";

function grouped(items: PantryItem[]): [category: string, items: PantryItem[]][] {
  const groups = new Map<string, PantryItem[]>();
  for (const item of items) groups.set(item.category, [...(groups.get(item.category) ?? []), item]);
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}

export const categoriesOf = (items: PantryItem[]) => [...new Set([...SECTIONS, ...items.map(({ category }) => category)])];

function Inventory({ items }: { items: PantryItem[] }) {
  const [words, setWords] = useUrlText("find");
  const [category, setCategory] = useUrlText("category");
  const [kind, setKind] = useUrlState("only", ["all", "staples"]);
  const wanted = words.trim().toLowerCase();
  const found = items.filter(
    (item) => item.name.toLowerCase().includes(wanted) && (category === "" || item.category === category) && (kind === "all" || item.is_staple),
  );
  const options = [{ value: "", label: "All categories" }, ...[...new Set(items.map((item) => item.category))].sort().map((name) => ({ value: name, label: name }))];
  return (
    <>
      <div className="filters" role="search">
        <Input label="Search pantry" kind="search" value={words} onChange={setWords} />
        <Select label="Category" value={category} options={options} onChange={setCategory} />
        <Toggle pressed={kind === "staples"} onChange={(on) => setKind(on ? "staples" : "all")}>Staples only</Toggle>
      </div>
      {found.length === 0 && <p className="empty" data-empty="">Nothing in the pantry fits these filters.</p>}
      <div className="aisles">
        {grouped(found).map(([name, group]) => (
          <section key={name} className="part">
            <h2>{name}</h2>
            <ul className="rows">
              {group.map((item) => <ItemRow key={item.id} item={item} categories={categoriesOf(items)} />)}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

export function PantryScreen() {
  const pantry = useApi<{ items: PantryItem[] }>("/api/pantry");
  const imports = useApi<{ imports: PhotoImport[] }>(PENDING);
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const items = pantry.status === "success" ? pantry.data.items : [];
  const pending = pantry.status === "success" && imports.status === "success" ? imports.data.imports : [];
  return (
    <section className="screen">
      <h1>Pantry</h1>
      <AddFood>
        {/* A scan adds to what is there, so what is there has to be known first. */}
        <Button disabled={pantry.status !== "success"} onClick={() => setScanning(true)}>
          <Barcode />
          Scan barcode
        </Button>
        <Button onClick={() => setAdding(true)}>
          <Plus />
          Type an item
        </Button>
      </AddFood>
      <AsyncView
        // Shown together with the photo imports above it, so nothing jumps when those arrive.
        result={imports.status === "pending" ? { status: "pending" } : pantry}
        skeleton={<Blocks count={8} />}
        isEmpty={(data) => data.items.length === 0 && pending.length === 0}
        empty={<Empty icon={<Jar size={32} />}><p>Your pantry is empty. Add what you have, and the app shows which recipes you can make.</p></Empty>}
        error={(error) => <Failure error={error} onRetry={() => retry("/api/pantry")} />}
      >
        {(data) => (
          <>
            {pending.map((entry, index) => <ImportReview key={entry.id} entry={entry} pantry={data.items} first={index === 0} />)}
            {data.items.length > 0 && <Inventory items={data.items} />}
          </>
        )}
      </AsyncView>
      <ScanItem open={scanning} onClose={() => setScanning(false)} pantry={items} categories={categoriesOf(items)} />
      <AddItem open={adding} onClose={() => setAdding(false)} categories={categoriesOf(items)} />
    </section>
  );
}
