/* eslint-disable no-console */
/**
 * Takes a snapshot of the old site's content for migration.spec.ts:
 * `pnpm tests:migration:scrape`. Reads every path in `migration` of
 * shared/urls.json from OLD_BASE_URL and writes baseline.json, which is committed, so the check
 * keeps working after the old site is shut down.
 */
import fs from "node:fs"
import path from "node:path"

import { chromium, devices } from "@playwright/test"
import urls from "@repo/tests-shared/urls.json"
import dotenv from "dotenv"

import { extractContent, type Baseline, type PageContent } from "./content"
import { OLD_CONTENT_SELECTOR } from "./migration.config"

// One .env for every QA suite, in qa/ (as in playwright.config.ts).
dotenv.config({ path: path.resolve(__dirname, "../../.env"), override: false })

// Paths on the old site, e.g. "/about-us". The new site must serve each one
// under the same path, or redirect it to its new address.
const MIGRATION_PATHS: string[] = urls.migration

const BASELINE_FILE = path.resolve("migration", "baseline.json")

async function scrape() {
  const oldBaseUrl = process.env.OLD_BASE_URL
  if (!oldBaseUrl) {
    throw new Error(
      "OLD_BASE_URL is not set. Fill it in qa/.env with the old site's address."
    )
  }
  if (MIGRATION_PATHS.length === 0) {
    console.warn('"migration" in shared/urls.json is empty; nothing to scrape.')

    return
  }

  const browser = await chromium.launch()
  // The tests' browser profile. The default headless one says "HeadlessChrome"
  // in its user agent, which bot protection often answers with 403.
  const page = await browser.newPage({ ...devices["Desktop Chrome"] })
  const pages: PageContent[] = []

  try {
    for (const pagePath of MIGRATION_PATHS) {
      const url = new URL(pagePath, oldBaseUrl).href
      const response = await page.goto(url, { waitUntil: "networkidle" })
      if (!response?.ok()) {
        throw new Error(`${url} responded with HTTP ${response?.status()}`)
      }

      pages.push({
        path: pagePath,
        ...(await extractContent(page, OLD_CONTENT_SELECTOR)),
      })
      console.log(`Scraped ${url}`)
    }
  } finally {
    await browser.close()
  }

  const baseline: Baseline = {
    oldBaseUrl,
    scrapedAt: new Date().toISOString(),
    pages,
  }
  fs.writeFileSync(BASELINE_FILE, `${JSON.stringify(baseline, null, 2)}\n`)
  console.log(`Wrote ${pages.length} pages to ${BASELINE_FILE}`)
}

async function main() {
  try {
    await scrape()
  } catch (error) {
    console.error(error)
    process.exitCode = 1
  }
}

// tsx runs this package as CommonJS, which has no top-level await. main()
// handles its own errors, so the promise never rejects.
void main()
