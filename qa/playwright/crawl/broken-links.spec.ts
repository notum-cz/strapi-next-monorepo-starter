import { expect, test } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import {
  brokenLinkProblem,
  internalLinks,
  type LinkKind,
} from "../helpers/links"
import {
  isLoaded,
  isOn,
  loadChildSitemaps,
  loadSitemap,
  pageLocs,
  requestOnOrigin,
  unreadableParts,
  type LoadedSitemap,
} from "../helpers/sitemap"

// Requests sent at once.
const CONCURRENCY = 5

// Internal URLs the check skips, matched against the path and query, e.g.
// /^\/api\/auth\//. Empty: every link is checked.
const IGNORED_LINKS: RegExp[] = []

// Pages listed per broken link in the error; the attachment lists them all.
const MAX_SOURCES_LISTED = 3

type BrokenLink = {
  url: string
  kind: LinkKind
  problem: string
  foundOn: string[]
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`

/**
 * The broken links, one block each, sorted by URL, with full URLs to copy:
 *
 *   HTTP 404  image  https://example.com/uploads/hero.jpg
 *                    on https://example.com/about
 *                       https://example.com/contact
 *                       (+3 more pages)
 */
function brokenLinksReport(broken: BrokenLink[], maxSources: number): string {
  if (broken.length === 0) return "No broken links"

  const pages = new Set(broken.flatMap(({ foundOn }) => foundOn))
  const width = Math.max(...broken.map(({ problem }) => problem.length))
  // Under the URL column: problem, two spaces, kind (5), two spaces.
  const indent = " ".repeat(width + 9)

  const blocks = broken
    .toSorted((a, b) => a.url.localeCompare(b.url))
    .map(({ url, kind, problem, foundOn }) => {
      const sources = foundOn.slice(0, maxSources)
      const more = foundOn.length - sources.length

      return [
        `${problem.padEnd(width)}  ${kind.padEnd(5)}  ${url}`,
        ...sources.map((loc, i) => `${indent}${i === 0 ? "on" : "  "} ${loc}`),
        ...(more > 0
          ? [`${indent}${" ".repeat(3)}(+${plural(more, "more page")})`]
          : []),
      ].join("\n")
    })

  const what = broken.length === 1 ? "link or image" : "links or images"
  const header = `${broken.length} broken internal ${what} on ${plural(pages.size, "page")}:`

  return [header, ...blocks].join("\n\n")
}

/** Runs `fn` for every item, CONCURRENCY at a time. */
async function inBatches<T>(items: T[], fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    await Promise.all(items.slice(i, i + CONCURRENCY).map(fn))
  }
}

// Internal links and images on every page in /sitemap.xml must not be broken.
// On demand: `pnpm tests:playwright:sitemap-crawl`. Pages that don't answer
// 2xx themselves are reported by crawl/sitemap-crawl.spec.ts.
test(
  "pages in the sitemap have no broken internal links or images",
  tags("crawling"),
  async ({ request, page, baseURL }) => {
    // Takes as long as the sitemap is big.
    test.setTimeout(0)

    const origin = new URL(baseURL!).origin
    const root = await loadSitemap(
      request,
      page,
      baseURL!,
      `${origin}/sitemap.xml`
    )
    expect(root.loadError, "/sitemap.xml").toBeNull()

    const children = await loadChildSitemaps(
      request,
      page,
      baseURL!,
      root as LoadedSitemap
    )
    // The pages of a part that can't be read are never requested.
    expect
      .soft(
        unreadableParts(root, children),
        "Parts of /sitemap.xml can't be read, so their pages aren't checked"
      )
      .toEqual([])

    const locs = [
      ...new Set(
        pageLocs([root, ...children].filter(isLoaded)).filter((loc) =>
          isOn(loc, origin)
        )
      ),
    ]

    // Internal links found on the pages, with the pages they are on.
    const links = new Map<string, { kind: LinkKind; foundOn: string[] }>()
    // Pages that loaded, so a link to one isn't requested again.
    const loaded = new Set<string>()

    await inBatches(locs, async (loc) => {
      const result = await requestOnOrigin(request, baseURL!, loc)
      if (!("response" in result)) return

      const { response } = result
      try {
        const contentType = response.headers()["content-type"] ?? ""
        if (!response.ok() || !contentType.includes("text/html")) return

        loaded.add(new URL(loc).href)
        // Relative links resolve against the page a redirect lands on; `loc`
        // stays the source in the report. No BASE_URL credentials in links.
        const documentUrl = new URL(response.url())
        documentUrl.username = ""
        documentUrl.password = ""
        const html = await response.text()
        for (const { kind, url } of await internalLinks(
          page,
          html,
          documentUrl.href,
          origin
        )) {
          const link = links.get(url) ?? { kind, foundOn: [] }
          link.foundOn.push(loc)
          links.set(url, link)
        }
      } finally {
        await response.dispose()
      }
    })

    const toCheck = [...links].filter(([url]) => {
      const { pathname, search } = new URL(url)

      return (
        !loaded.has(url) &&
        // eslint-disable-next-line sonarjs/no-empty-collection -- filled per project
        IGNORED_LINKS.every((pattern) => !pattern.test(pathname + search))
      )
    })

    const broken: BrokenLink[] = []
    await inBatches(toCheck, async ([url, { kind, foundOn }]) => {
      const problem = await brokenLinkProblem(request, baseURL!, url)
      if (problem) broken.push({ url, kind, problem, foundOn })
    })

    if (broken.length > 0) {
      // The full list, every page included, to download from the report.
      await test.info().attach("broken-links.txt", {
        body: brokenLinksReport(broken, Infinity),
        contentType: "text/plain",
      })
    }

    expect(broken.length, brokenLinksReport(broken, MAX_SOURCES_LISTED)).toBe(0)
  }
)
