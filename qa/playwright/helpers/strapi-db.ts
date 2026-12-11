import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

import { test } from "@playwright/test"
import { testEnvForHost } from "@repo/tests-shared/test-groups"
import dotenv from "dotenv"

const STRAPI_DIR = path.resolve(__dirname, "../../../../apps/strapi")
const SEED_IMPORT_SCRIPT = path.join(STRAPI_DIR, "scripts/seed-import.sh")
const SEED_EXPORTS_DIR = path.join(STRAPI_DIR, "seed/exports")
const STRAPI_BIN = path.join(STRAPI_DIR, "node_modules/.bin/strapi")
/** Where Strapi's local upload provider stores files (served as `/uploads/…`). */
const UPLOADS_DIR = path.join(STRAPI_DIR, "public/uploads")

const LOCAL_DB_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
  "host.docker.internal",
])

/**
 * Schema in the Strapi database that keeps a copy of every table right after
 * the seed import, so a test restores it instead of importing again.
 */
const SNAPSHOT_SCHEMA = "e2e_snapshot"
/** Table in SNAPSHOT_SCHEMA with the key of the seed the snapshot was taken from. */
const SNAPSHOT_KEY_TABLE = "_snapshot_key"
/**
 * Tables a restore leaves as they are: Strapi keeps admin sessions in the
 * database, and restoring them would invalidate the session the tests saved
 * (helpers/strapi-auth.ts), sending every test back to the rate-limited login.
 */
const KEPT_TABLES = new Set(["strapi_sessions"])

/** apps/strapi/.env, or nothing when it is missing. */
function strapiEnv(): Record<string, string> {
  const envPath = path.join(STRAPI_DIR, ".env")

  return fs.existsSync(envPath) ? dotenv.parse(fs.readFileSync(envPath)) : {}
}

/**
 * Host of the database `apps/strapi/.env` points at, or `undefined` for SQLite
 * (always a local file). Mirrors the defaults in apps/strapi/config/database.ts.
 */
function strapiDatabaseHost(): string | undefined {
  const env = strapiEnv()

  if ((env.DATABASE_CLIENT ?? "postgres") === "sqlite") return undefined
  if (env.DATABASE_URL) return URL.parse(env.DATABASE_URL)?.hostname ?? ""

  return env.DATABASE_HOST ?? "localhost"
}

/**
 * Why the local Strapi DB can't be written here, or `undefined` when it can:
 * STRAPI_URL and the database in apps/strapi/.env must both be local.
 */
export function localDbBlocker(): string | undefined {
  const strapiUrl = process.env.STRAPI_URL
  const strapiHost = strapiUrl ? URL.parse(strapiUrl)?.hostname : undefined
  if (!strapiHost || testEnvForHost(strapiHost) !== undefined)
    return `STRAPI_URL is not a local Strapi (${strapiUrl ?? "unset"})`
  if (!fs.existsSync(SEED_IMPORT_SCRIPT) || !fs.existsSync(STRAPI_BIN))
    return `apps/strapi with its dependencies not found at ${STRAPI_DIR}`

  const dbHost = strapiDatabaseHost()
  if (dbHost !== undefined && !LOCAL_DB_HOSTS.has(dbHost))
    return `apps/strapi/.env points at a non-local database (${dbHost})`

  return undefined
}

/** Notes in the test's annotations why a local DB step was skipped. */
function annotateSkip(type: string, reason: string): void {
  test.info().annotations.push({ type, description: `skipped: ${reason}` })
}

/** Runs a command in apps/strapi and returns its exit status and output. */
function runInStrapi(command: string, args: string[]) {
  const result = spawnSync(command, args, {
    cwd: STRAPI_DIR,
    encoding: "utf8",
  })

  return {
    ok: result.status === 0,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
    exit: result.status ?? result.signal,
  }
}

/**
 * Resets the admin's password, or creates the admin when it doesn't exist.
 * Each CLI call boots Strapi (a few seconds), so the reset goes first: the
 * account usually exists and one boot is enough.
 */
