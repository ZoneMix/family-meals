import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
// On globalThis because the dev server loads this module more than once, and every
// copy has to share the one PGlite folder.
const cache = globalThis as unknown as { dbPool?: pg.Pool; dbLocal?: Promise<PGlite> };

function pool(): pg.Pool | null {
  if (databaseUrl === "") return null;
  if (!cache.dbPool) {
    cache.dbPool = new pg.Pool({ connectionString: databaseUrl, max: 10, connectionTimeoutMillis: 5000 });
    // Without a listener, a database restart would end the whole process.
    cache.dbPool.on("error", (error) => console.error("database connection lost:", error.message));
  }
  return cache.dbPool;
}

function local(): Promise<PGlite> {
  if (process.env.NODE_ENV === "production" && !process.env.MEALS_DATA_DIR) {
    throw new Error("DATABASE_URL is not set");
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return cache.dbLocal;
}

export const sql: Query = async <T>(text: string, params: unknown[] = []) => {
  const remote = pool();
  if (remote) return (await remote.query(text, params)).rows as T[];
  return (await (await local()).query<T>(text, params)).rows;
};

/** Runs `fn` in one transaction. Inside it, use only the query it is given. */
export async function tx<R>(fn: (q: Query) => Promise<R>): Promise<R> {
  const remote = pool();
  if (!remote) {
    const db = await local();
    return db.transaction((t) =>
      fn(async <T>(text: string, params: unknown[] = []) => (await t.query<T>(text, params)).rows),
    ) as Promise<R>;
  }
  const client = await remote.connect();
  try {
    await client.query("begin");
    const result = await fn(
      async <T>(text: string, params: unknown[] = []) => (await client.query(text, params)).rows as T[],
    );
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function startLocal(): Promise<PGlite> {
  // Two processes writing one PGlite folder corrupt it, so by default only the dev server
  // keeps one on disk. Unit tests get a fresh in-memory database.
  const folder = process.env.MEALS_DATA_DIR ?? (process.env.NODE_ENV === "development" ? ".pglite" : undefined);
  const db = new PGlite(folder);
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query<{ name: string }>("select name from schema_migrations")).rows.map((row) => row.name),
    );
    const files = (await readdir("migrations")).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files.filter((name) => !done.has(name))) {
      const migration = await readFile(`migrations/${file}`, "utf8");
      await db.transaction(async (t) => {
        await t.exec(migration);
        await t.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}
