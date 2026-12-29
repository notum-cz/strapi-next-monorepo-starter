import type { Page } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import type {
  ConsentAdapter,
  ConsentConfig,
  ConsentState,
} from "../../helpers/consent/types"
import { expect, test } from "../../helpers/fixtures"

/**
 * Per-project setup: the only part of this spec a project edits. The starter
 * ships without a consent management platform (CMP), so `cmp` is `null` and
 * every test below is skipped.
 *
 * To turn the suite on:
 * - `cmp`: an adapter from `helpers/consent/`, for example
 *   `(page) => new CookiebotAdapter(page)`. A custom Cookiebot banner template
 *   with renamed elements, or a site whose consent settings link has another
 *   selector, passes its selectors as the second argument. For
 *   another CMP, add an adapter next to `cookiebot.ts` that implements
 *   `ConsentAdapter`.
 * - `preConsentCookies`: every cookie the site sets before a choice that is
 *   strictly necessary (session, load-balancer affinity, locale, the CMP's own
 *   cookie). Anything else fails the allowlist test.
 * - `pages`: a few distinct templates of the site. Two or more also enable the
 *   "survives navigation" test.
 * - `regions`: a country in the CMP's opt-in regime and one in its opt-out
 *   regime, to enable the regional tests.
 */
const config: ConsentConfig = {
  cmp: null,
  googleConsentMode: true,
  // `CookieConsent` is Cookiebot's own consent cookie; `NEXT_LOCALE` is set by
  // the starter's i18n routing.
  preConsentCookies: ["CookieConsent", "NEXT_LOCALE"],
  pages: ["/"],
  regions: null,
}

// `@no-prod` keeps the suite off production, since every choice made here is
// logged by the CMP as a real consent record.
const CONSENT_TAGS = tags("consent", "no-prod")

const NO_CMP = "No CMP set in the config at the top of this spec"

const V2_SIGNALS = [
  "ad_storage",
  "ad_user_data",
  "ad_personalization",
  "analytics_storage",
]

const DENIED: ConsentState = {
  preferences: false,
  statistics: false,
  marketing: false,
}

const GRANTED: ConsentState = {
  preferences: true,
  statistics: true,
  marketing: true,
}

/** Builds the configured adapter. Only called after the suite checked `config.cmp`. */
function adapterFor(page: Page): ConsentAdapter {
  return config.cmp!(page)
}

/**
 * Pins the opt-in regime when `regions` is set. Without it the CMP picks the
 * regime from the runner's IP, and a runner in an opt-out country (a US CI
 * agent) never sees a banner.
 */
const OPT_IN = config.regions ? { country: config.regions.optIn } : {}

/** Opens `path` and waits for the first layer of the banner. */
async function openWithBanner(cmp: ConsentAdapter, path = "/") {
  await cmp.open(path, OPT_IN)
  await expect(cmp.dialog).toBeVisible({ timeout: 20_000 })
}

/** Polls the stored choice until the listed categories match. */
async function expectConsent(
  cmp: ConsentAdapter,
  expected: Partial<ConsentState>
) {
  const keys = Object.keys(expected) as (keyof ConsentState)[]

  await expect
    .poll(
      async () => {
        const consent = await cmp.readConsent()

        return consent && Object.fromEntries(keys.map((k) => [k, consent[k]]))
      },
      {
        timeout: 10_000,
        message: "stored consent never reached the expected state",
      }
    )
    .toEqual(expected)
}

/**
 * Positions in the full dataLayer of the first gtag `consent default` command
 * and of GTM's bootstrap event (`gtm.js`), with the default's signals. `-1`
 * when missing.
 */
