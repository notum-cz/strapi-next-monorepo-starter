import { expect, test, type Page } from "@playwright/test"
import { resolveTestEnv, tags } from "@repo/tests-shared/test-groups"
import urls from "@repo/tests-shared/urls.json"

import { urlsByGroup } from "../helpers/flatten-urls"
import { hasNoindex } from "../helpers/robots"

const PATHS = urlsByGroup(urls.seo)

const TEST_ENV = resolveTestEnv()

// The same rule as the @no-prod filter: any host that is not dev, staging or local.
const IS_PROD = TEST_ENV === "prod"

// Local runs are left out: the app's APP_ENV is unknown there.
const IS_DEV_OR_STG = TEST_ENV === "dev" || TEST_ENV === "stg"

function normalizePath(url: string): string {
  try {
    const parsedUrl = new URL(url)

    return parsedUrl.pathname.replace(/\/$/, "") || "/"
  } catch {
    return url
  }
}

/**
 * Robots directives of the current page from every `<meta name="robots">` and
 * the `X-Robots-Tag` header. Search engines honour the header as much as the
 * meta tag, and a proxy or CDN often sets it for a whole environment.
 */
async function readRobotsDirectives(page: Page) {
  const robotsMetas = await page
    .locator("meta[name='robots' i]")
    .evaluateAll((els) =>
      els.map((e) => (e.getAttribute("content") ?? "").toLowerCase())
    )
  const response = await page.request.get(page.url())
  const header = (response.headers()["x-robots-tag"] ?? "").toLowerCase()

  return {
    noindex: [...robotsMetas, header].some(hasNoindex),
    summary: [
      `robots meta: ${robotsMetas.length > 0 ? robotsMetas.map((m) => `"${m}"`).join(", ") : "missing"}`,
      `X-Robots-Tag header: ${header ? `"${header}"` : "missing"}`,
    ],
  }
}

/**
 * Identity of a language version: origin, path without a trailing slash, and
 * query. Unlike normalizePath(), `en.example/` and `cs.example/` or `?lang=cs`
 * versions stay apart. A relative `href` resolves against `base`.
 */
function versionKey(href: string, base?: string): string {
  const url = URL.parse(href, base)
  if (!url) return href

  return `${url.origin}${url.pathname.replace(/\/$/, "") || "/"}${url.search}`
}

/** "cs" from "cs", "cs-CZ" or "CS_cz": the language without its region. */
function language(tag: string | null): string {
  return (tag ?? "").split(/[-_]/, 1)[0].toLowerCase()
}

/**
 * The page's language versions from its hreflang tags, x-default left out:
 * one entry per URL with every hreflang that points to it, so a version listed
 * for many regions (`en-at`, `en-be`, … → `/EU/en-GB`) is opened only once.
 */
async function languageVersions(page: Page) {
  const links = await page
    .locator("link[rel='alternate'][hreflang]:not([hreflang='x-default'])")
    .evaluateAll((elements) =>
      elements.map((link) => ({
        hreflang: link.getAttribute("hreflang") ?? "",
        // `href` resolves a relative URL; only a <link> has it.
        href: link instanceof HTMLLinkElement ? link.href : "",
      }))
    )
  const byUrl = new Map<string, string[]>()
  for (const { hreflang, href } of links) {
    byUrl.set(href, [...(byUrl.get(href) ?? []), hreflang])
  }

  return [...byUrl].map(([href, hreflangs]) => ({ href, hreflangs }))
}

/** `content` of every og:locale tag; empty when the page has none. */
async function ogLocales(page: Page): Promise<string[]> {
  return page
    .locator("meta[property='og:locale']")
    .evaluateAll((tags) => tags.map((tag) => tag.getAttribute("content") ?? ""))
}

/** Opens a language version; fails the test if it doesn't answer with 2xx. */
async function openLanguageVersion(page: Page, href: string) {
  const response = await page.goto(href, { waitUntil: "domcontentloaded" })
  expect(response?.ok(), `${href} responded with ${response?.status()}`).toBe(
    true
  )

  return response
}

