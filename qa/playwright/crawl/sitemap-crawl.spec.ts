import { expect, test } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import {
  isLoaded,
  isOn,
  loadChildSitemaps,
  loadSitemap,
  pageLocs,
  requestTarget,
  unreadableParts,
  type LoadedSitemap,
} from "../helpers/sitemap"

// Pages requested at once.
const CONCURRENCY = 5

// Every page in /sitemap.xml must answer 2xx without a redirect. On demand:
// `pnpm tests:playwright:sitemap-crawl`.
test(
  "every page in the sitemap responds with 2xx",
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
    expect(
      unreadableParts(root, []),
      "Parts of /sitemap.xml can't be read"
    ).toEqual([])
    if (!isLoaded(root)) throw new Error("Could not load /sitemap.xml")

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

    for (let i = 0; i < locs.length; i += CONCURRENCY) {
      await Promise.all(
        locs.slice(i, i + CONCURRENCY).map(async (loc) => {
          const response = await request.get(requestTarget(loc, baseURL!), {
            maxRedirects: 0,
          })

          const status = response.status()
          const location = response.headers()["location"]
          const problem = location
            ? `${loc} redirects (HTTP ${status}) to ${location}`
            : `${loc} responds with HTTP ${status}`

          expect.soft(response.ok(), problem).toBe(true)
          await response.dispose()
        })
      )
    }
  }
)
