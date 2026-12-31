import { randomUUID } from "node:crypto";
import { audit } from "./audit";
import type { Query } from "./db";
import { AppError } from "./errors";
import { choiceParam, requireUuid } from "./fields";
import type { Reading, Writing } from "./http";
import { imageKind, pantryFolder, removeImage, saveImage, type ImageKind } from "./images";
import { sendPhoto } from "./photos";
import { MAX_PHOTO_BYTES, MAX_PHOTOS, MAX_UPLOAD_BYTES, PHOTO_REF, type PantryPhoto } from "./types";

type Upload = { bytes: Uint8Array; kind: ImageKind };
type Stored = { id: string; file_name: string };

const COLUMNS = `id, '${PHOTO_REF}' || id as photo_ref, status, content_type, bytes, import_id, uploaded_by, created_at`;
const STATUSES = ["waiting", "itemized"] as const;
/** Some phones send a photo without saying what it is, and then its bytes decide alone. */
const DECLARED = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif", "application/octet-stream", ""];
const megabytes = (bytes: number) => `${bytes / 1_000_000} MB`;

async function readLimited(request: Request): Promise<Uint8Array> {
  const tooBig = () => new AppError(413, "too_big", `Send up to ${megabytes(MAX_UPLOAD_BYTES)} at once.`);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES) throw tooBig();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (request.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_UPLOAD_BYTES) throw tooBig();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function filesIn(request: Request): Promise<File[]> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data")) throw new AppError(415, "not_a_form", "Send the photos as multipart/form-data.");
  const body = await readLimited(request);
  const form = await new Response(body as BodyInit, { headers: { "content-type": type } }).formData().catch(() => {
    throw new AppError(400, "bad_form", "The upload was cut off. Send it again.");
  });
  return form.getAll("photos").filter((entry) => entry instanceof File);
}

/** Checks every photo before any is kept, so an upload is stored whole or not at all. */
export async function readUploads(request: Request): Promise<Upload[]> {
  const files = await filesIn(request);
  if (files.length === 0 || files.length > MAX_PHOTOS) throw new AppError(422, "invalid", `photos has to hold 1 to ${MAX_PHOTOS} files.`);
  return Promise.all(files.map(async (file) => {
    if (file.size > MAX_PHOTO_BYTES) throw new AppError(413, "too_big", `Each photo can be up to ${megabytes(MAX_PHOTO_BYTES)}.`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const kind = DECLARED.includes(file.type.toLowerCase()) ? imageKind(bytes) : null;
    if (kind === null) throw new AppError(415, "not_a_photo", "Send JPEG, PNG, WebP or HEIC photos.");
    return { bytes, kind };
  }));
}

/** Keeps the photos for a bot to itemize. The pantry changes only when a person accepts that list. */
export async function storePhotos(call: Writing<Upload[]>): Promise<{ photos: PantryPhoto[] }> {
  const files = call.body.map(({ bytes, kind }) => ({ id: randomUUID(), bytes, kind }));
  const nameOf = ({ id, kind }: (typeof files)[number]) => `${id}.${kind.extension}`;
  const photos: PantryPhoto[] = [];
  try {
    for (const file of files) {
      await saveImage(pantryFolder(), nameOf(file), file.bytes);
      const [saved] = await call.q<PantryPhoto>(
        `insert into pantry_photos (id, file_name, content_type, bytes, uploaded_by) values ($1, $2, $3, $4, $5) returning ${COLUMNS}`,
        [file.id, nameOf(file), file.kind.type, file.bytes.length, call.actor],
      );
      photos.push(saved as PantryPhoto);
      await audit(call, { action: "pantry_photo.upload", type: "pantry_photo", id: file.id, details: { bytes: file.bytes.length, content_type: file.kind.type } });
    }
  } catch (error) {
    await Promise.all(files.map((file) => removeImage(pantryFolder(), nameOf(file))));
    throw error;
  }
  return { photos };
}

export async function listPhotos(q: Query, url: URL): Promise<{ photos: PantryPhoto[]; waiting_count: number }> {
  const photos = await q<PantryPhoto>(
    `select ${COLUMNS} from pantry_photos where ($1::text is null or status = $1) order by created_at desc, id limit 100`,
    [choiceParam(url, "status", STATUSES)],
  );
  const [waiting] = await q<{ count: number }>("select count(*)::int as count from pantry_photos where status = 'waiting'");
  return { photos, waiting_count: waiting?.count ?? 0 };
}

export async function servePantryPhoto({ q, id, headers }: Reading): Promise<Response> {
  const [photo] = await q<Stored>("select id, file_name from pantry_photos where id = $1", [requireUuid(id, "pantry photo")]);
  return sendPhoto(headers, pantryFolder(), photo?.file_name ?? "", "There is no pantry photo with that id.");
}

/** For a photo taken by mistake. One a bot has already listed stays, because its review shows it. */
export async function removePhoto(call: Writing): Promise<{ ok: true; id: string }> {
  const [photo] = await call.q<Stored & { status: string }>("select id, file_name, status from pantry_photos where id = $1 for update", [
    requireUuid(call.id, "pantry photo"),
  ]);
  if (!photo) throw new AppError(404, "not_found", "There is no pantry photo with that id.");
  if (photo.status !== "waiting") throw new AppError(409, "itemized", "A bot has already listed what this photo shows.");
  await call.q("delete from pantry_photos where id = $1", [photo.id]);
  await audit(call, { action: "pantry_photo.delete", type: "pantry_photo", id: photo.id });
  call.afterCommit(() => removeImage(pantryFolder(), photo.file_name));
  return { ok: true, id: photo.id };
}

const storedId = (ref: string) => (ref.startsWith(PHOTO_REF) ? ref.slice(PHOTO_REF.length) : null);

/** Marks the stored photos a submitted list names. Any other reference is only a note and marks nothing. */
export async function markItemized(call: Writing, importId: string, refs: string[]): Promise<void> {
  const ids = [...new Set(refs.flatMap((ref) => storedId(ref) ?? []))].sort();
  for (const id of ids) {
    const [photo] = await call.q<{ status: string }>("select status from pantry_photos where id = $1 for update", [requireUuid(id, "pantry photo")]);
    if (!photo) throw new AppError(404, "not_found", "There is no pantry photo with that id.");
    if (photo.status !== "waiting") throw new AppError(409, "itemized", "A list of what this photo shows was already sent.");
    await call.q("update pantry_photos set status = 'itemized', import_id = $2 where id = $1", [id, importId]);
  }
}
