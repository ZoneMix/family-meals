import { useState, type FormEvent } from "react";
import { changePlan } from "@/client/actions";
import { useTask } from "@/client/api";
import { say } from "@/client/store";
import { TARGET_FIELDS, type Target, type TargetField } from "@/lib/types";
import { Button, Input } from "@/primitives/controls";
import { Dialog } from "@/primitives/Dialog";
import { Alert } from "./icons";
import { Problem, SheetHead, Tag } from "./pieces";

const range = (low: string, high: string) => (low && high ? `${low} to ${high}` : low ? `at least ${low}` : high ? `up to ${high}` : "");

function summary(target: Target): string[] {
  const protein = range(target.protein_min, target.protein_max);
  return [
    target.kcal && `${target.kcal} kcal`,
    protein && `${protein} g protein`,
    target.carbs && `${target.carbs} g carbs`,
    target.fat && `${target.fat} g fat`,
  ].filter(Boolean);
}

const LABELS: Record<TargetField, string> = {
  kcal: "Calories", protein_min: "Protein from (g)", protein_max: "Protein to (g)", carbs: "Carbs (g)", fat: "Fat (g)", rule: "Note",
};

function EditTarget({ target, week, onClose }: { target: Target; week: string; onClose: () => void }) {
  const [form, setForm] = useState(() => Object.fromEntries(TARGET_FIELDS.map((field) => [field, target[field]])) as Record<TargetField, string>);
  const { busy, problem, run } = useTask();
  const save = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      await changePlan(week, { targets: { [target.person_key]: form } }, `Targets for ${target.display_name}`);
      say(`Targets for ${target.display_name} are saved.`);
      onClose();
    });
  };
  return (
    <form className="sheet" onSubmit={save}>
      <SheetHead title={`Daily targets for ${target.display_name}`} onClose={onClose} />
      <div className="columns">
        {TARGET_FIELDS.map((field) => (
          <Input key={field} label={LABELS[field]} kind={field === "rule" ? "text" : "number"} value={form[field]} onChange={(value) => setForm({ ...form, [field]: value })} />
        ))}
      </div>
      <Problem text={problem} />
      <Button type="submit" look="primary" disabled={busy}>Save targets</Button>
    </form>
  );
}

export function Targets({ targets, week }: { targets: Target[]; week: string }) {
  const [editing, setEditing] = useState<Target | null>(null);
  return (
    <section className="part">
      <h2>Daily targets</h2>
      <ul className="rows">
        {targets.map((target) => (
          <li key={target.person_key} className="row">
            <span className="row-text">
              <span className="row-name">{target.display_name}</span>
              {target.needs_info
                ? <Tag icon={<Alert size={18} />} tone="attention">Needs info</Tag>
                : <span className="facts soft">{summary(target).map((part) => <span key={part}>{part}</span>)}</span>}
            </span>
            <Button label={`Edit targets for ${target.display_name}`} onClick={() => setEditing(target)}>Edit</Button>
          </li>
        ))}
      </ul>
      <Dialog open={editing !== null} onClose={() => setEditing(null)} label={editing ? `Daily targets for ${editing.display_name}` : "Daily targets"}>
        {editing && <EditTarget key={editing.person_key} target={editing} week={week} onClose={() => setEditing(null)} />}
      </Dialog>
    </section>
  );
}