async function upsertAdmin(email: string, password: string): Promise<void> {
  const resetPassword = () =>
    runInStrapi(STRAPI_BIN, [
      "admin:reset-user-password",
      `--email=${email}`,
      `--password=${password}`,
    ])

  let result = resetPassword()
  let log = result.output

  if (!result.ok) {
    result = runInStrapi(STRAPI_BIN, [
      "admin:create-user",
      `--email=${email}`,
      `--password=${password}`,
      "--firstname=E2E",
      "--lastname=Admin",
    ])
    log += `\n${result.output}`
  }

  // A parallel worker may have created the account in the meantime.
  if (!result.ok) {
    result = resetPassword()
    log += `\n${result.output}`
  }

  await test.info().attach("strapi-admin.log", {
    body: log,
    contentType: "text/plain",
  })

  if (!result.ok) {
    throw new Error(`Creating the Strapi admin ${email} failed:\n${log}`)
  }
}

/**
 * Makes sure the local Strapi has the admin account the tests sign in with
 * (`STRAPI_ADMIN_EMAIL` / `STRAPI_ADMIN_PASSWORD`): creates it, or resets its
 * password when it exists. Seed exports never contain admin users, so a fresh
 * DB in a fork or in CI has none. Use it as `test.beforeAll(ensureStrapiAdmin)`
 * in specs that sign in but don't reset the DB (resetStrapiDb does it too);
 * each call boots Strapi once or twice (a few seconds).
 *
 * Against a non-local Strapi it does nothing and notes why in the test's
 * annotations: the account must already exist there.
 */
export async function ensureStrapiAdmin(): Promise<void> {
  const email = process.env.STRAPI_ADMIN_EMAIL
  const password = process.env.STRAPI_ADMIN_PASSWORD
  const blocker = localDbBlocker()

  if (blocker) return annotateSkip("strapi-admin", blocker)
  if (!email || !password)
    return annotateSkip(
      "strapi-admin",
      "STRAPI_ADMIN_EMAIL or STRAPI_ADMIN_PASSWORD is not set"
    )

  test.setTimeout(2 * 60_000)

  await test.step(`Ensure Strapi admin ${email}`, () =>
    upsertAdmin(email, password))
}

/** Imports the latest seed export (apps/strapi/seed/exports). Slow: boots Strapi. */
async function importSeed(): Promise<void> {
  await test.step("Import Strapi seed", async () => {
    const result = runInStrapi("bash", [SEED_IMPORT_SCRIPT])

    // Attached so the import log shows in UI mode, the HTML report and the trace.
    await test.info().attach("seed-import.log", {
      body: result.output,
      contentType: "text/plain",
    })

    if (!result.ok) {
      throw new Error(
        `Seed import failed (exit ${result.exit}):\n${result.output}`
      )
    }
  })
}

type PgClient = {
  connect: () => Promise<void>
  query: <Row = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ) => Promise<{ rows: Row[] }>
  end: () => Promise<void>
}

/** Double-quotes a Postgres identifier. */
const ident = (name: string) => `"${name.replaceAll('"', '""')}"`

/**
 * Connects to the Strapi database with the settings in apps/strapi/.env and
 * the `pg` driver Strapi itself uses, runs `fn` and disconnects.
 */
async function withStrapiDb<T>(
  fn: (db: PgClient, schema: string) => Promise<T>
): Promise<T> {
  const env = strapiEnv()
  const { Client } = createRequire(path.join(STRAPI_DIR, "package.json"))(
    "pg"
  ) as { Client: new (config: object) => PgClient }
  const db = new Client(
    env.DATABASE_URL
      ? { connectionString: env.DATABASE_URL }
      : {
          host: env.DATABASE_HOST ?? "localhost",
          port: Number(env.DATABASE_PORT ?? 5432),
          database: env.DATABASE_NAME ?? "strapi",
          user: env.DATABASE_USERNAME ?? "strapi",
          password: env.DATABASE_PASSWORD ?? "strapi",
        }
  )

  await db.connect()
  try {
    return await fn(db, env.DATABASE_SCHEMA ?? "public")
  } finally {
    await db.end()
  }
}

/**
 * What the snapshot was taken from: the latest seed export (name, size and
 * modification time), the test admin and the tables of the Strapi schema. A
 * new export, another admin or a content type added or removed since (a table
 * the snapshot wouldn't know about) makes the saved snapshot stale. The
 * password is hashed, never stored.
 */
function snapshotKey(tables: string[]): string {
  const latestExport = fs
    .readdirSync(SEED_EXPORTS_DIR)
    .filter((name) => /^strapi-export-.*\.tar\.gz$/.test(name))
    .sort((a, b) => a.localeCompare(b))
    .at(-1)
  const exportStat = latestExport
    ? fs.statSync(path.join(SEED_EXPORTS_DIR, latestExport))
    : undefined

  return createHash("sha256")
    .update(
      JSON.stringify([
        latestExport,
        exportStat?.size,
        exportStat?.mtimeMs,
        process.env.STRAPI_ADMIN_EMAIL,
        process.env.STRAPI_ADMIN_PASSWORD,
        tables,
      ])
    )
    .digest("hex")
}

