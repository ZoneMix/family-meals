import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useTask } from "@/client/api";
import { numberIn } from "@/client/format";
import { COUNT_UNITS } from "@/lib/food/units";
import { Button, Check, Input, Select } from "@/primitives/controls";
import { Problem } from "./pieces";

export type ItemValues = { name: string; quantity: number; unit: string; category?: string; is_staple: boolean };
type Props = {
  start: ItemValues;
  categories: string[];
  action: string;
  onSave: (values: ItemValues) => Promise<void>;
  children?: ReactNode;
};

const MEASURES = ["count", "lb", "oz", "g", "kg", "cup", "tbsp", "tsp", "gallon", "ml", "l"];
export const UNITS = [...new Set([...MEASURES, ...COUNT_UNITS])];
/** The server sorts a new item by its name when no category is picked. */
const BY_NAME = { value: "", label: "Sort by name" };

export function ItemForm({ start, categories, action, onSave, children }: Props) {
  const units = useId();
  const [name, setName] = useState(start.name);
  const [quantity, setQuantity] = useState(String(start.quantity));
  const [unit, setUnit] = useState(start.unit);
  const [category, setCategory] = useState(start.category ?? "");
  const [staple, setStaple] = useState(start.is_staple);
  const { busy, problem, run } = useTask();
  const options = [...(start.category ? [] : [BY_NAME]), ...categories.map((value) => ({ value, label: value }))];
  const save = (event: FormEvent) => {
    event.preventDefault();
    run(() => onSave({
      name: name.trim(), quantity: numberIn(quantity) ?? 0, unit: unit.trim() || "count", is_staple: staple, ...(category !== "" && { category }),
    }));
  };
  return (
    <form className="item-form" onSubmit={save}>
      <Input label="Name" required value={name} onChange={setName} />
      <div className="columns">
        <Input label="Amount" kind="number" required value={quantity} onChange={setQuantity} />
        <Input label="Unit" value={unit} onChange={setUnit} suggestions={{ id: units, values: UNITS }} />
        <Select label="Category" value={category} options={options} onChange={setCategory} />
      </div>
      <Check checked={staple} onChange={setStaple}>Staple, never put it on the grocery list while some is left</Check>
      <Problem text={problem} />
      <div className="actions">
        <Button type="submit" look="primary" disabled={busy}>{action}</Button>
        {children}
      </div>
    </form>
  );
}
