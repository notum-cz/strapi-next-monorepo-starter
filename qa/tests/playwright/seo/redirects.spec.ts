import { expect, test } from "@playwright/test"

import { urlsByGroup } from "../helpers/flatten-urls"
import { resolveTestEnv, tags } from "../helpers/test-groups"

import urls from "../helpers/urls.json"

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
   * rarely have a `www` record.
   */
  checkWww: true,
}

const PATHS = urlsByGroup(urls.seo)

// urlsByGroup() has already checked that BASE_URL is a full URL.
const BASE_URL = new URL(process.env.BASE_URL!)

const IS_PROD = resolveTestEnv() === "prod"

/** Permanent redirects pass link equity on; 302/307 do not. */
const PERMANENT_REDIRECTS = [301, 308]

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

  // That the canonical URL itself answers without a redirect is checked in
  // seo.spec.ts ("Canonical tag").
  test.describe(`Redirects on ${path}`, tags(group), () => {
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
