import { useEffect, useRef, useState, type FormEvent } from "react";
import { retry, useApi } from "@/client/api";
import { LATER } from "@/client/actions";
import { scan } from "@/client/camera";
import { formatAmount } from "@/client/format";
import { send } from "@/client/queue";
import { say } from "@/client/store";
import { canAdd } from "@/lib/food/allocate";
import { readBarcode } from "@/lib/food/barcode";
import { normalizedName } from "@/lib/food/names";
import { isPack, weigh } from "@/lib/food/units";
import type { Product, ProductReply } from "@/lib/products";
import type { PantryItem } from "@/lib/types";
import { AsyncView } from "@/primitives/AsyncView";
import { Button, Input } from "@/primitives/controls";
import { Dialog } from "@/primitives/Dialog";
import { ItemForm, type ItemValues } from "./item-form";
import { Blocks, Failure, Problem, SheetHead } from "./pieces";
import { ProductTop, ProductView } from "./product";

type Shelf = { pantry: PantryItem[]; categories: string[] };

function Finder({ onFound }: { onFound: (barcode: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState(false);
  useEffect(() => {
    if (!video.current) return;
    const stop = new AbortController();
    scan(video.current, stop.signal)
      .then((barcode) => barcode && onFound(barcode))
      .catch((error: Error) => { if (!stop.signal.aborted) setTrouble(error.message); });
    return () => stop.abort();
  }, [attempt, onFound]);
  const look = (event: FormEvent) => {
    event.preventDefault();
    const barcode = readBarcode(typed);
    setWrong(barcode === null);
    if (barcode) onFound(barcode);
  };
  return (
    <>
      {trouble === null ? (
        <div className="finder">
          <video ref={video} muted playsInline aria-label="What the camera sees" />
          <p>Hold the barcode in view</p>
        </div>
      ) : (
        <div className="group">
          <Problem text={trouble} />
          <Button onClick={() => { setTrouble(null); setAttempt(attempt + 1); }}>Try the camera again</Button>
        </div>
      )}
      <form className="group" onSubmit={look}>
        <Input label="Or type the number under the bars" required value={typed} onChange={(text) => { setTyped(text); setWrong(false); }} />
        <Problem text={wrong ? "That is not a whole product barcode. Check the digits." : null} />
        <div className="actions">
          <Button type="submit">Look up number</Button>
        </div>
      </form>
    </>
  );
}

const onShelf = (pantry: PantryItem[], name: string) => pantry.find((item) => item.normalized_name === normalizedName(name)) ?? null;

/** One more can or jar when this food is kept by the pack, or when its weight is not known. Otherwise what this pack weighs. */
function startFrom(product: Product, before: PantryItem | null): ItemValues {
  const counted = before !== null && (before.grams === null || isPack(before.unit));
  const amount = counted || product.amount === null ? { quantity: 1, unit: before?.unit ?? "count" } : product.amount;
  return { name: before?.name ?? product.name, ...amount, is_staple: before?.is_staple ?? false, ...(before && { category: before.category }) };
}

function AddScanned({ start, pantry, categories, onDone }: Shelf & { start: ItemValues; onDone: () => void }) {
  const before = onShelf(pantry, start.name);
  const save = async (values: ItemValues) => {
    const { name, quantity, unit } = values;
    const shelf = onShelf(pantry, name);
    if (shelf && !canAdd(shelf, { quantity, unit, grams: weigh(quantity, unit, name)?.grams ?? null })) {
      throw new Error(`You have ${formatAmount(shelf.quantity, shelf.unit)} of this. Give the new amount in the same unit, so the two add up.`);
    }
    const outcome = await send<{ item: PantryItem }>({ method: "POST", path: "/api/pantry", body: { ...values, add: true }, label: name });
    if (outcome.state === "waiting") say(`${name} is added. ${LATER}`);
    else {
      const { item } = outcome.data;
      say(item ? `The pantry now has ${name}: ${formatAmount(item.quantity, item.unit)}.` : `${name} is in the pantry.`);
    }
    onDone();
  };
  return (
    <section className="part">
      {before && before.quantity > 0 && <p>You have {formatAmount(before.quantity, before.unit)}. This adds to it.</p>}
      <ItemForm start={start} categories={categories} action="Add to pantry" onSave={save} />
    </section>
  );
}

const BLANK: ItemValues = { name: "", quantity: 1, unit: "count", is_staple: false };

function Found({ barcode, onAgain, onDone, ...shelf }: Shelf & { barcode: string; onAgain: () => void; onDone: () => void }) {
  const path = `/api/products/${barcode}`;
  const result = useApi<ProductReply>(path);
  const [adding, setAdding] = useState(false);
  const again = <Button onClick={onAgain}>Scan another</Button>;
  return (
    <AsyncView
      result={result}
      skeleton={<Blocks count={3} tall />}
      isEmpty={({ product }) => product === null}
      empty={
        <div className="sheet-part">
          <p>Open Food Facts does not know {barcode}. You can still add it by name.</p>
          <AddScanned {...shelf} start={BLANK} onDone={onDone} />
          <div className="actions">{again}</div>
        </div>
      }
      error={(error) => (
        <>
          <Failure error={error} onRetry={() => retry(path)} />
          <div className="actions">{again}</div>
        </>
      )}
    >
      {({ product }) => product && (
        <div className="sheet-part">
          {adding ? (
            <>
              <ProductTop product={product} />
              <AddScanned {...shelf} start={startFrom(product, onShelf(shelf.pantry, product.name))} onDone={onDone} />
              <div className="actions"><Button onClick={() => setAdding(false)}>Back to the score</Button></div>
            </>
          ) : (
            <ProductView product={product}>
              <div className="actions">
                <Button look="primary" onClick={() => setAdding(true)}>Add to pantry</Button>
                {again}
              </div>
            </ProductView>
          )}
        </div>
      )}
    </AsyncView>
  );
}

function Steps({ onClose, ...shelf }: Shelf & { onClose: () => void }) {
  const [barcode, setBarcode] = useState<string | null>(null);
  return barcode === null
    ? <Finder onFound={setBarcode} />
    : <Found key={barcode} {...shelf} barcode={barcode} onAgain={() => setBarcode(null)} onDone={onClose} />;
}

export function ScanItem({ open, onClose, ...shelf }: Shelf & { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} label="Scan barcode">
      <div className="sheet">
        <SheetHead title="Scan barcode" onClose={onClose} />
        {open && <Steps {...shelf} onClose={onClose} />}
      </div>
    </Dialog>
  );
}
