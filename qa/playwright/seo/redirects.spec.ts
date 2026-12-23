import { type APIRequestContext, expect, test } from "@playwright/test"
import { resolveTestEnv, tags } from "@repo/tests-shared/test-groups"
import urls from "@repo/tests-shared/urls.json"

import { urlsByGroup } from "../helpers/flatten-urls"

import redirectsJson from "../helpers/redirects.json"

/**
 * Per-project setup. The canonical form of every URL is the `BASE_URL` scheme
 * and host plus the page path; only the trailing slash has to be stated.
 */
const config = {
  /** Whether canonical paths end with "/" (Next.js `trailingSlash`). */
  trailingSlash: false,

  /**
   * Check that the other host form (`www.` added or removed) redirects to the
   * `BASE_URL` host. Runs on production only, since dev and staging subdomains
   * rarely have a `www` record. Off by default: the starter has no www
   * redirect, and a platform host (`*.herokuapp.com`, `*.vercel.app`) has no
   * `www` form. Turn it on once DNS or the CDN redirects the other form.
   */
  checkWww: false,

  /**
   * The app serves this locale without a URL prefix (next-intl
   * `localePrefix: "as-needed"`), so it is stripped from Strapi redirect paths,
   * as the app does.
   */
  defaultLocale: "en",
}

const PATHS = urlsByGroup(urls.seo)

// urlsByGroup() has already checked that BASE_URL is a full URL.
const BASE_URL = new URL(process.env.BASE_URL!)

const IS_PROD = resolveTestEnv() === "prod"

/** Permanent redirects pass link equity on; 302/307 do not. */
const PERMANENT_REDIRECTS = [301, 308]

// Strapi access for the redirects managed in the CMS, with the same read-only
// key the app uses. Without them that test is skipped.
const STRAPI_URL = process.env.STRAPI_URL
const STRAPI_KEY = process.env.STRAPI_REST_READONLY_API_KEY

// Redirects checked at once.
const CONCURRENCY = 5

/** A redirect the site must serve: `from` must lead straight to `to`. */
type Redirect = { from: string; to: string }

/** A wrong form of the canonical URL, built from it. */
type Deviation = {
  name: string
  applies: (canonical: URL) => boolean
  apply: (url: URL) => void
}

const DEVIATIONS: Deviation[] = [
  {
    name: "http",
    applies: (canonical) => canonical.protocol === "https:",
    apply: (url) => {
      url.protocol = "http:"
    },
  },
  {
    name: "other www form",
    applies: () => config.checkWww && IS_PROD,
    apply: (url) => {
      url.hostname = url.hostname.startsWith("www.")
        ? url.hostname.slice(4)
        : `www.${url.hostname}`
    },
  },
  {
    name: config.trailingSlash ? "no trailing slash" : "trailing slash",
    // The root has a single form.
    applies: (canonical) => canonical.pathname !== "/",
    apply: (url) => {
      url.pathname = config.trailingSlash
        ? url.pathname.replace(/\/$/, "")
        : `${url.pathname}/`
    },
  },
]

function canonicalUrl(path: string): URL {
  const url = new URL(BASE_URL)
  let trimmed = path
  while (trimmed.endsWith("/")) trimmed = trimmed.slice(0, -1)
  trimmed ||= "/"

  url.pathname =
    config.trailingSlash && trimmed !== "/" ? `${trimmed}/` : trimmed
  url.search = ""
  url.hash = ""

  return url
}

/**
 * Every applicable deviation on its own, plus all of them together when there
 * is more than one: the combined form is where redirect chains show up.
 */
function wrongFormsOf(canonical: URL): { name: string; url: URL }[] {
  const deviations = DEVIATIONS.filter((d) => d.applies(canonical))
  const build = (list: Deviation[]) => {
    const url = new URL(canonical)
    for (const deviation of list) deviation.apply(url)

    // BASE_URL credentials stay on its own origin: never sent over plain http
    // or to the other www host.
    if (url.origin !== canonical.origin) {
      url.username = ""
      url.password = ""
    }

    return { name: list.map((d) => d.name).join(" + "), url }
  }

  const forms = deviations.map((deviation) => build([deviation]))
  if (deviations.length > 1) forms.push(build(deviations))

  return forms
}

/** BASE_URL may carry basic-auth credentials, which a `Location` never does. */
function withoutCredentials(url: URL): string {
  const copy = new URL(url)
  copy.username = ""
  copy.password = ""

  return copy.href
}

for (const { group, path } of PATHS) {
  const canonical = canonicalUrl(path)

  test.describe(`Redirects on ${path}`, tags(group), () => {
    // Otherwise a wrong form that lands on the canonical URL passes while the
    // canonical URL redirects on (`/` → `/home`). seo.spec.ts checks the
    // canonical tag only after following redirects.
    test("the canonical URL answers without a redirect", async ({
      request,
    }) => {
      const response = await request.get(canonical.href, { maxRedirects: 0 })
      const location = response.headers()["location"]

      expect(
        response.ok(),
        `${withoutCredentials(canonical)} answered ${response.status()}${
          location ? ` → ${location}` : ""
        }`
      ).toBe(true)
    })

    for (const { name, url } of wrongFormsOf(canonical)) {
      test(`${name} redirects permanently to the canonical URL in one hop`, async ({
        request,
      }) => {
        const response = await request.get(url.href, { maxRedirects: 0 })
        const location = response.headers()["location"]

        expect(
          PERMANENT_REDIRECTS,
          `status of ${withoutCredentials(url)}`
        ).toContain(response.status())
        expect(location, "Location header").toBeTruthy()
        // A Location pointing anywhere but the canonical URL is a chain.
        expect(withoutCredentials(new URL(location, url))).toBe(
          withoutCredentials(canonical)
        )
      })
    }
  })
}

