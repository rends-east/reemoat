import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";

const run = promisify(execFile);
const IMAGE = "postgres:17-alpine";

export interface TestDatabase {
  url: string;
  close(): Promise<void>;
}

async function reachable(url: string): Promise<boolean> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 1_000 });
  try {
    await client.connect();
    await client.end();
    return true;
  } catch {
    // Still starting.
    return false;
  }
}

/** A fresh database in REEMOAT_TEAM_TEST_DATABASE_URL's server, else in a throwaway container kept in memory. */
export async function testDatabase(): Promise<TestDatabase> {
  const given = process.env["REEMOAT_TEAM_TEST_DATABASE_URL"];
  if (given !== undefined && given !== "") {
    const name = `teamcheck_${randomBytes(6).toString("hex")}`;
    const admin = new pg.Client({ connectionString: given });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    const url = new URL(given);
    url.pathname = `/${name}`;
    return {
      url: url.toString(),
      close: async () => {
        await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
        await admin.end();
      },
    };
  }
  const name = `reemoat-teamcheck-${randomBytes(6).toString("hex")}`;
  try {
    await run("docker", ["run", "-d", "--rm", "--name", name, "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_PASSWORD=team", "-p", "127.0.0.1:0:5432", IMAGE, "-c", "fsync=off"]);
  } catch (error) {
    throw new Error(`teamcheck needs PostgreSQL: set REEMOAT_TEAM_TEST_DATABASE_URL, or have docker able to run ${IMAGE} (${String(error)})`);
  }
  const close = async (): Promise<void> => void (await run("docker", ["rm", "-f", name]));
  try {
    const { stdout } = await run("docker", ["port", name, "5432/tcp"]);
    const port = stdout.trim().split("\n")[0]?.split(":").at(-1);
    const url = `postgres://postgres:team@127.0.0.1:${port}/postgres`;
    for (let i = 0; i < 150; i += 1) {
      if (await reachable(url)) return { url, close };
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error("the throwaway PostgreSQL never answered");
  } catch (error) {
    await close();
    throw error;
  }
}
