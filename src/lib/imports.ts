import { audit } from "./audit";
import type { Query } from "./db";
import { AppError } from "./errors";
import { diffAgainst } from "./diff";
import { choiceParam, Fields, requireUuid } from "./fields";
import { normalizedName } from "./food/names";
import { guessSection } from "./food/sections";
import { canonicalUnit, round } from "./food/units";
import type { Writing } from "./http";
import { findPantry, listPantry, savePantry, weightFor } from "./pantry";
import { markItemized } from "./pantry-photos";
import type { ImportItem, PantryItem, PhotoImport } from "./types";

type StoredImport = Omit<PhotoImport, "diff">;
const COLUMNS = "id, status, submitted_by, photo_ref, notes, items, created_at, reviewed_by, reviewed_at";
const STATUSES = ["pending", "applied", "dismissed"] as const;

const withDiff = async (q: Query, imports: StoredImport[]): Promise<PhotoImport[]> => {
  const { items: pantry } = await listPantry(q);
  return imports.map((entry) => ({ ...entry, diff: diffAgainst(entry.items, pantry) }));
};

export async function listImports(q: Query, url: URL): Promise<{ imports: PhotoImport[]; pending_count: number }> {
  const imports = await q<StoredImport>(
    `select ${COLUMNS} from pantry_photo_imports where ($1::text is null or status = $1) order by created_at desc, id limit 100`,
    [choiceParam(url, "status", STATUSES)],
  );
  const [pending] = await q<{ count: number }>("select count(*)::int as count from pantry_photo_imports where status = 'pending'");
  return { imports: await withDiff(q, imports), pending_count: pending?.count ?? 0 };
}

function readItem(fields: Fields): ImportItem {
  const item = fields.text("item");
  if (item !== "" && normalizedName(item) === "") fields.problem("item", "has to hold a letter or a digit");
  const photo_ref = fields.optionalText("photo_ref", 2000);
  return {
    item,
    quantity: fields.number("quantity"),
    unit: fields.text("unit", { max: 40, fallback: "count" }) || "count",
    ...(photo_ref && { photo_ref }),
  };
}

export async function submitImport(call: Writing): Promise<{ import: PhotoImport }> {
  const fields = new Fields(call.body);
  const items = fields.list("items", 200).map((line, index) => fields.within(`items[${index}]`, line, readItem));
  const photoRef = fields.optionalText("photo_ref", 2000);
  const notes = fields.optionalText("notes", 2000);
  fields.done();
  const saved = await call.q<StoredImport>(
    `insert into pantry_photo_imports (submitted_by, photo_ref, notes, items) values ($1, $2, $3, $4::jsonb) returning ${COLUMNS}`,
    [call.actor, photoRef, notes, JSON.stringify(items)],
  );
  const [created] = (await withDiff(call.q, saved)) as [PhotoImport];
  await markItemized(call, created.id, [photoRef, ...items.map(({ photo_ref }) => photo_ref)].filter((ref) => typeof ref === "string"));
  await audit(call, { action: "pantry_import.submit", type: "pantry_photo_import", id: created.id, details: { items: items.length } });
  return { import: created };
}

async function lockPending(call: Writing): Promise<StoredImport> {
  const [found] = await call.q<StoredImport>(`select ${COLUMNS} from pantry_photo_imports where id = $1 for update`, [
    requireUuid(call.id, "photo import"),
  ]);
  if (!found) throw new AppError(404, "not_found", "There is no photo import with that id.");
  if (found.status !== "pending") throw new AppError(409, "reviewed", `This import was already ${found.status}.`);
  return found;
}

async function review(call: Writing, id: string, status: "applied" | "dismissed"): Promise<PhotoImport> {
  const saved = await call.q<StoredImport>(
    `update pantry_photo_imports set status = $2, reviewed_by = $3, reviewed_at = now() where id = $1 returning ${COLUMNS}`,
    [id, status, call.actor],
  );
  return (await withDiff(call.q, saved))[0] as PhotoImport;
}

/** A photo can show the same food twice. Those lines add up to one amount. */
function mergeRepeats(lines: ImportItem[]): ImportItem[] {
  const merged = new Map<string, ImportItem>();
  for (const line of lines) {
    const key = normalizedName(line.item);
    const before = merged.get(key);
    if (before && canonicalUnit(before.unit) !== canonicalUnit(line.unit)) {
      throw new AppError(422, "invalid", `${line.item} is listed twice with different units. Rename one line or skip it.`);
    }
    merged.set(key, before ? { ...before, quantity: round(before.quantity + line.quantity, 3) } : line);
  }
  return [...merged.values()];
}

/** Sets each accepted line to the amount seen in the photo. Lines left out change nothing. */
export async function applyImport(call: Writing): Promise<{ import: PhotoImport; items: PantryItem[] }> {
  const pending = await lockPending(call);
  const fields = new Fields(call.body);
  const lines = fields.list("lines", 200).map((line, index) => fields.within(`lines[${index}]`, line, readItem));
  fields.done();
  const changes: { item: PantryItem; before: PantryItem | null }[] = [];
  for (const line of mergeRepeats(lines)) {
    const before = await findPantry(call.q, line.item);
    const item = await savePantry(call.q, call.actor, {
      name: before?.name ?? line.item,
      quantity: line.quantity,
      unit: line.unit,
      grams: weightFor(line.item, line.quantity, line.unit, before),
      category: before?.category ?? guessSection(line.item),
      is_staple: before?.is_staple ?? false,
    });
    changes.push({ item, before });
  }
  const reviewed = await review(call, pending.id, "applied");
  await audit(call, {
    action: "pantry_import.apply", type: "pantry_photo_import", id: pending.id,
    details: {
      submitted_by: pending.submitted_by,
      proposed: pending.items.length,
      accepted: changes.map(({ item, before }) => ({
        id: item.id, name: item.name, quantity: item.quantity, unit: item.unit,
        before: before && { quantity: before.quantity, unit: before.unit },
      })),
    },
  });
  return { import: reviewed, items: changes.map(({ item }) => item) };
}

export async function dismissImport(call: Writing): Promise<{ import: PhotoImport }> {
  const pending = await lockPending(call);
  const reviewed = await review(call, pending.id, "dismissed");
  await audit(call, { action: "pantry_import.dismiss", type: "pantry_photo_import", id: pending.id, details: { submitted_by: pending.submitted_by } });
  return { import: reviewed };
}
