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

// Collapsed accordions, "show more" buttons and inactive tabs.
const TRIGGERS = '[aria-expanded="false"], [role="tab"][aria-selected="false"]'

// Marks each trigger with its index, so Playwright can click it by locator.
const TRIGGER_ATTRIBUTE = "data-migration-trigger"

/**
 * The text of `rootSelector` (`innerText`), one line per entry, after the
 * framework has rendered what the last click opened.
 */
function readLines(page: Page, rootSelector: string): Promise<string[]> {
  // Runs in the browser. No named function inside: tsx (scrape.ts) wraps
  // those in a `__name` helper that exists only in Node.
  return page.evaluate(async (rootSelector) => {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const root = document.querySelector<HTMLElement>(rootSelector)!

    // innerText, not textContent: only it breaks lines at block elements
    // and <br>, and leaves out text that is still hidden.
    // eslint-disable-next-line unicorn/prefer-dom-node-text-content
    return root.innerText
      .split("\n")
      .map((line) => line.replaceAll(/\s+/g, " ").trim())
      .filter(Boolean)
  }, rootSelector)
}

/**
 * Adds the lines of one reading to `lines`, skipping those it has. A new line
 * goes right after the reading's previous line, so an opened panel's text
 * lands under its heading.
 */
function mergeLines(lines: string[], reading: string[]) {
  // Where the reading's last line sits in `lines`.
  let previous = -1
  for (const text of reading) {
    const next = lines.indexOf(text, previous + 1)
    if (next !== -1) {
      previous = next
    } else if (!lines.includes(text)) {
      previous += 1
      lines.splice(previous, 0, text)
    }
  }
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
export async function extractContent(
  page: Page,
  selector: string
): Promise<Omit<PageContent, "path">> {
  const rootSelector =
    (await page.locator(selector).count()) > 0 ? selector : "body"

  const triggerCount = await page.evaluate(
    ({ rootSelector, triggers, attribute }) => {
      const root = document.querySelector(rootSelector)!
      for (const details of root.querySelectorAll("details")) {
        details.open = true
      }
      const found = [...root.querySelectorAll(triggers)]
      for (const [index, trigger] of found.entries()) {
        trigger.setAttribute(attribute, String(index))
      }

      return found.length
    },
    { rootSelector, triggers: TRIGGERS, attribute: TRIGGER_ATTRIBUTE }
  )

  const lines: string[] = []
  mergeLines(lines, await readLines(page, rootSelector))

  for (let index = 0; index < triggerCount; index++) {
    const trigger = page.locator(`[${TRIGGER_ATTRIBUTE}="${index}"]`)
    // A trigger the visitor can't see, such as a mobile-only toggle.
    if (!(await trigger.isVisible())) continue

    // A real click, so controls that react to mousedown or pointerdown (Radix
    // tabs) open too. A failed one stops the run: skipping it would leave its
    // text out unnoticed. Something covering it (a cookie banner) is the
    // usual cause.
    try {
      await trigger.click({ timeout: 5000 })
    } catch (error) {
      const label = (await trigger.textContent())?.trim()
      throw new Error(`Could not open "${label}" on ${page.url()}`, {
        cause: error,
      })
    }

    if ((await trigger.getAttribute("role")) === "tab") {
      // Read the panel only once the tab is selected.
      await page
        .locator(`[${TRIGGER_ATTRIBUTE}="${index}"][aria-selected="true"]`)
        .waitFor({ timeout: 5000 })
    }
    mergeLines(lines, await readLines(page, rootSelector))
  }

  return { title: (await page.title()).trim(), lines }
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
