import { expect, test } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import { extractContent, normalize, similarity, type Baseline } from "./content"
import { MIN_SIMILARITY, NEW_CONTENT_SELECTOR } from "./migration.config"

import baseline from "./baseline.json"

// Snapshot of the old site, written by `pnpm tests:migration:scrape`.
const { pages } = baseline as Baseline

// Width the report wraps long lines at, so they read without scrolling.
const REPORT_WIDTH = 100

/** `text` broken into lines of at most REPORT_WIDTH, at spaces. */
function wrap(text: string): string[] {
  const rows: string[] = []
  let row = ""
  for (const word of text.split(" ")) {
    if (row && row.length + word.length + 1 > REPORT_WIDTH) {
      rows.push(row)
      row = word
    } else {
      row = row ? `${row} ${word}` : word
    }
  }
  if (row) rows.push(row)

  return rows
}

/** The missing lines, numbered and wrapped, a blank line between them. */
function missingReport(missing: string[]): string {
  const items = missing.map((line, index) => {
    const [first, ...rest] = wrap(line)

    return [`${index + 1}. ${first}`, ...rest.map((row) => `   ${row}`)].join(
      "\n"
    )
  })

  return `${missing.length} line(s) from the old page missing on the new one:\n\n${items.join("\n\n")}\n`
}

// Each page from the old site must exist on the new one with the same content.
// A line of text may change a little (MIN_SIMILARITY); a missing one fails.
// Headings are lines like any other, so an old page without an H1 is fine.
for (const old of pages) {
  test(`${old.path} is migrated`, tags("migration"), async ({ page }) => {
    const response = await page.goto(old.path, { waitUntil: "networkidle" })
    expect(
      response?.ok(),
      `${old.path} responds with HTTP ${response?.status()}`
    ).toBe(true)

    const current = await extractContent(page, NEW_CONTENT_SELECTOR)

    // Soft, so a changed title still lets the content check below run.
    expect
      .soft(
        similarity(old.title, current.title),
        `Title similar to the old one\n  old: ${old.title}\n  new: ${current.title}\n`
      )
      .toBeGreaterThanOrEqual(MIN_SIMILARITY)

    // The new page's text in one piece, so an old line the new site splits
    // into several (another <br>, a paragraph cut in two) still matches.
    const currentText = ` ${normalize(current.lines.join(" "))} `
    const missing = old.lines.filter(
      (line) =>
        !currentText.includes(` ${normalize(line)} `) &&
        current.lines.every(
          (candidate) => similarity(line, candidate) < MIN_SIMILARITY
        )
    )
    expect(missing.length, missingReport(missing)).toBe(0)
  })
}
