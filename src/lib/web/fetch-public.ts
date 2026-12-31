import type { IncomingMessage } from "node:http";
import { pipeline, type Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { AppError } from "../errors";
import { isPublicAddress } from "./addresses";
import { addressesOf, getFrom, hostOf } from "./wire";

const MAX_REDIRECTS = 3;
const REDIRECTS = [301, 302, 303, 307, 308];
const HEADERS = { "user-agent": "Mozilla/5.0 (compatible; FamilyMeals/1.0)", "accept-language": "en", "accept-encoding": "gzip, deflate, br" };
const DECODERS: Record<string, () => NodeJS.ReadWriteStream & Readable> = {
  gzip: createGunzip, "x-gzip": createGunzip, br: createBrotliDecompress, deflate: createInflate,
};

export type Fetched = { url: URL; contentType: string; body: Buffer };
type Limits = { accept: string; maxBytes: number; signal: AbortSignal };

/** The address is allowed, but nothing usable came back. */
export class FetchFailure extends Error {
  constructor(readonly reason: "unreachable" | "too_big", message: string) {
    super(message);
  }
}

const blocked = (message: string) => new AppError(422, "blocked_url", message);

/** What is wrong with an address before anything is looked up, or null. */
export function problemWith(url: URL): string | null {
  if (url.protocol !== "http:" && url.protocol !== "https:") return "has to start with http:// or https://";
  return url.username !== "" || url.password !== "" ? "cannot hold a user name or password" : null;
}

function untilDone<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

/** One address to connect to. A name with even 1 closed address is refused, so the answer cannot be mixed to slip past. */
async function checkedAddress(url: URL, signal: AbortSignal): Promise<string> {
  const problem = problemWith(url);
  if (problem) throw blocked(`The link leads to an address that ${problem}.`);
  const found = await untilDone(addressesOf(hostOf(url)), signal);
  if (!found.every(isPublicAddress)) throw blocked("That link leads to a private network, so it cannot be imported.");
  const [first] = found;
  if (first === undefined) throw new FetchFailure("unreachable", "the name has no address");
  return first;
}

async function readUpTo(response: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const decoder = DECODERS[response.headers["content-encoding"]?.trim().toLowerCase() ?? ""]?.();
  // The limit counts what comes out, so a small compressed reply cannot grow without end.
  const stream: Readable = decoder ? pipeline(response, decoder, () => undefined) as unknown as Readable : response;
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > maxBytes) throw new FetchFailure("too_big", `more than ${maxBytes} bytes`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } finally {
    response.destroy();
  }
}

const codeOf = (error: unknown) => (typeof error === "object" && error !== null && "code" in error ? error.code : null);

/**
 * Reads a page someone linked to. The scheme, the host and every address it has are checked on each hop,
 * and the connection goes to the address that was checked.
 */
export async function fetchPublic(address: URL, { accept, maxBytes, signal }: Limits): Promise<Fetched> {
  let url = address;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const target = await checkedAddress(url, signal);
      const response = await untilDone(getFrom(target, url, { ...HEADERS, accept }, signal), signal);
      const status = response.statusCode ?? 0;
      const { location } = response.headers;
      if (REDIRECTS.includes(status) && location !== undefined) {
        response.destroy();
        if (!URL.canParse(location, url)) throw new FetchFailure("unreachable", "a redirect to no address");
        url = new URL(location, url);
        continue;
      }
      if (status !== 200) {
        response.destroy();
        throw new FetchFailure("unreachable", `the site answered ${status}`);
      }
      return { url, contentType: response.headers["content-type"] ?? "", body: await readUpTo(response, maxBytes) };
    }
    throw new FetchFailure("unreachable", `more than ${MAX_REDIRECTS} redirects`);
  } catch (error) {
    if (error instanceof AppError || error instanceof FetchFailure) throw error;
    if (codeOf(error) === "ENOTFOUND") throw new AppError(422, "no_such_site", "There is no website at that address. Check the link.");
    throw new FetchFailure("unreachable", error instanceof Error ? error.message : "unknown error");
  }
}
