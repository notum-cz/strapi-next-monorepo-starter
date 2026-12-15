/** Internal links and images of a page, for the broken-link check in crawl/sitemap-crawl.spec.ts. */
import type { APIRequestContext, Page } from "@playwright/test"

import { requestOnOrigin } from "./sitemap"

export type LinkKind = "link" | "image"

export type PageLink = { kind: LinkKind; url: string }

/**
 * Links (`<a>`, `<area>`) and images (`<img>`, `<source srcset>` in `<picture>`) in a
 * page's server-rendered HTML that point to `origin`. Resolved against the
 * page's `<base href>`, else `pageUrl`, without the `#fragment`, each URL
 * once. For a responsive image only one candidate is taken (`src`, else the
 * first in `srcset`), since every width comes from the same file.
 */
export async function internalLinks(
  page: Page,
  html: string,
  pageUrl: string,
  origin: string
): Promise<PageLink[]> {
  const found = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "text/html")
    // As the HTML spec tokenizes srcset: the URL is the first run of
    // non-whitespace (it may contain commas), minus trailing commas.
    // Runs in the browser, so it can't live in the outer scope.
    // eslint-disable-next-line unicorn/consistent-function-scoping
    const firstCandidate = (srcset: string | null) => {
      let url = (srcset ?? "").replace(/^[\s,]+/, "").split(/\s/)[0]
      while (url.endsWith(",")) url = url.slice(0, -1)

      return url
    }

    const links = [
      ...Array.from(doc.querySelectorAll("a[href], area[href]"), (el) => ({
        kind: "link" as const,
        value: el.getAttribute("href") ?? "",
      })),
      ...Array.from(doc.querySelectorAll("img"), (el) => ({
        kind: "image" as const,
        value:
          el.getAttribute("src") || firstCandidate(el.getAttribute("srcset")),
      })),
      ...Array.from(doc.querySelectorAll("source[srcset]"), (el) => ({
        kind: "image" as const,
        value: firstCandidate(el.getAttribute("srcset")),
      })),
    ]

    return {
      base: doc.querySelector("base[href]")?.getAttribute("href"),
      links,
    }
  }, html)

  // A `<base href>` changes what relative URLs resolve against. Browsers
  // ignore a `data:` or `javascript:` base; any other one counts, and links
  // it sends elsewhere are dropped by the origin check below.
  const parsedBase = found.base ? URL.parse(found.base, pageUrl) : null
  const documentBase =
    parsedBase &&
    parsedBase.protocol !== "data:" &&
    parsedBase.protocol !== "javascript:"
      ? parsedBase.href
      : pageUrl
  const links = new Map<string, PageLink>()
  for (const { kind, value } of found.links) {
    // `mailto:`, `tel:`, `javascript:` and `data:` don't parse to this origin.
    const url = URL.parse(value.trim(), documentBase)
    if (!url || url.origin !== origin) continue

    url.hash = ""
    if (!links.has(url.href)) links.set(url.href, { kind, url: url.href })
  }

  return links.values().toArray()
}

/**
 * Why a link is broken, short enough for a report column ("HTTP 404");
 * `null` when it works. Redirects are followed while they stay on the tested
 * origin. One that leaves it (to a login provider, say) isn't followed and
 * counts as working.
 */
export async function brokenLinkProblem(
  request: APIRequestContext,
  baseURL: string,
  url: string
): Promise<string | null> {
  let result: Awaited<ReturnType<typeof requestOnOrigin>>
  try {
    result = await requestOnOrigin(request, baseURL, url)
  } catch (error) {
    return `request failed (${(error as Error).message.split("\n")[0]})`
  }

  if (!("response" in result)) {
    // Status 0: the redirect left the origin. Otherwise too many redirects.
    return result.status === 0 ? null : result.loadError
  }

  const status = result.response.status()
  await result.response.dispose()

  return status >= 400 ? `HTTP ${status}` : null
}