async function consentDefaultOrder(page: Page) {
  return page.evaluate(() => {
    const layer =
      (window as unknown as { dataLayer?: unknown[] }).dataLayer ?? []
    let defaultIndex = -1
    let gtmIndex = -1
    let signals: Record<string, string> | undefined

    layer.forEach((entry, index) => {
      if (entry == null) return

      if (
        gtmIndex === -1 &&
        (entry as { event?: unknown }).event === "gtm.js"
      ) {
        gtmIndex = index
      }

      // gtag pushes its `arguments` object, not an array.
      const iterable = entry as { [Symbol.iterator]?: unknown }
      if (
        defaultIndex !== -1 ||
        typeof iterable[Symbol.iterator] !== "function"
      ) {
        return
      }

      const args = [...(entry as Iterable<unknown>)]
      if (args[0] === "consent" && args[1] === "default") {
        defaultIndex = index
        signals = args[2] as Record<string, string>
      }
    })

    return { defaultIndex, gtmIndex, signals }
  })
}

/** Signals planted in the page, since CMPs read `navigator.globalPrivacyControl`, not the `Sec-GPC` header. */
async function signalGpc(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "globalPrivacyControl", {
      value: true,
      configurable: true,
    })
  })
}

test.describe("Consent — before a choice", CONSENT_TAGS, () => {
  test.skip(!config.cmp, NO_CMP)

  let cmp: ConsentAdapter

  test.beforeEach(async ({ page }) => {
    cmp = adapterFor(page)
    await openWithBanner(cmp)
  })

  test("defaults every Consent Mode signal to denied before GTM starts", async ({
    page,
  }) => {
    test.skip(!config.googleConsentMode, "googleConsentMode is off")

    const { defaultIndex, gtmIndex, signals } = await consentDefaultOrder(page)

    expect(
      defaultIndex,
      "no gtag consent default command was pushed"
    ).toBeGreaterThanOrEqual(0)
    expect(gtmIndex, "no gtm.js event in the dataLayer").toBeGreaterThanOrEqual(
      0
    )
    // A default pushed after GTM starts leaves tags firing without consent.
    expect(
      defaultIndex,
      "consent default must be pushed before GTM starts"
    ).toBeLessThan(gtmIndex)

    for (const signal of V2_SIGNALS) {
      expect(signals?.[signal], `${signal} default`).toBe("denied")
    }
  })

  test("stores no cookie outside the allowlist", async ({ page }) => {
    const unexpected = (await page.context().cookies())
      .map((c) => c.name)
      .filter((name) => !config.preConsentCookies.includes(name))

    expect(
      unexpected,
      "cookies set before consent that are not in preConsentCookies"
    ).toEqual([])
  })
})

test.describe("Consent — first layer", CONSENT_TAGS, () => {
  test.skip(!config.cmp, NO_CMP)

  let cmp: ConsentAdapter

  test.beforeEach(async ({ page }) => {
    cmp = adapterFor(page)
    await openWithBanner(cmp)
  })

  test("refuse and accept are both one click away and the same height", async () => {
    await expect(cmp.rejectButton).toBeVisible()
    await expect(cmp.acceptButton).toBeVisible()

    // Regulators object to the imbalance, not only to a missing refuse path.
    // Width is left out: it follows the length of each button's label.
    const reject = await cmp.rejectButton.boundingBox()
    const accept = await cmp.acceptButton.boundingBox()

    expect(reject && accept).toBeTruthy()
    expect(reject!.height, "refuse and accept height").toBeCloseTo(
      accept!.height,
      0
    )
  })

  test("optional categories start unticked in the customize panel", async () => {
    await cmp.openCustomize()

    for (const [name, checkbox] of Object.entries(cmp.optionalCheckboxes)) {
      await expect(checkbox, `${name} must not be pre-ticked`).not.toBeChecked()
    }

    await expect(cmp.necessaryCheckbox).toBeChecked()
  })

  test("refusing denies every optional category", async () => {
    await cmp.rejectButton.click()

    await expect(cmp.dialog).toBeHidden()
    await expectConsent(cmp, DENIED)
  })

  test("accepting grants every optional category", async () => {
    await cmp.acceptButton.click()

    await expect(cmp.dialog).toBeHidden()
    await expectConsent(cmp, GRANTED)
  })
})

