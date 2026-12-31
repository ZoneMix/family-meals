import { useId, useState } from "react";
import { useTask } from "@/client/api";
import { formatAmount, formatTime, numberIn } from "@/client/format";
import { useActorName } from "@/client/person";
import { send } from "@/client/queue";
import { say } from "@/client/store";
import { diffAgainst } from "@/lib/diff";
import { PHOTO_REF, type ImportLine, type PantryItem, type PhotoImport } from "@/lib/types";
import { Button, Check, Input } from "@/primitives/controls";
import { Change, Photo, Plus, Same } from "./icons";
import { UNITS } from "./item-form";
import { photoAddress, StoredPhoto } from "./pantry-photos";
import { Problem, Tag } from "./pieces";

type Line = { item: string; quantity: string; unit: string; accepted: boolean };

function Effect({ line }: { line: ImportLine }) {
  const next = formatAmount(line.quantity, line.unit);
  if (!line.current) return <Tag icon={<Plus size={18} />} tone="good">New: {next}</Tag>;
  if (line.change === "same") return <Tag icon={<Same size={18} />}>No change: {next}</Tag>;
  return <Tag icon={<Change size={18} />} tone="attention">Update: {formatAmount(line.current.quantity, line.current.unit)} to {next}</Tag>;
}

/** Each stored photo the list was read from, so its lines can be checked against what it shows. */
const storedPhotos = ({ photo_ref, items }: PhotoImport) =>
  [...new Set([photo_ref, ...items.map((item) => item.photo_ref)])].flatMap((ref) => (ref?.startsWith(PHOTO_REF) ? [ref.slice(PHOTO_REF.length)] : []));

function StoredPhotos({ ids }: { ids: string[] }) {
  if (ids.length === 0) return null;
  return (
    <ul className="stored-photos">
      {ids.map((id, index) => (
        <li key={id}>
          <a href={photoAddress(id)} target="_blank" rel="noreferrer">
            <StoredPhoto id={id} alt={`Pantry photo ${index + 1}`} />
          </a>
        </li>
      ))}
    </ul>
  );
}

function PhotoLink({ value }: { value: string }) {
  if (value.startsWith(PHOTO_REF)) return null;
  const isWeb = /^https?:\/\//.test(value) && URL.canParse(value);
  return isWeb ? <a href={value} target="_blank" rel="noreferrer">Open the photo</a> : <span data-user-content="">Photo {value}</span>;
}

/** The first import holds the screen's one main button. */
export function ImportReview({ entry, pantry, first }: { entry: PhotoImport; pantry: PantryItem[]; first: boolean }) {
  const units = useId();
  const from = useActorName()(entry.submitted_by);
  const [lines, setLines] = useState<Line[]>(() => entry.items.map(({ item, quantity, unit }) => ({ item, quantity: String(quantity), unit, accepted: true })));
  const { busy, problem, run } = useTask();
  const proposed = lines.map((line) => ({ item: line.item.trim(), quantity: numberIn(line.quantity) ?? 0, unit: line.unit.trim() || "count" }));
  const effects = diffAgainst(proposed, pantry);
  const accepted = proposed.filter((_, index) => lines[index]?.accepted);
  const edit = (index: number, change: Partial<Line>) => setLines(lines.map((line, at) => (at === index ? { ...line, ...change } : line)));
  const review = (action: "apply" | "dismiss", done: string, body: Record<string, unknown> = {}) =>
    run(async () => {
      await send({ method: "POST", path: `/api/pantry/photo-imports/${entry.id}/${action}`, body, label: "The photo import" });
      say(done);
    });

  return (
    <section className="import" aria-label={`Photo import from ${from}`}>
      <h2><Photo /> Photo import to review</h2>
      <p className="facts soft">
        <span>From {from}</span>
        <span>{formatTime(entry.created_at)}</span>
        {entry.photo_ref && <PhotoLink value={entry.photo_ref} />}
      </p>
      <StoredPhotos ids={storedPhotos(entry)} />
      {entry.notes && <p data-user-content="">{entry.notes}</p>}
      <ul className="import-lines">
        {lines.map((line, index) => (
          <li key={index} className="import-line">
            <Check checked={line.accepted} label={`Accept ${line.item}`} onChange={(checked) => edit(index, { accepted: checked })}>
              {line.accepted && effects[index] ? <Effect line={effects[index]} /> : <span className="soft">Skipped</span>}
            </Check>
            <div className="import-fields">
              <Input label="Item" hideLabel value={line.item} onChange={(item) => edit(index, { item })} />
              <Input label={`Amount of ${line.item}`} hideLabel kind="number" value={line.quantity} onChange={(quantity) => edit(index, { quantity })} />
              <Input label={`Unit of ${line.item}`} hideLabel value={line.unit} onChange={(unit) => edit(index, { unit })} suggestions={{ id: `${units}-${index}`, values: UNITS }} />
            </div>
          </li>
        ))}
      </ul>
      <Problem text={problem} />
      <div className="actions">
        <Button
          look={first ? "primary" : "plain"}
          disabled={busy || accepted.length === 0}
          onClick={() => review("apply", `${accepted.length} ${accepted.length === 1 ? "item is" : "items are"} set in the pantry.`, { lines: accepted })}
        >
          Accept selected
        </Button>
        <Button disabled={busy} onClick={() => review("dismiss", "The photo import is dismissed. The pantry did not change.")}>Dismiss</Button>
      </div>
    </section>
  );
}
