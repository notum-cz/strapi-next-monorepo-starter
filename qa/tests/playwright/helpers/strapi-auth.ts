import fs from "node:fs"
import path from "node:path"

import { request, test as base, type APIRequestContext } from "@playwright/test"

type StorageState = Awaited<ReturnType<APIRequestContext["storageState"]>>
type Cookies = StorageState["cookies"]

/**
 * The admin session kept between runs: Strapi's refresh cookie, for the
 * account and Strapi it belongs to. Git-ignored.
 */
const SESSION_FILE = path.resolve(__dirname, "../.auth/strapi-admin.json")

type SavedSession = { strapiUrl: string; email: string; cookies: Cookies }

function readSession(strapiUrl: string, email: string): Cookies | undefined {
  try {
    const saved = JSON.parse(
      fs.readFileSync(SESSION_FILE, "utf8")
    ) as SavedSession

    return saved.strapiUrl === strapiUrl && saved.email === email
      ? saved.cookies
      : undefined
  } catch {
    return undefined
  }
}

function writeSession(session: SavedSession): void {
  fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true })
  // Written aside and renamed, so a parallel worker never reads half a file.
  const tmp = `${SESSION_FILE}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(session, null, 2))
  fs.renameSync(tmp, SESSION_FILE)
}

/** The access token from a Strapi admin auth response, or `undefined`. */
async function tokenFrom(
  response: Awaited<ReturnType<APIRequestContext["post"]>>
): Promise<string | undefined> {
  if (!response.ok()) return undefined
  const { data } = (await response.json()) as { data?: { token?: string } }

  return data?.token
}

/**
 * Returns a browser storage state that opens the Strapi admin already signed
 * in: Strapi's refresh cookie, plus the access token in `localStorage`
 * (`jwtToken`), where the admin app reads it.
 *
 * Reuses the session saved by an earlier run when there is one: its refresh
 * cookie buys a new access token from `POST /admin/access-token`, which has no
 * rate limit. Only without a usable session does it sign in through
 * `POST /admin/login`, which Strapi limits to 5 attempts per email in 5
 * minutes. Either way the new refresh cookie is saved, because Strapi rotates
 * it on every use.
 */
export async function strapiAdminStorageState(
  strapiUrl: string,
  email: string,
  password: string
): Promise<StorageState> {
  const saved = readSession(strapiUrl, email)
  const api = await request.newContext({
    baseURL: strapiUrl,
    storageState: saved ? { cookies: saved, origins: [] } : undefined,
  })

  try {
    let token = saved
      ? await tokenFrom(await api.post("/admin/access-token", { data: {} }))
      : undefined

    if (!token) {
      const response = await api.post("/admin/login", {
        data: { email, password, rememberMe: true },
      })
      token = await tokenFrom(response)
      if (!token) {
        throw new Error(
          `Strapi admin login failed (${response.status()}): ${await response.text()}`
        )
      }
    }

    const { cookies } = await api.storageState()
    writeSession({ strapiUrl, email, cookies })

    return {
      cookies,
      origins: [
        {
          origin: new URL(strapiUrl).origin,
          localStorage: [
            { name: "jwtToken", value: JSON.stringify(token) },
            { name: "isLoggedIn", value: "true" },
          ],
        },
      ],
    }
  } finally {
    await api.dispose()
  }
}

// One sign-in per worker process, shared by its tests.
let workerState: Promise<StorageState> | undefined

async function signedInState(): Promise<StorageState> {
  const { STRAPI_URL, STRAPI_ADMIN_EMAIL, STRAPI_ADMIN_PASSWORD } = process.env
  if (!STRAPI_URL || !STRAPI_ADMIN_EMAIL || !STRAPI_ADMIN_PASSWORD) {
    throw new Error(
      "Set STRAPI_URL, STRAPI_ADMIN_EMAIL and STRAPI_ADMIN_PASSWORD to sign in to the Strapi admin"
    )
  }

  workerState ??= strapiAdminStorageState(
    STRAPI_URL,
    STRAPI_ADMIN_EMAIL,
    STRAPI_ADMIN_PASSWORD
  )
  try {
    return await workerState
  } catch (error) {
    // A failed sign-in is retried by the next test instead of being cached.
    workerState = undefined
    throw error
  }
}

/**
 * `test` whose pages open the Strapi admin signed in as `STRAPI_ADMIN_EMAIL`.
 * It signs in once per worker through the API, not the form, and reuses the
 * session saved by earlier runs (strapiAdminStorageState): Strapi allows 5
 * sign-ins per email in 5 minutes, successful ones included, so signing in for
 * every test or run would soon lock the account out.
 *
 * The sign-in is added to the test's own browser context, which Playwright
 * creates only when a test runs, so skipped tests and hooks never use one up.
 * (Overriding `storageState` would not do: it is an option, set up for every
 * hook as well.)
 *
 * The account must exist: strapiCmsTest (helpers/strapi-fixtures.ts) restores
 * a DB that has it before every test (resetStrapiDb). A spec that doesn't reset
 * the DB runs `ensureStrapiAdmin` in `beforeAll` first.
 */
export const strapiAdminTest = base.extend({
  context: async ({ context }, use) => {
    const state = await signedInState()
    const [origin] = state.origins

    await context.addCookies(state.cookies)
    // Seeds the token only when missing, so the admin's own refreshed token
    // survives the next navigation.
    await context.addInitScript(
      ({ origin: strapiOrigin, localStorage: items }) => {
        if (window.location.origin !== strapiOrigin) return
        for (const { name, value } of items) {
          if (window.localStorage.getItem(name) === null) {
            window.localStorage.setItem(name, value)
          }
        }
      },
      origin
    )

    // Playwright's fixture callback parameter, not a React hook.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    await use(context)
  },
})
