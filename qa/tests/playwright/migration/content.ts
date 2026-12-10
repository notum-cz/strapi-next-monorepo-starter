/** Reading and comparing page content, shared by scrape.ts and migration.spec.ts. */
import type { Page } from "@playwright/test"

export type PageContent = {
  /** Path on the old site, e.g. "/about-us". */
  path: string
  title: string
  /**
   * The content's text as the visitor reads it, one entry per line: each
   * block element (div, p, li, heading, table cell) and each <br> starts a
   * new one. In page order, text behind accordions and tabs included, without
   * duplicates.
   */
  lines: string[]
}

export type Baseline = {
  /** The old site the snapshot was taken from. */
  oldBaseUrl: string | null
  scrapedAt: string | null
  pages: PageContent[]
}

/**
 * The content of the page open in `page`: the text of `selector`, or of the
 * whole body when it matches nothing. Read with `innerText`, so it doesn't
 * depend on which tags hold the text.
 *
 * Text behind accordions, tabs and "show more" buttons counts too: every
 * <details> is opened, and each collapsed trigger (`aria-expanded="false"`)
 * and inactive tab is clicked in turn, reading the text after each click.
 * A one-at-a-time accordion closes the previous panel, so reading after
 * every click catches them all.
 */
export function extractContent(
  page: Page,
  selector: string
): Promise<Omit<PageContent, "path">> {
  // Runs in the browser. No named function inside: tsx (scrape.ts) wraps
  // those in a `__name` helper that exists only in Node.
  return page.evaluate(async (selector) => {
    const root = document.querySelector<HTMLElement>(selector) ?? document.body
    for (const details of root.querySelectorAll("details")) details.open = true

    const triggers = [
      ...root.querySelectorAll<HTMLElement>(
        '[aria-expanded="false"], [role="tab"][aria-selected="false"]'
      ),
    ]
    const lines: string[] = []

    // Read once as loaded, then once after each trigger is clicked.
    for (let index = 0; index <= triggers.length; index++) {
      if (index > 0) {
        triggers[index - 1].click()
        // Let the framework render the opened panel.
        await new Promise((resolve) => requestAnimationFrame(resolve))
      }
      // Where the last line of this reading sits in `lines`. A new line goes
      // right after it, so an opened panel's text lands under its heading.
      let previous = -1
      // innerText, not textContent: only it breaks lines at block elements
      // and <br>, and leaves out text that is still hidden.
      // eslint-disable-next-line unicorn/prefer-dom-node-text-content
      for (const line of root.innerText.split("\n")) {
        const text = line.replaceAll(/\s+/g, " ").trim()
        if (!text) continue

        const next = lines.indexOf(text, previous + 1)
        if (next !== -1) {
          previous = next
        } else if (!lines.includes(text)) {
          previous += 1
          lines.splice(previous, 0, text)
        }
      }
    }

    return { title: document.title.trim(), lines }
  }, selector)
}

/** Lowercase words without diacritics and punctuation, for comparing text. */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

/**
 * How alike two texts are, from 0 (no word in common) to 1 (the same words):
 * the Dice coefficient of their sets of words.
 */
export function similarity(a: string, b: string): number {
  const wordsA = new Set(normalize(a).split(" ").filter(Boolean))
  const wordsB = new Set(normalize(b).split(" ").filter(Boolean))
  if (wordsA.size === 0 && wordsB.size === 0) return 1

  const shared = [...wordsA].filter((word) => wordsB.has(word)).length

  return (2 * shared) / (wordsA.size + wordsB.size)
}
