import { readFile } from "node:fs/promises";
import pg from "pg";
import { addressWorkspaces } from "./slugs.js";

/** One file a step, applied in order, `then` in the same transaction; a released one is never edited. */
const STEPS: { file: string; then?: (db: pg.PoolClient) => Promise<void> }[] = [{ file: "schema.sql" }, { file: "schema-2.sql", then: addressWorkspaces }, { file: "schema-3.sql" }, { file: "schema-4.sql" }, { file: "schema-5.sql" }, { file: "schema-6.sql" }, { file: "schema-7.sql" }, { file: "schema-8.sql" }, { file: "schema-9.sql" }, { file: "schema-10.sql" }, { file: "schema-11.sql" }, { file: "schema-12.sql" }, { file: "schema-14.sql" }, { file: "schema-13.sql" }, { file: "schema-15.sql" }, { file: "schema-16.sql" }, { file: "schema-17.sql" }, { file: "schema-18.sql" }, { file: "schema-19.sql" }, { file: "schema-20.sql" }, { file: "schema-21.sql" }, { file: "schema-22.sql" }, { file: "schema-23.sql" }, { file: "schema-24.sql" }, { file: "schema-25.sql" }, { file: "schema-26.sql" }, { file: "schema-27.sql" }, { file: "schema-28.sql" }, { file: "schema-29.sql" }, { file: "schema-30.sql" }, { file: "schema-31.sql" }, { file: "schema-32.sql" }, { file: "schema-33.sql" }, { file: "schema-34.sql" }, { file: "schema-35.sql" }, { file: "schema-36.sql" }, { file: "schema-37.sql" }, { file: "schema-38.sql" }, { file: "schema-39.sql" }, { file: "schema-40.sql" }, { file: "schema-41.sql" }, { file: "schema-43.sql" }, { file: "schema-44.sql" }, { file: "schema-45.sql" }, { file: "schema-46.sql" }, { file: "schema-47.sql" }, { file: "schema-48.sql" }, { file: "schema-49.sql" }, { file: "schema-50.sql" }, { file: "schema-51.sql" }, { file: "schema-52.sql" }, { file: "schema-53.sql" }, { file: "schema-54.sql" }];

export async function transaction<T>(pool: pg.Pool, work: (db: pg.PoolClient) => Promise<T>, begin = "BEGIN"): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  // The pool hears only idle connections; one dropped between two queries would end the process.
  const lost = (error: Error): void => void (broken = error);
  client.on("error", lost);
  try {
    await client.query(begin);
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch((failed: Error) => (broken = failed));
    throw error;
  } finally {
    client.removeListener("error", lost);
    client.release(broken);
  }
}

const RETRY_MS = 500;

/** A wrong password, an unknown database or an unreadable address: waiting changes none of them. */
const hopeless = (error: unknown): boolean => /^(28|3D|ERR_)/.test(String((error as { code?: unknown }).code ?? ""));

/** A server still starting refuses, or drops the connection, for a while. */
async function awaitDatabase(url: string, waitMs: number, onWarning: (message: string) => void): Promise<void> {
  const deadline = Date.now() + waitMs;
  for (let said = false; ; said = true) {
    try {
      const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5_000 });
      // A connection dropped between two steps is also an event, and unheard it ends the process.
      client.on("error", () => {});
      await client.connect();
      await client.query("SELECT 1");
      await client.end();
      return;
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      if (hopeless(error)) throw new Error(`the database refused the connection: ${why}`);
      if (Date.now() >= deadline) throw new Error(`the database did not answer within ${Math.round(waitMs / 1_000)} s: ${why}`);
      if (!said) onWarning(`waiting for the database, for up to ${Math.round(waitMs / 1_000)} s: ${why}`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}

export async function openDatabase(url: string, onWarning: (message: string) => void, waitMs = 0): Promise<pg.Pool> {
  if (waitMs > 0) await awaitDatabase(url, waitMs, onWarning);
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // Unheard, an idle connection the server drops takes the process with it.
  pool.on("error", (error) => onWarning(`database: ${error.message}`));
  try {
    await transaction(pool, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtext('reemoat-team-schema'))");
      await db.query("CREATE TABLE IF NOT EXISTS schema_version (version integer PRIMARY KEY, applied_at bigint NOT NULL)");
      const held = Number((await db.query("SELECT COALESCE(max(version), 0) AS v FROM schema_version")).rows[0].v);
      for (let i = held; i < STEPS.length; i += 1) {
        const step = STEPS[i] as (typeof STEPS)[number];
        await db.query(await readFile(new URL(step.file, import.meta.url), "utf8"));
        await step.then?.(db);
        await db.query("INSERT INTO schema_version (version, applied_at) VALUES ($1, $2)", [i + 1, Date.now()]);
      }
    });
  } catch (error) {
    await pool.end();
    throw error;
  }
  return pool;
}
