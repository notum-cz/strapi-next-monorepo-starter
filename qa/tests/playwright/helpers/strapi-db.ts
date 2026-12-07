import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

import { test } from "@playwright/test"
import dotenv from "dotenv"

import { testEnvForHost } from "./test-groups"

const STRAPI_DIR = path.resolve(__dirname, "../../../../apps/strapi")
const SEED_IMPORT_SCRIPT = path.join(STRAPI_DIR, "scripts/seed-import.sh")
const STRAPI_BIN = path.join(STRAPI_DIR, "node_modules/.bin/strapi")

const LOCAL_DB_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
  "host.docker.internal",
])

/**
 * Host of the database `apps/strapi/.env` points at, or `undefined` for SQLite
 * (always a local file). Mirrors the defaults in apps/strapi/config/database.ts.
 */
function strapiDatabaseHost(): string | undefined {
  const envPath = path.join(STRAPI_DIR, ".env")
  const env = fs.existsSync(envPath)
    ? dotenv.parse(fs.readFileSync(envPath))
    : {}

  if ((env.DATABASE_CLIENT ?? "postgres") === "sqlite") return undefined
  if (env.DATABASE_URL) return URL.parse(env.DATABASE_URL)?.hostname ?? ""

  return env.DATABASE_HOST ?? "localhost"
}

/** Why the local Strapi DB can't be written here, or `undefined` when it can. */
function localDbBlocker(): string | undefined {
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
 * in specs that sign in; each call boots Strapi once or twice (a few seconds).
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

/**
 * Restores the local Strapi DB from the latest seed export
 * (apps/strapi/seed/exports), then makes sure the test admin exists
 * (ensureStrapiAdmin). Only for tests that change content: a test that only
 * reads, such as the admin login, doesn't need it.
 *
 * Use it as `test.beforeEach(resetStrapiDb)` together with
 * `test.describe.configure({ mode: "serial" })`, and run the CMS tests with
 * `--workers=1` (`pnpm tests:playwright:cms`): a reset wipes the DB under any
 * test running in parallel.
 *
 * Only a local Strapi is reset: STRAPI_URL and the database in
 * apps/strapi/.env must both be local. Against dev, staging or production (or
 * where apps/strapi is missing, such as the visual Docker container) it does
 * nothing and notes why in the test's annotations.
 */
export async function resetStrapiDb(): Promise<void> {
  const blocker = localDbBlocker()
  if (blocker) return annotateSkip("db-reset", blocker)

  test.setTimeout(test.info().timeout + 5 * 60_000)

  await test.step("Reset Strapi DB from seed", async () => {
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

  await ensureStrapiAdmin()
}
