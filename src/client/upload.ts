import { MAX_PHOTO_BYTES } from "@/lib/types";
import { refreshShown } from "./api";
import { currentPerson } from "./person";
import { newId, signedOut } from "./queue";
import { connected } from "./store";

const LOST = "That needs a connection. The photo was not sent.";
/** Kept until the server answers, so choosing a photo again after a lost reply does not store it twice. */
const ids = new Map<string, string>();
/** After a photo is deleted, choosing it again is a new upload. */
export const forgetUploads = () => ids.clear();
const keyOf = ({ name, size, lastModified }: File) => [name, size, lastModified].join("/");

async function sendPhoto(file: File): Promise<void> {
  if (file.size > MAX_PHOTO_BYTES) throw new Error(`${file.name} is over ${MAX_PHOTO_BYTES / 1_000_000} MB.`);
  const key = keyOf(file);
  const id = ids.get(key) ?? newId();
  ids.set(key, id);
  const body = new FormData();
  body.append("photos", file);
  const headers = { "x-request-id": id, "x-meals-user": currentPerson() };
  const response = await fetch("/api/pantry/photos", { method: "POST", headers, body, redirect: "manual" }).catch(() => null);
  connected.set(response !== null);
  if (!response) throw new Error(LOST);
  if (response.ok) ids.delete(key);
  signedOut.set(response.type === "opaqueredirect" || response.status === 401);
  if (signedOut.get()) throw new Error("Sign in again, then send the photo.");
  if (response.ok) return;
  const data: unknown = await response.json().catch(() => null);
  throw new Error(typeof data === "object" && data !== null && "message" in data ? String(data.message) : "The photo was not saved.");
}

/** Photos are too large for the queue on the phone, so they go straight to the server, 1 at a time. */
export async function sendPhotos(files: File[], onSent: (count: number) => void): Promise<void> {
  let sent = 0;
  try {
    for (const file of files) {
      await sendPhoto(file);
      onSent(++sent);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : "The photo was not saved.";
    throw new Error(files.length > 1 ? `${sent} of ${files.length} photos were sent. ${reason}` : reason);
  } finally {
    if (sent > 0) await refreshShown();
  }
}