test.describe("Consent — persistence", CONSENT_TAGS, () => {
  test.skip(!config.cmp, NO_CMP)

  let cmp: ConsentAdapter

  test.beforeEach(async ({ page }) => {
    cmp = adapterFor(page)
    await openWithBanner(cmp)
    await cmp.rejectButton.click()
    await expectConsent(cmp, DENIED)
    await cmp.waitForStoredChoice()
  })

  test("a refusal survives a reload", async ({ page }) => {
    await page.reload()
    await cmp.waitForStoredChoice()

    await expect(cmp.dialog).toBeHidden()
    await expectConsent(cmp, DENIED)
  })

  test("a refusal survives navigating to another page", async () => {
    const other = config.pages[1]
    test.skip(!other, "pages lists fewer than two paths")

    await cmp.open(other, OPT_IN)
    await cmp.waitForStoredChoice()

    await expect(cmp.dialog).toBeHidden()
    await expectConsent(cmp, DENIED)
  })
})

test.describe("Consent — settings link", CONSENT_TAGS, () => {
  test.skip(!config.cmp, NO_CMP)

  // The link lives in shared layout, so a few distinct templates stand in for
  // every page. One test per path, so a failure names the page.
  for (const path of config.pages) {
    test(`is on ${path}`, async ({ page }) => {
      const cmp = adapterFor(page)
      await cmp.open(path, OPT_IN)

      await expect(
        cmp.settingsLink,
        `no consent settings link on ${path}`
      ).toBeVisible()
    })
  }

  // Withdrawing has to be as easy as consenting, so the entry point must
  // survive the banner being dismissed.
  test("withdraws a given consent", async ({ page }) => {
    const cmp = adapterFor(page)
    await openWithBanner(cmp)
    await cmp.acceptButton.click()
    await expectConsent(cmp, GRANTED)

    // Reopening while the choice is still processed races the CMP's own hide.
    await cmp.waitForStoredChoice()
    await expect(cmp.dialog).toBeHidden()

    await cmp.settingsLink.click()
    await expect(cmp.dialog).toBeVisible({ timeout: 20_000 })
    await cmp.rejectButton.click()

    await expectConsent(cmp, DENIED)
  })
})

test.describe("Consent — regions", CONSENT_TAGS, () => {
  test.skip(!config.cmp, NO_CMP)
  test.skip(
    !config.regions,
    "regions is null in the config at the top of this spec"
  )

  test("an opt-in visitor gets a banner and nothing is granted", async ({
    page,
  }) => {
    const cmp = adapterFor(page)
    await cmp.open("/", { country: config.regions!.optIn })

    await expect(cmp.dialog).toBeVisible({ timeout: 20_000 })
    expect(await cmp.readConsent()).toBeNull()
  })

  // Consent is implied on arrival, so the settings link is the visitor's only
  // way to refuse. Losing it would leave them tracked with nothing looking broken.
  test("an opt-out visitor is not interrupted and is opted in", async ({
    page,
  }) => {
    const cmp = adapterFor(page)
    await cmp.open("/", { country: config.regions!.optOut })

    await expect(cmp.dialog).toBeHidden()
    await expectConsent(cmp, { statistics: true, marketing: true })
  })

  test("an opt-out visitor can opt out through the settings link and it persists", async ({
    page,
  }) => {
    const cmp = adapterFor(page)
    await cmp.open("/", { country: config.regions!.optOut })
    await expectConsent(cmp, { statistics: true, marketing: true })

    await cmp.settingsLink.click()
    await expect(cmp.dialog).toBeVisible({ timeout: 20_000 })
    await cmp.rejectButton.click()
    await cmp.waitForStoredChoice()
    await expectConsent(cmp, { statistics: false, marketing: false })

    await page.reload()
    await cmp.waitForStoredChoice()

    await expect(cmp.dialog).toBeHidden()
    await expectConsent(cmp, { statistics: false, marketing: false })
  })

  // The opt-out visitor above is opted in without the signal, so this proves
  // GPC was honoured rather than nothing being tracked at all.
  test("a GPC signal denies tracking for an opt-out visitor", async ({
    page,
  }) => {
    await signalGpc(page)

    const cmp = adapterFor(page)
    await cmp.open("/", { country: config.regions!.optOut })
    await cmp.waitForStoredChoice()

    await expect(cmp.dialog).toBeHidden()
    await expectConsent(cmp, { statistics: false, marketing: false })
  })
})
