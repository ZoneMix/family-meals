import { send } from "@/client/queue";
import { say } from "@/client/store";
import { Dialog } from "@/primitives/Dialog";
import { ItemForm, type ItemValues } from "./item-form";
import { SheetHead } from "./pieces";

const BLANK: ItemValues = { name: "", quantity: 1, unit: "count", is_staple: false };

export function AddItem({ open, onClose, categories }: { open: boolean; onClose: () => void; categories: string[] }) {
  const save = async (values: ItemValues) => {
    await send({ method: "POST", path: "/api/pantry", body: values, label: values.name });
    say(`${values.name} is in the pantry.`);
    onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} label="Add pantry item">
      <div className="sheet">
        <SheetHead title="Add pantry item" onClose={onClose} />
        {open && <ItemForm start={BLANK} categories={categories} action="Add to pantry" onSave={save} />}
      </div>
    </Dialog>
  );
}
