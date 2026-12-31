import { after } from "next/server";
import { personFrom, requireBot, requireSameSite } from "./auth";
import { sql, tx, type Query } from "./db";
import { AppError } from "./errors";

export type Body = Record<string, unknown>;
export type Reading = { q: Query; url: URL; id: string; headers: Headers };
export type Writing<B = Body> = Reading & {
  body: B;
  actor: string;
  requestId: string | null;
  /** Runs once the change is saved and the reply is on its way. */
  afterCommit: (task: () => Promise<void>) => void;
};

type Context = { params: Promise<{ id?: string }> };
type Audience = { who: (headers: Headers) => string; guardWrite?: (headers: Headers) => void };

const BODY_LIMIT = 1_000_000;
const NO_STORE = { "cache-control": "private, no-store" };
const APP: Audience = { who: personFrom, guardWrite: requireSameSite };
const BOT: Audience = { who: requireBot };

export async function readBody(request: Request): Promise<Body> {
  const text = await request.text();
  if (text.length > BODY_LIMIT) throw new AppError(413, "too_big", "That is too much in one request.");
  if (text.trim() === "") return {};
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Body;
  } catch {
    // Refused below.
  }
  throw new AppError(400, "bad_json", "Send a JSON object.");
}

function inBackground(task: () => Promise<void>): void {
  const run = () => task().catch((error: unknown) => console.error("background task failed:", messageOf(error)));
  try {
    after(run);
  } catch {
    // Outside a Next.js request, as in unit tests, nothing waits for the reply.
    void run();
  }
}

const OUTAGE = /^(08|57P|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EPIPE)/;
/** The database is away for now, so the same request can work in a moment. */
const isOutage = (error: unknown) =>
  OUTAGE.test(String(codeOf(error) ?? "")) || /connection terminated|timeout exceeded when trying to connect/i.test(messageOf(error));
const messageOf = (error: unknown) => (error instanceof Error ? error.message : "unknown error");
const codeOf = (error: unknown) => (typeof error === "object" && error !== null && "code" in error ? error.code : undefined);

function failure(error: unknown): Response {
  if (error instanceof AppError) {
    return Response.json({ error: error.code, message: error.message, ...error.extra }, { status: error.status, headers: NO_STORE });
  }
  if (codeOf(error) === "23505") {
    return Response.json({ error: "conflict", message: "Something with that name is already there." }, { status: 409, headers: NO_STORE });
  }
  console.error("request failed:", messageOf(error));
  if (isOutage(error)) {
    return Response.json({ error: "unavailable", message: "The database cannot be reached. Try again in a moment." }, { status: 503, headers: NO_STORE });
  }
  return Response.json({ error: "server", message: "Something went wrong here. Nothing was changed." }, { status: 500, headers: NO_STORE });
}

/** A phone that lost the reply sends the same change again. The audit log already holds its id. */
async function alreadyDone(q: Query, requestId: string | null): Promise<boolean> {
  if (requestId === null) return false;
  await q("select pg_advisory_xact_lock(hashtext($1))", [requestId]);
  return (await q("select 1 from audit_log where details ->> 'request_id' = $1 limit 1", [requestId])).length > 0;
}

function requestIdOf(headers: Headers): string | null {
  const id = headers.get("x-request-id");
  return id && /^[A-Za-z0-9-]{16,64}$/.test(id) ? id : null;
}

const reads = (audience: Audience) => (handler: (call: Reading) => Promise<object>) =>
  async (request: Request, context?: Context): Promise<Response> => {
    try {
      audience.who(request.headers);
      const id = (await context?.params)?.id ?? "";
      const result = await handler({ q: sql, url: new URL(request.url), id, headers: request.headers });
      return result instanceof Response ? result : Response.json(result, { headers: NO_STORE });
    } catch (error) {
      return failure(error);
    }
  };

/** `read` runs before the transaction opens, so slow work such as fetching a page holds no database connection. */
const writesOf = (audience: Audience) => <B>(read: (request: Request) => Promise<B>, handler: (call: Writing<B>) => Promise<object>, status = 200) =>
  async (request: Request, context?: Context): Promise<Response> => {
    try {
      const actor = audience.who(request.headers);
      audience.guardWrite?.(request.headers);
      const body = await read(request);
      const id = (await context?.params)?.id ?? "";
      const requestId = requestIdOf(request.headers);
      const tasks: (() => Promise<void>)[] = [];
      const result = await tx(async (q) =>
        (await alreadyDone(q, requestId))
          ? null
          : handler({ q, url: new URL(request.url), id, headers: request.headers, body, actor, requestId, afterCommit: (task) => tasks.push(task) }),
      );
      tasks.forEach(inBackground);
      return result === null
        ? Response.json({ ok: true, replayed: true }, { headers: NO_STORE })
        : Response.json(result, { status, headers: NO_STORE });
    } catch (error) {
      return failure(error);
    }
  };

const writes = (audience: Audience) => (handler: (call: Writing) => Promise<object>, status = 200) =>
  writesOf(audience)(readBody, handler, status);

export const appRead = reads(APP);
export const appWriteOf = writesOf(APP);
export const appWrite = writes(APP);
export const botRead = reads(BOT);
export const botWriteOf = writesOf(BOT);
export const botWrite = writes(BOT);
