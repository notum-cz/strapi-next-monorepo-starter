import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"
import urls from "@repo/tests-shared/urls.json"
import type { AxeResults, Result } from "axe-core"

import { urlsByGroup } from "../helpers/flatten-urls"

/**
 * The target is WCAG 2.2 AA. axe's defaults cover WCAG 2.0 and 2.1 A/AA plus
 * best practices; its only WCAG 2.2 A/AA rule, target-size (2.5.8, targets at
 * least 24 × 24 px), is off by default, so it is switched on here. The other
 * new 2.2 criteria can't be checked automatically: see the QA docs.
 */
const WCAG_22_RULES = { "target-size": { enabled: true } }

// Rule IDs that should be treated as warnings instead of errors on all pages.
const GLOBAL_WARNING_RULE_IDS = new Set<string>()

// Selectors to exclude from axe analysis on all pages.
const GLOBAL_EXCLUDE_SELECTORS: string[] = []

// Per-path configuration for excluding selectors or treating rule IDs as warnings.
const PATH_CONFIGS: Record<
  string,
  { excludeSelectors?: string[]; warningRuleIds?: string[] }
> = {}

const PATHS = urlsByGroup(urls.axe)

test.describe("AXE accessibility", () => {
  test.beforeAll(() => {
    if (PATHS.length === 0) {
      throw new Error("No sites found in urls.json")
    }
  })

  for (const { group, path: pathname } of PATHS) {
    test(`Check ${pathname}`, tags(group), async ({ page, baseURL }) => {
      const resolvedBaseUrl = baseURL ?? process.env.BASE_URL

      expect(
        resolvedBaseUrl,
        "Missing BASE_URL environment variable"
      ).toBeTruthy()

      const siteUrl = new URL(pathname, resolvedBaseUrl)
      const site = siteUrl.href
      const config = PATH_CONFIGS[pathname]
      const warningRuleIds = new Set([
        ...GLOBAL_WARNING_RULE_IDS,
        ...(config?.warningRuleIds ?? []),
      ])
      const excludeSelectors = [
        ...GLOBAL_EXCLUDE_SELECTORS,
        ...(config?.excludeSelectors ?? []),
      ]

      const response = await page.goto(site, {
        waitUntil: "domcontentloaded",
        timeout: 20000,
      })
      // Without it a missing page passes as an accessible 404 page.
      expect(
        response?.ok(),
        `${site} responded with ${response?.status()}`
      ).toBe(true)
      await page.waitForLoadState("networkidle")

      const results: AxeResults = await excludeSelectors
        .reduce(
          (builder, selector) => builder.exclude(selector),
          new AxeBuilder({ page }).options({ rules: WCAG_22_RULES })
        )
        .analyze()

      const allViolations = results.violations ?? []

      const warningViolations: Result[] = allViolations.filter((v) =>
        warningRuleIds.has(v.id)
      )
      const errorViolations: Result[] = allViolations.filter(
        (v) => !warningRuleIds.has(v.id)
      )

      if (errorViolations.length > 0) {
        console.error(
          `❌ Errors found for ${site} (${errorViolations.length} error(s), ${warningViolations.length} warning(s))`
        )
      } else if (warningViolations.length > 0) {
        console.warn(
          `🟠 Warnings found for ${site} (${warningViolations.length})`
        )
      } else {
        // eslint-disable-next-line no-console
        console.log(`✅ No violations for ${site}`)
      }

      expect(
        errorViolations.length,
        [
          `Accessibility errors on ${site}`,
          `Total: ${allViolations.length} | Errors: ${errorViolations.length} | Warnings: ${warningViolations.length}`,
          "",
          ...errorViolations.flatMap((v) => [
            `🔴 ${v.id} — ${v.help} (impact: ${v.impact ?? "unknown"})`,
            `   ${v.helpUrl}`,
            ...v.nodes.flatMap((n, i) => [
              `  ${i + 1}. ${n.html}`,
              `     target: ${Array.isArray(n.target) ? n.target.join(", ") : String(n.target)}`,
            ]),
            "",
          ]),
          ...(warningViolations.length > 0
            ? [
                "WARNINGS (FYI, out of our control)",
                "---",
                ...warningViolations.flatMap((v) => [
                  `🟠 ${v.id} — ${v.help} (impact: ${v.impact ?? "unknown"})`,
                  `   ${v.helpUrl}`,
                  ...v.nodes.flatMap((n, i) => [
                    `  ${i + 1}. ${n.html}`,
                    `     target: ${Array.isArray(n.target) ? n.target.join(", ") : String(n.target)}`,
                  ]),
                  "",
                ]),
              ]
            : []),
        ].join("\n")
      ).toBe(0)
    })
  }
})