/** Tables of `schema`, without the ones the snapshot leaves alone. */
async function tablesOf(db: PgClient, schema: string): Promise<string[]> {
  const { rows } = await db.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = $1 ORDER BY tablename",
    [schema]
  )

  return rows
    .map((row) => row.tablename)
    .filter((name) => name !== SNAPSHOT_KEY_TABLE && !KEPT_TABLES.has(name))
}

/** Copies every table of the Strapi schema into SNAPSHOT_SCHEMA, replacing it. */
async function takeSnapshot(): Promise<void> {
  await withStrapiDb(async (db, schema) => {
    const snap = ident(SNAPSHOT_SCHEMA)
    const tables = await tablesOf(db, schema)
    const key = snapshotKey(tables)

    await db.query("BEGIN")
    try {
      await db.query(`DROP SCHEMA IF EXISTS ${snap} CASCADE`)
      await db.query(`CREATE SCHEMA ${snap}`)
      for (const table of tables) {
        await db.query(
          `CREATE TABLE ${snap}.${ident(table)} AS TABLE ${ident(schema)}.${ident(table)}`
        )
      }
      await db.query(
        `CREATE TABLE ${snap}.${ident(SNAPSHOT_KEY_TABLE)} (key text NOT NULL)`
      )
      await db.query(
        `INSERT INTO ${snap}.${ident(SNAPSHOT_KEY_TABLE)} (key) VALUES ($1)`,
        [key]
      )
      await db.query("COMMIT")
    } catch (error) {
      await db.query("ROLLBACK")
      throw error
    }
  })
}

/**
 * Puts the snapshot back into the Strapi schema, in one transaction, while
 * Strapi keeps running. Returns `false`, changing nothing, when there is no
 * snapshot or it is stale (snapshotKey).
 *
 * Foreign keys are not checked meanwhile (`session_replication_role`), so
 * tables can be emptied and filled in any order; the local Docker Postgres
 * user is a superuser, which that needs.
 */
async function restoreSnapshot(): Promise<boolean> {
  return withStrapiDb(async (db, schema) => {
    const snap = ident(SNAPSHOT_SCHEMA)
    const { rows: saved } = await db.query<{ exists: boolean }>(
      "SELECT to_regclass($1) IS NOT NULL AS exists",
      [`${snap}.${ident(SNAPSHOT_KEY_TABLE)}`]
    )
    if (!saved[0]?.exists) return false

    const { rows: keys } = await db.query<{ key: string }>(
      `SELECT key FROM ${snap}.${ident(SNAPSHOT_KEY_TABLE)}`
    )
    if (keys[0]?.key !== snapshotKey(await tablesOf(db, schema))) return false

    const live = ident(schema)

    await db.query("BEGIN")
    try {
      await db.query("SET LOCAL session_replication_role = replica")

      for (const table of await tablesOf(db, SNAPSHOT_SCHEMA)) {
        // Column names from the snapshot, so a column Strapi added since then
        // takes its default instead of breaking the copy.
        const { rows: columns } = await db.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns
           WHERE table_schema = $1 AND table_name = $2
           ORDER BY ordinal_position`,
          [SNAPSHOT_SCHEMA, table]
        )
        const columnList = columns.map((c) => ident(c.column_name)).join(", ")

        await db.query(`DELETE FROM ${live}.${ident(table)}`)
        await db.query(
          `INSERT INTO ${live}.${ident(table)} (${columnList})
           SELECT ${columnList} FROM ${snap}.${ident(table)}`
        )
      }

      // Sequences continue after the restored ids, not after the test's rows.
      const { rows: serials } = await db.query<{
        table_name: string
        column_name: string
      }>(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = $1 AND column_default LIKE 'nextval(%'`,
        [schema]
      )
      for (const { table_name: table, column_name: column } of serials) {
        if (KEPT_TABLES.has(table)) continue
        const qualified = `${live}.${ident(table)}`
        await db.query(
          `SELECT setval(pg_get_serial_sequence($1, $2),
             COALESCE((SELECT MAX(${ident(column)}) FROM ${qualified}), 0) + 1,
             false)`,
          [qualified, column]
        )
      }

      await db.query("COMMIT")
    } catch (error) {
      await db.query("ROLLBACK")
      throw error
    }

    return true
  })
}

