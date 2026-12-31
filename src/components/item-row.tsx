import { useState } from "react";
import { useTask } from "@/client/api";
import { formatAmount } from "@/client/format";
import { isUnsent } from "@/client/overlay";
import { send } from "@/client/queue";
import { say } from "@/client/store";
import type { PantryItem } from "@/lib/types";
import { Button } from "@/primitives/controls";
import { Alert, Minus, Plus, Sending } from "./icons";
import { ItemForm, type ItemValues } from "./item-form";
import { Problem, Tag } from "./pieces";

const STEPS: Record<string, number> = { g: 50, ml: 50, kg: 0.5, lb: 0.5, l: 0.5 };
const stepped = (item: PantryItem, direction: 1 | -1) =>
  Math.max(0, Math.round((item.quantity + direction * (STEPS[item.unit.toLowerCase()] ?? 1)) * 1000) / 1000);

export function ItemRow({ item, categories }: { item: PantryItem; categories: string[] }) {
  const [editing, setEditing] = useState(false);
  const { busy, problem, run } = useTask();
  const path = `/api/pantry/${item.id}`;
  const setQuantity = (quantity: number) =>
    void send({ method: "PATCH", path, body: { quantity }, label: item.name }).catch((error: Error) => say(`${item.name} was not changed. ${error.message}`, true));
  const save = async (values: ItemValues) => {
    await send({ method: "PATCH", path, body: values, label: values.name });
    setEditing(false);
  };
  const remove = () => run(async () => {
    await send({ method: "DELETE", path, label: item.name });
    say(`${item.name} is deleted.`);
  });

  if (editing) {
    return (
      <li className="row editing">
        <ItemForm start={item} categories={categories} action="Save changes" onSave={save}>
          <Button onClick={() => setEditing(false)}>Keep as it was</Button>
          <Button look="quiet" disabled={busy} onClick={remove}>Delete {item.name}</Button>
        </ItemForm>
        <Problem text={problem} />
      </li>
    );
  }
  return (
    <li className="row">
      <span className="row-text">
        <span className="row-name" data-user-content="">{item.name}</span>
        <span className="facts soft">
          {item.quantity > 0 ? <span>{formatAmount(item.quantity, item.unit)}</span> : <Tag icon={<Alert size={16} />} tone="attention">None left</Tag>}
          {item.is_staple && <span>Staple</span>}
        </span>
      </span>
      {isUnsent(item.id) ? (
        <Tag icon={<Sending size={16} />}>Not sent yet</Tag>
      ) : (
        <span className="stepper">
          <Button look="icon" label={`Less ${item.name}`} disabled={item.quantity <= 0} onClick={() => setQuantity(stepped(item, -1))}><Minus /></Button>
          <Button look="icon" label={`More ${item.name}`} onClick={() => setQuantity(stepped(item, 1))}><Plus /></Button>
          <Button look="quiet" label={`Edit ${item.name}`} onClick={() => setEditing(true)}>Edit</Button>
        </span>
      )}
    </li>
  );
}