/** `/en/x` → `/x`: the default locale is served without a prefix. */
function withoutDefaultLocale(path: string): string {
  const prefix = `/${config.defaultLocale}`
  if (path === prefix) return "/"

  return path.startsWith(`${prefix}/`) ? path.slice(prefix.length) : path
}

/**
 * A Strapi `source` as visitors reach it. Editors type it by hand, so the same
 * slips the app tolerates (whitespace, missing leading slash, repeated or
 * trailing slashes; see `normalizePageFullPath`) are normalized here too.
 * Without collapsing, `//old` would resolve to the host `old`.
 */
function strapiSourcePath(value: string): string {
  let path = `/${value.trim()}`.replaceAll(/\/+/g, "/")
  while (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1)

  return withoutDefaultLocale(path)
}

/** Published redirects from Strapi, as visitors reach them. */
async function fetchStrapiRedirects(
  request: APIRequestContext
): Promise<Redirect[]> {
  const redirects: Redirect[] = []
  for (let page = 1, pageCount = 1; page <= pageCount; page++) {
    const response = await request.get(`${STRAPI_URL}/api/redirects`, {
      headers: { Authorization: `Bearer ${STRAPI_KEY}` },
      params: { "pagination[page]": page, "pagination[pageSize]": 100 },
    })
    expect(
      response.ok(),
      `Strapi /api/redirects responded with HTTP ${response.status()}`
    ).toBe(true)

    const body = (await response.json()) as {
      data: { source: string; destination: string }[]
      meta: { pagination: { pageCount: number } }
    }
    pageCount = body.meta.pagination.pageCount
    for (const { source, destination } of body.data) {
      const target = new URL(destination.trim(), BASE_URL)
      redirects.push({
        from: strapiSourcePath(source),
        to:
          target.origin === BASE_URL.origin
            ? withoutDefaultLocale(target.pathname) +
              target.search +
              target.hash
            : target.href,
      })
    }
  }

  return redirects
}

/** `toBe` with the report's labels saying what is compared. */
const redirectExpect = expect.extend({
  toLeadTo(received: string, expected: string) {
    return {
      pass: received === expected,
      name: "toLeadTo",
      message: () =>
        `Expected destination: ${expected}\nReceived destination: ${received}`,
    }
  },
})

/** A path on the tested site, a full URL anywhere else. */
function display(url: URL): string {
  return url.origin === BASE_URL.origin
    ? url.pathname + url.search + url.hash
    : withoutCredentials(url)
}

/**
 * Each `from` must redirect straight to `to`, and `to` must answer 200, so a
 * chain or a broken target fails too. Any 3xx counts; which one is not checked.
 */
async function expectRedirects(
  request: APIRequestContext,
  redirects: Redirect[]
) {
  for (let i = 0; i < redirects.length; i += CONCURRENCY) {
    await Promise.all(
      redirects.slice(i, i + CONCURRENCY).map(async ({ from, to }) => {
        const source = new URL(from, BASE_URL)
        const target = new URL(to, BASE_URL)

        const response = await request.get(source.href, { maxRedirects: 0 })
        const status = response.status()
        // Browsers follow `Location` on a 3xx only, so on a 200 it is no redirect.
        const location =
          status >= 300 && status < 400 ? response.headers()["location"] : ""
        await response.dispose()

        const landed = location
          ? display(new URL(location, source))
          : `no redirect (HTTP ${status})`
        redirectExpect.soft(landed, `${from} → ${to}`).toLeadTo(display(target))
        if (landed !== display(target)) return

        const final = await request.get(target.href, { maxRedirects: 0 })
        expect.soft(final.status(), `${to} loads`).toBe(200)
        await final.dispose()
      })
    )
  }
}

test.describe("Redirect rules", tags("redirects"), () => {
  // Takes as long as the lists are long. No retries: the checks are plain
  // requests, so a retry would only hide a flaky redirect (overrides the seo
  // project's `retries: 1`).
  test.describe.configure({ timeout: 0, retries: 0 })

  // Redirects outside the CMS: hard-coded in the app, Cloudflare, a CDN, …
  test("redirects listed in helpers/redirects.json", async ({ request }) => {
    // An entry with neither `from` nor `to` is the template's placeholder.
    const redirects: Redirect[] = redirectsJson.filter(
      ({ from, to }) => from || to
    )
    // A half-filled entry has no target to check; `to` would resolve to `/`.
    expect(
      redirects.filter(({ from, to }) => !from.trim() || !to.trim()),
      "entries in helpers/redirects.json need both `from` and `to`"
    ).toEqual([])
    test.skip(
      redirects.length === 0,
      "helpers/redirects.json lists no redirects"
    )

    await expectRedirects(request, redirects)
  })

  test("redirects managed in Strapi", async ({ request }) => {
    test.skip(
      !STRAPI_URL || !STRAPI_KEY,
      "Set STRAPI_URL and STRAPI_REST_READONLY_API_KEY to check the redirects managed in Strapi"
    )

    const redirects = await fetchStrapiRedirects(request)
    test.skip(redirects.length === 0, "Strapi has no published redirects")

    await expectRedirects(request, redirects)
  })
})