/**
 * Deletes the files in apps/strapi/public/uploads that no row of the `files`
 * table points to any more, such as those a test uploaded before the DB was
 * restored: the snapshot restores the database, not the files. Returns the
 * names of the deleted files.
 *
 * Only for Strapi's local upload provider: when any file URL isn't a local
 * `/uploads/…` one (Azure, S3, …), it leaves the folder alone.
 */
async function removeOrphanUploads(): Promise<string[]> {
  if (!fs.existsSync(UPLOADS_DIR)) return []

  const urls = await withStrapiDb(async (db, schema) => {
    const { rows } = await db.query<{
      url: string | null
      formats: Record<string, { url?: string }> | null
    }>(`SELECT url, formats FROM ${ident(schema)}.files`)

    // Each file has its own URL plus one per generated format (thumbnail, …).
    return rows.flatMap((row) => [
      row.url,
      ...Object.values(row.formats ?? {}).map((format) => format.url),
    ])
  })
  const fileUrls = urls.filter((url) => typeof url === "string")

  if (fileUrls.some((url) => !url.startsWith("/uploads/"))) return []

  const referenced = new Set(fileUrls.map((url) => path.posix.basename(url)))
  const orphans = fs
    .readdirSync(UPLOADS_DIR, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        !entry.name.startsWith(".") &&
        !referenced.has(entry.name)
    )
    .map((entry) => entry.name)

  for (const name of orphans) fs.rmSync(path.join(UPLOADS_DIR, name))

  return orphans
}

/** removeOrphanUploads() as a test step, noting what it deleted. */
async function cleanUploads(): Promise<void> {
  await test.step("Remove uploads the DB no longer has", async () => {
    const removed = await removeOrphanUploads()
    if (removed.length > 0) {
      test.info().annotations.push({
        type: "uploads-removed",
        description: removed.join(", "),
      })
    }
  })
}

/**
 * Restores the local Strapi DB to the latest seed export
 * (apps/strapi/seed/exports) with the test admin in it (ensureStrapiAdmin).
 * Only for tests that change content: a test that only reads, such as the
 * admin login, doesn't need it.
 *
 * The first call imports the seed and creates the admin (slow: Strapi boots
 * for each), then saves a copy of the database in its `e2e_snapshot` schema.
 * Every later call, in this run or the next, copies that snapshot back in well
 * under a second, while Strapi keeps running. A new seed export, another admin
 * or a changed set of tables makes the snapshot stale, and the next call takes
 * a new one; to force that, drop the schema
 * (`DROP SCHEMA e2e_snapshot CASCADE`). Admin sessions are not restored. Files
 * a test uploaded are deleted from public/uploads once nothing in the restored
 * DB points to them (local upload provider only). A SQLite database is
 * imported every time instead.
 *
 * strapiCmsTest (helpers/strapi-fixtures.ts) runs it before every test of a
 * spec under e2e/smoke/strapi, which the `cms` Playwright project runs with
 * one worker: a reset wipes the DB under any test running in parallel. Every
 * test starts from the snapshot, so the tests don't depend on each other and
 * need no serial mode: one that fails doesn't skip the rest.
 *
 * Only a local Strapi is reset: STRAPI_URL and the database in
 * apps/strapi/.env must both be local. Against dev, staging or production (or
 * where apps/strapi is missing, such as the visual Docker container) it does
 * nothing and notes why in the test's annotations.
 */
export async function resetStrapiDb(): Promise<void> {
  const blocker = localDbBlocker()
  if (blocker) return annotateSkip("db-reset", blocker)

  // SQLite has no snapshot: it imports the seed every time.
  if (strapiDatabaseHost() === undefined) return seedWithAdmin()

  const restored = await test.step("Restore Strapi DB snapshot", () =>
    restoreSnapshot())

  if (!restored) {
    await seedWithAdmin()
    await test.step("Save Strapi DB snapshot", () => takeSnapshot())
  }

  await cleanUploads()
}

/** Imports the seed and adds the test admin, with time for both Strapi boots. */
async function seedWithAdmin(): Promise<void> {
  test.setTimeout(test.info().timeout + 5 * 60_000)
  await importSeed()
  await ensureStrapiAdmin()
}