async function expectAttrNonEmpty(page: Page, selector: string, attr: string) {
  const el = page.locator(selector)
  const count = await el.count()

  if (count !== 1) {
    const values = await el.evaluateAll((els) =>
      els.map((e) => (e.getAttribute(attr) ?? "").trim())
    )

    throw new Error(
      [
        `${selector} count mismatch`,
        `Expected: exactly 1`,
        `Found: ${count}`,
        `URL: ${page.url()}`,
        `${attr} values found:`,
        ...values.map((v, i) => `  ${i + 1}. "${v}"`),
      ].join("\n")
    )
  }

  const value = ((await el.first().getAttribute(attr)) ?? "").trim()

  expect(
    value,
    [
      `${selector} attribute is empty`,
      `Attr: ${attr}`,
      `URL: ${page.url()}`,
      `Current value: "${value}"`,
    ].join("\n")
  ).not.toBe("")
}

test.describe.configure({ mode: "parallel" })

for (const { group, path } of PATHS) {
  test.describe(`SEO checks on ${path}`, tags(group), () => {
    test.beforeEach(async ({ page }) => {
      const response = await page.goto(path, { waitUntil: "domcontentloaded" })
      // Fails every check with the status instead of a misleading "missing H1".
      expect(
        response?.ok(),
        `${path} responded with ${response?.status()}`
      ).toBe(true)
      await page.waitForLoadState("networkidle")
    })

    test.describe("Title", () => {
      test("should exist and be non-empty", async ({ page }) => {
        const title = (await page.title()).trim()

        expect(
          title,
          [
            "Page title should not be empty",
            `URL: ${page.url()}`,
            `Current title: "${title}"`,
          ].join("\n")
        ).not.toBe("")
      })

      test("should have reasonable length (10–70 chars)", async ({ page }) => {
        const title = (await page.title()).trim()

        expect(
          title.length,
          [
            "Page title is too short (min 10 chars)",
            `URL: ${page.url()}`,
            `Current title: "${title}"`,
            `Length: ${title.length}`,
          ].join("\n")
        ).toBeGreaterThanOrEqual(10)

        expect(
          title.length,
          [
            "Page title is too long (max 70 chars)",
            `URL: ${page.url()}`,
            `Current title: "${title}"`,
            `Length: ${title.length}`,
          ].join("\n")
        ).toBeLessThanOrEqual(70)
      })
    })

    test.describe("Meta description", () => {
      test("should exist and be non-empty", async ({ page }) => {
        await expectAttrNonEmpty(page, "meta[name='description']", "content")
      })

      test("should have reasonable length (50–160 chars)", async ({ page }) => {
        const content = (
          (await page
            .locator("meta[name='description']")
            .first()
            .getAttribute("content")) ?? ""
        ).trim()

        expect(
          content.length,
          [
            "Meta description is too short (min 50 chars)",
            `URL: ${page.url()}`,
            `Current description: "${content}"`,
            `Length: ${content.length}`,
          ].join("\n")
        ).toBeGreaterThanOrEqual(50)

        expect(
          content.length,
          [
            "Meta description is too long (max 160 chars)",
            `URL: ${page.url()}`,
            `Current description: "${content}"`,
            `Length: ${content.length}`,
          ].join("\n")
        ).toBeLessThanOrEqual(160)
      })
    })

    test.describe("Robots", () => {
      test("should not have noindex directive", async ({ page }) => {
        test.skip(
          !IS_PROD,
          "Robots noindex check runs only on production (dev, staging and local may be noindex)"
        )

        const robots = await readRobotsDirectives(page)

        expect(
          robots.noindex,
          [
            "Page is hidden from search engines on production",
            `URL: ${page.url()}`,
            ...robots.summary,
          ].join("\n")
        ).toBe(false)
      })

      test("should have noindex directive outside production", async ({
        page,
      }) => {
        test.skip(
          !IS_DEV_OR_STG,
          "Runs on dev and staging only (production must be indexable, local APP_ENV is unknown)"
        )

        const robots = await readRobotsDirectives(page)

        expect(
          robots.noindex,
          [
            `Page can be indexed by search engines on ${TEST_ENV}`,
            `URL: ${page.url()}`,
            ...robots.summary,
          ].join("\n")
        ).toBe(true)
      })
    })

    test.describe("Canonical tag", () => {
      test("should be present, absolute and reachable", async ({ page }) => {
        const canonical = page.locator("link[rel='canonical']")
        const count = await canonical.count()

        if (count !== 1) {
          const hrefs = await canonical.evaluateAll((els) =>
            els.map((e) => (e.getAttribute("href") ?? "").trim())
          )

          throw new Error(
            [
              "link[rel='canonical'] count mismatch",
              "Expected: exactly 1",
              `Found: ${count}`,
              `URL: ${page.url()}`,
              "hrefs found:",
              ...hrefs.map((h, i) => `  ${i + 1}. "${h}"`),
            ].join("\n")
          )
        }

        const href = (await canonical.first().getAttribute("href")) ?? ""

        expect(
          href,
          [
            "Canonical href must be absolute",
            `URL: ${page.url()}`,
            `Canonical href: "${href}"`,
          ].join("\n")
        ).toMatch(/^https?:\/\//)

        // Don't follow redirects: a canonical pointing at a redirect is an SEO
        // issue (e.g. `/en` → `/` with next-intl `localePrefix: "as-needed"`).
        const res = await page.request.get(href, { maxRedirects: 0 })
        expect(
          res.ok(),
          [
            "Canonical URL not reachable or redirects",
            `URL: ${page.url()}`,
            `Canonical href: "${href}"`,
            `HTTP status: ${res.status()}`,
          ].join("\n")
        ).toBeTruthy()
      })

      // Multilingual pages too: every language version is its own canonical
      // ("every language version should be served in its own language"), and
      // a page listed only as x-default is checked nowhere else.
      test("should self-reference the current page", async ({ page }) => {
        const href =
          (await page
            .locator("link[rel='canonical']")
            .first()
            .getAttribute("href")) ?? ""
        const currentUrl = page.url()

        const canonicalPath = normalizePath(href)
        const currentPath = normalizePath(currentUrl)

        expect(
          canonicalPath,
          [
            "Canonical path does not match current page path",
            `URL: ${currentUrl}`,
            `Canonical: "${href}"`,
            `Canonical path: "${canonicalPath}"`,
            `Current path: "${currentPath}"`,
          ].join("\n")
        ).toBe(currentPath)
      })
    })

    test.describe("H1 heading", () => {
      // eslint-disable-next-line sonarjs/assertions-in-tests -- asserts by throwing a diagnostic Error
      test("should exist exactly once and have non-empty text", async ({
        page,
      }) => {
        const h1 = page.locator("h1")
        const count = await h1.count()

        if (count !== 1) {
          const texts = (await h1.allInnerTexts()).map((t) => t.trim())

          throw new Error(
            [
              "H1 count mismatch",
              "Expected: exactly 1 <h1>",
              `Found: ${count}`,
              `URL: ${page.url()}`,
              "H1 texts found:",
              ...texts.map((t, i) => `  ${i + 1}. "${t}"`),
            ].join("\n")
          )
        }

        const text = ((await h1.first().textContent()) ?? "").trim()

        if (!text) {
          throw new Error(
            [
              "H1 text is empty",
              `URL: ${page.url()}`,
              `Current H1 text: "${text}"`,
            ].join("\n")
          )
        }
      })
    })

    test.describe("Heading hierarchy", () => {
      test("should be valid heading hierarchy", async ({ page }) => {
        const headings = page.locator("h1, h2, h3, h4, h5, h6")
        const count = await headings.count()

        let lastLevel = 0
        let lastText = ""
        let lastTag = ""

        for (let i = 0; i < count; i++) {
          const heading = headings.nth(i)

          const tagName = await heading.evaluate((el) => el.tagName)
          const level = Number(tagName[1])
          const text = ((await heading.textContent()) ?? "").trim()

          expect(
            level,
            [
              `Invalid heading level <${tagName}>`,
              `URL: ${page.url()}`,
              `Index: ${i}`,
              `Text: "${text}"`,
            ].join("\n")
          ).toBeLessThanOrEqual(6)

          if (i === 0) {
            lastLevel = level
            lastText = text
            lastTag = tagName
            continue
          }

          expect(
            level,
            [
              "Invalid heading hierarchy",
              `URL: ${page.url()}`,
              `Index: ${i}`,
              `Current: <${tagName}> "${text}"`,
              `Previous: <${lastTag}> "${lastText}"`,
              `Expected max level: H${lastLevel + 1}`,
              `Actual level: H${level}`,
            ].join("\n")
          ).toBeLessThanOrEqual(lastLevel + 1)

          lastLevel = level
          lastText = text
          lastTag = tagName
        }
      })
    })

    test.describe("Structured data", () => {
      test("JSON-LD should be present and valid", async ({ page }) => {
        const ld = page.locator("script[type='application/ld+json']")
        const contents = await ld.allTextContents()

        expect(
          contents.length,
          ["At least one JSON-LD script expected", `URL: ${page.url()}`].join(
            "\n"
          )
        ).toBeGreaterThan(0)

        for (const [i, content] of contents.entries()) {
          try {
            JSON.parse(content)
          } catch (e) {
            const snippet = content.trim().slice(0, 200).replaceAll(/\s+/g, " ")
            const message = e instanceof Error ? e.message : String(e)

            throw new Error(
              [
                "Invalid JSON-LD",
                `URL: ${page.url()}`,
                `Index: ${i}`,
                `Error: ${message}`,
                `Snippet: ${snippet}`,
              ].join("\n"),
              { cause: e }
            )
          }
        }
      })

      test("JSON-LD schemas should have @context and @type", async ({
        page,
      }) => {
        const ld = page.locator("script[type='application/ld+json']")
        const contents = await ld.allTextContents()

        for (const [i, content] of contents.entries()) {
          let data: unknown
          try {
            data = JSON.parse(content)
          } catch {
            return
          }

          const schemas = Array.isArray(data) ? data : [data]

          for (const [j, schema] of schemas.entries()) {
            const s = schema as Record<string, unknown>

            expect(
              s["@context"],
              [
                "JSON-LD missing @context",
                `URL: ${page.url()}`,
                `Script index: ${i}, schema index: ${j}`,
              ].join("\n")
            ).toBeTruthy()

            expect(
              s["@type"],
              [
                "JSON-LD missing @type",
                `URL: ${page.url()}`,
                `Script index: ${i}, schema index: ${j}`,
              ].join("\n")
            ).toBeTruthy()
          }
        }
      })

      test("JSON-LD should be present in raw HTML (not only JS-injected)", async ({
        page,
      }) => {
        const response = await page.request.get(page.url())
        const html = await response.text()

        expect(
          html,
          [
            "JSON-LD not found in raw HTML — it may be injected only by JavaScript",
            `URL: ${page.url()}`,
          ].join("\n")
        ).toContain('type="application/ld+json"')
      })
    })

    test.describe("Open Graph", () => {
      test("essential tags should be present and non-empty", async ({
        page,
      }) => {
        await expectAttrNonEmpty(page, "meta[property='og:title']", "content")
        await expectAttrNonEmpty(
          page,
          "meta[property='og:description']",
          "content"
        )
        await expectAttrNonEmpty(page, "meta[property='og:image']", "content")
        await expectAttrNonEmpty(page, "meta[property='og:url']", "content")
        await expectAttrNonEmpty(page, "meta[property='og:type']", "content")
      })

      // Social previews of a translation shouldn't come out in the main language.
      test("og:locale should match the page language", async ({ page }) => {
        // Skipped only without the tag; an empty `content` is checked and fails.
        const [ogLocale] = await ogLocales(page)
        test.skip(ogLocale === undefined, "No og:locale tag")

        const lang = await page.locator("html").getAttribute("lang")
        expect(
          language(lang),
          ["<html lang> is missing", `URL: ${page.url()}`].join("\n")
        ).not.toBe("")
        expect(
          language(ogLocale),
          [
            "og:locale doesn't match <html lang>",
            `URL: ${page.url()}`,
            `og:locale: "${ogLocale}"`,
            `<html lang>: "${lang ?? ""}"`,
          ].join("\n")
        ).toBe(language(lang))
      })
    })

    test.describe("hreflang", () => {
      test("hreflang tags should be valid if present", async ({ page }) => {
        const alternates = page.locator("link[rel='alternate'][hreflang]")

        if ((await alternates.count()) === 0) return

        const xDefaultCount = await page
          .locator("link[rel='alternate'][hreflang='x-default']")
          .count()

        // Recommended, not required: some sites leave it out on purpose, and
        // search engines then pick a version themselves for other visitors.
        if (xDefaultCount === 0) {
          const warning = `x-default hreflang tag is missing on ${page.url()}`
          console.warn(`🟠 ${warning}`)
          test
            .info()
            .annotations.push({ type: "warning", description: warning })
        }

        const entries = await alternates.evaluateAll((links) =>
          links.map((l) => ({
            hreflang: l.getAttribute("hreflang") ?? "",
            href: l.getAttribute("href") ?? "",
          }))
        )

        for (const { hreflang, href } of entries) {
          expect(
            href,
            [
              "hreflang href must be absolute",
              `URL: ${page.url()}`,
              `hreflang: "${hreflang}"`,
              `href: "${href}"`,
            ].join("\n")
          ).toMatch(/^https?:\/\//)
        }

        const currentPath = normalizePath(page.url())

        const selfRef = entries.find(({ href }) => {
          try {
            return normalizePath(href) === currentPath
          } catch {
            return false
          }
        })

        expect(
          selfRef,
          [
            "Current page path is not represented in hreflang tags",
            `URL: ${page.url()}`,
            `Current path: "${currentPath}"`,
            "hreflang entries:",
            ...entries.map(({ hreflang, href }) => `  ${hreflang}: ${href}`),
          ].join("\n")
        ).toBeTruthy()
      })

      // Search engines ignore an hreflang pair unless both pages list each other.
      test("every language version should link back to this page", async ({
        page,
      }) => {
        const currentUrl = page.url()
        const currentKey = versionKey(currentUrl)
        const currentLanguage = language(
          await page.locator("html").getAttribute("lang")
        )
        const others = (await languageVersions(page)).filter(
          ({ href }) => versionKey(href) !== currentKey
        )
        test.skip(others.length === 0, "No other language versions")

        for (const { hreflangs, href } of others) {
          await openLanguageVersion(page, href)
          const backLinks = await languageVersions(page)
          const backLink = backLinks.find(
            ({ href }) => versionKey(href) === currentKey
          )

          expect
            .soft(
              backLink !== undefined,
              [
                "Language version doesn't link back to this page",
                `URL: ${currentUrl}`,
                `Version (${hreflangs.join(", ")}): ${href}`,
                "Its hreflang entries:",
                ...backLinks.map(
                  (link) => `  ${link.hreflangs.join(", ")}: ${link.href}`
                ),
              ].join("\n")
            )
            .toBe(true)

          // The link back must also name this page's language: `fr` pointing
          // at the Czech page pairs the wrong versions.
          if (backLink) {
            expect
              .soft(
                backLink.hreflangs.map(language),
                [
                  "Language version links back with another language",
                  `URL: ${currentUrl} (<html lang> "${currentLanguage}")`,
                  `Version (${hreflangs.join(", ")}): ${href}`,
                  `Its hreflang for this page: ${backLink.hreflangs.join(", ")}`,
                ].join("\n")
              )
              .toContain(currentLanguage)
          }
        }
      })

      test("every language version should be served in its own language", async ({
        page,
      }) => {
        const currentUrl = page.url()
        const currentKey = versionKey(currentUrl)
        const versions = await languageVersions(page)
        // Single-language only when nothing but this page is listed. The page
        // itself may be listed only as x-default, which languageVersions()
        // leaves out.
        test.skip(
          versions.every(({ href }) => versionKey(href) === currentKey),
          "Single-language page"
        )

        for (const { hreflangs, href } of versions) {
          const hreflang = hreflangs.join(", ")
          const response = await openLanguageVersion(page, href)

          // A redirect means the hreflang points at an address search engines
          // won't index (e.g. `/en` → `/` with `localePrefix: "as-needed"`).
          expect
            .soft(
              response?.request().redirectedFrom()?.url(),
              [
                "hreflang URL redirects",
                `URL: ${currentUrl}`,
                `Version (${hreflang}): ${href}`,
                `Lands on: ${page.url()}`,
              ].join("\n")
            )
            .toBeUndefined()

          // Every hreflang of this URL must name the page's language; regions
          // may differ (`en-at` and `en-us` both match `<html lang="en-GB">`).
          const lang = await page.locator("html").getAttribute("lang")
          // Two missing values would otherwise match ("" === "").
          expect
            .soft(
              language(lang),
              [
                "<html lang> is missing",
                `URL: ${currentUrl}`,
                `Version (${hreflang}): ${href}`,
              ].join("\n")
            )
            .not.toBe("")
          expect
            .soft(
              [...new Set(hreflangs.map(language))],
              [
                "<html lang> doesn't match the hreflang",
                `URL: ${currentUrl}`,
                `Version (${hreflang}): ${href}`,
                `<html lang>: "${lang ?? ""}"`,
              ].join("\n")
            )
            .toEqual([language(lang)])

          // Same check as "og:locale should match the page language", which
          // runs only on the pages listed in urls.json.
          const [ogLocale] = await ogLocales(page)
          if (ogLocale !== undefined) {
            expect
              .soft(
                language(ogLocale),
                [
                  "og:locale doesn't match <html lang>",
                  `URL: ${currentUrl}`,
                  `Version (${hreflang}): ${href}`,
                  `og:locale: "${ogLocale}"`,
                  `<html lang>: "${lang ?? ""}"`,
                ].join("\n")
              )
              .toBe(language(lang))
          }

          // A translation whose canonical points at another language drops out
          // of the index.
          // Read without waiting: a missing canonical fails at once, not on timeout.
          const [canonical = ""] = await page
            .locator("link[rel='canonical']")
            .evaluateAll((links) =>
              links.map((link) => link.getAttribute("href") ?? "")
            )
          // A relative canonical resolves against the version; an empty one
          // still fails.
          expect
            .soft(
              canonical && versionKey(canonical, page.url()),
              [
                "Canonical of the language version doesn't point to itself",
                `URL: ${currentUrl}`,
                `Version (${hreflang}): ${href}`,
                `Canonical: "${canonical}"`,
              ].join("\n")
            )
            .toBe(versionKey(href))
        }
      })
    })

    test.describe("Heroku references", () => {
      // eslint-disable-next-line sonarjs/assertions-in-tests -- asserts by throwing a diagnostic Error
      test('HTML and canonical should not contain "heroku" on PROD', async ({
        page,
      }) => {
        test.skip(!IS_PROD, "Heroku reference check runs only on production")

        const html = await page.content()

        if (html.toLowerCase().includes("heroku")) {
          throw new Error(
            ['HTML contains "heroku"', `URL: ${page.url()}`].join("\n")
          )
        }
      })
    })
  })
}
