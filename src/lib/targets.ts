import { audit } from "./audit";
import type { Query } from "./db";
import type { Fields } from "./fields";
import { household } from "./household";
import type { Writing } from "./http";
import { TARGET_FIELDS, type Member, type Target, type TargetField } from "./types";

type TargetChange = { person: Member; values: Partial<Record<TargetField, string>> };
type TargetRow = Omit<Target, "needs_info" | "display_name">;

const NOTHING_SET = { kcal: "", protein_min: "", protein_max: "", carbs: "", fat: "", rule: "", updated_by: null, updated_at: null };
const everyone = (): Member[] => {
  const { people, kids } = household();
  return [...people, ...kids];
};

export async function listTargets(q: Query): Promise<Target[]> {
  const rows = await q<TargetRow>(
    "select person_key, kcal, protein_min, protein_max, carbs, fat, rule, updated_by, updated_at from household_targets",
  );
  return everyone().map(({ key, name }) => {
    const row = rows.find(({ person_key }) => person_key === key) ?? { person_key: key, ...NOTHING_SET };
    return { ...row, display_name: name, needs_info: TARGET_FIELDS.every((field) => row[field] === "") };
  });
}

function readTarget(fields: Fields): TargetChange["values"] {
  const sent = TARGET_FIELDS.filter((field) => fields.has(field));
  if (sent.length === 0) fields.problem("fields", `needs at least one of ${TARGET_FIELDS.join(", ")}`);
  return Object.fromEntries(
    sent.map((field) => {
      const raw = fields.raw(field);
      if (field === "rule") return [field, fields.text(field, { max: 300, fallback: "" })];
      if (typeof raw === "number") return [field, String(fields.number(field, { max: 20_000 }))];
      const value = fields.text(field, { max: 20, fallback: "" });
      if (value !== "" && !/^\d+(\.\d+)?$/.test(value)) fields.problem(field, "has to be a number, or empty to clear it");
      return [field, value];
    }),
  );
}

/** `targets` maps a person to the fields to change, such as `{ "sam": { "protein_min": "90" } }`. */
export function readTargets(fields: Fields): TargetChange[] {
  const members = everyone();
  return Object.entries(fields.object("targets")).flatMap(([key, value]) => {
    const person = members.find((member) => member.key === key);
    if (person) return [{ person, values: fields.within(`targets.${key}`, value, readTarget) }];
    fields.problem(`targets.${key}`, `is not a person. Use ${members.map((member) => member.key).join(", ")}`);
    return [];
  });
}

export async function changeTargets(call: Writing, changes: TargetChange[]): Promise<void> {
  for (const { person, values } of changes) {
    await call.q(
      `insert into household_targets as t (person_key, kcal, protein_min, protein_max, carbs, fat, rule, updated_by, display_name)
         values ($1, coalesce($2, ''), coalesce($3, ''), coalesce($4, ''), coalesce($5, ''), coalesce($6, ''), coalesce($7, ''), $8, $9)
       on conflict (person_key) do update set kcal = coalesce($2, t.kcal), protein_min = coalesce($3, t.protein_min),
         protein_max = coalesce($4, t.protein_max), carbs = coalesce($5, t.carbs), fat = coalesce($6, t.fat), rule = coalesce($7, t.rule),
         updated_by = $8, updated_at = now()`,
      [person.key, ...TARGET_FIELDS.map((field) => values[field] ?? null), call.actor, person.name],
    );
    await audit(call, { action: "targets.update", type: "household_target", id: person.key, details: { after: values } });
  }
}
