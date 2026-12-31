import { randomUUID } from "node:crypto";
import { audit } from "./audit";
import type { Query } from "./db";
import { AppError } from "./errors";
import { choiceParam, requireUuid } from "./fields";
import type { Writing } from "./http";
import { photosFolder, removeImage, saveImage } from "./images";
import { readRecipe } from "./recipe-input";
import { addRecipe, unreviewedCards } from "./recipes";
import type { LinkImport, LinkImports, Recipe } from "./types";
import type { LinkPhoto, ReadLink } from "./web/read-link";

const COLUMNS = "id, url, source_host, page_title, status, reason, recipe_id, submitted_by, created_at, finished_by, finished_at";
const STATUSES = ["pending", "done", "dismissed"] as const;

export type Imported = { status: "imported"; recipe: Recipe; import: null } | { status: "pending"; recipe: null; import: LinkImport };

async function withPhoto<T>(photo: LinkPhoto | null, save: (fileName: string | null) => Promise<T>): Promise<T> {
  if (photo === null) return save(null);
  const fileName = `imported-${randomUUID()}.${photo.kind.extension}`;
  await saveImage(photosFolder(), fileName, photo.bytes);
  try {
    return await save(fileName);
  } catch (error) {
    await removeImage(photosFolder(), fileName);
    throw error;
  }
}

/** Saves what the link held: a recipe to review, or the link itself for a bot to finish. */
export async function importLink(call: Writing<ReadLink>): Promise<Imported> {
  const link = call.body;
  if (link.recipe) {
    const { recipe: input, photo } = link;
    const recipe = await withPhoto(photo, (photo_filename) => addRecipe(call, { ...input, photo_filename }));
    return { status: "imported", recipe, import: null };
  }
  const [saved] = await call.q<LinkImport>(
    `insert into link_imports (url, source_host, page_title, reason, submitted_by) values ($1, $2, $3, $4, $5) returning ${COLUMNS}`,
    [link.url, link.host, link.title, link.reason, call.actor],
  );
  await audit(call, { action: "link_import.submit", type: "link_import", id: saved?.id, details: { url: link.url, reason: link.reason } });
  return { status: "pending", recipe: null, import: saved as LinkImport };
}

export async function listLinks(q: Query, url: URL): Promise<{ imports: LinkImport[]; pending_count: number }> {
  const imports = await q<LinkImport>(
    `select ${COLUMNS} from link_imports where ($1::text is null or status = $1) order by created_at desc, id limit 100`,
    [choiceParam(url, "status", STATUSES)],
  );
  const [pending] = await q<{ count: number }>("select count(*)::int as count from link_imports where status = 'pending'");
  return { imports, pending_count: pending?.count ?? 0 };
}

export async function openImports(q: Query): Promise<LinkImports> {
  const links = await q<LinkImport>(`select ${COLUMNS} from link_imports where status = 'pending' order by created_at desc, id`);
  return { links, recipes: await unreviewedCards(q) };
}

async function lockPending(call: Writing): Promise<LinkImport> {
  const [found] = await call.q<LinkImport>(`select ${COLUMNS} from link_imports where id = $1 for update`, [requireUuid(call.id, "link import")]);
  if (!found) throw new AppError(404, "not_found", "There is no link import with that id.");
  if (found.status !== "pending") throw new AppError(409, "finished", `This link import is already ${found.status}.`);
  return found;
}

async function finish(call: Writing, id: string, status: "done" | "dismissed", recipeId: string | null): Promise<LinkImport> {
  const [saved] = await call.q<LinkImport>(
    `update link_imports set status = $2, recipe_id = $3, finished_by = $4, finished_at = now() where id = $1 returning ${COLUMNS}`,
    [id, status, recipeId, call.actor],
  );
  return saved as LinkImport;
}

/** A bot sends the recipe it read from the link, checked like any new recipe. It still waits for a person's review. */
export async function completeLink(call: Writing): Promise<{ import: LinkImport; recipe: Recipe }> {
  const pending = await lockPending(call);
  const input = readRecipe({ ...call.body, source_url: call.body.source_url || pending.url, source_kind: "imported" });
  const recipe = await addRecipe(call, input);
  const done = await finish(call, pending.id, "done", recipe.id);
  await audit(call, { action: "link_import.complete", type: "link_import", id: pending.id, details: { url: pending.url, recipe_id: recipe.id } });
  return { import: done, recipe };
}

export async function dismissLink(call: Writing): Promise<{ import: LinkImport }> {
  const pending = await lockPending(call);
  const dismissed = await finish(call, pending.id, "dismissed", null);
  await audit(call, { action: "link_import.dismiss", type: "link_import", id: pending.id, details: { url: pending.url } });
  return { import: dismissed };
}
