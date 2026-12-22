import type { Locator, Page } from "@playwright/test"

import type { ConsentAdapter, ConsentState } from "./types"

const CMP_TIMEOUT = 20_000

const CONSENT_COOKIE = "CookieConsent"

/** Parses Cookiebot's `CookieConsent` cookie into the optional categories. */
export function parseCookiebotCookie(raw: string): ConsentState {
  const decoded = decodeURIComponent(raw)

  // `-1`: the visitor's region requires no consent, so Cookiebot treats every
  // category as accepted.
  if (decoded === "-1") {
    return { preferences: true, statistics: true, marketing: true }
  }

  const flag = (key: string) =>
    new RegExp(`${key}:(true|false)`).exec(decoded)?.[1] === "true"

  return {
    preferences: flag("preferences"),
    statistics: flag("statistics"),
    marketing: flag("marketing"),
  }
}

/**
 * Selectors a custom Cookiebot banner template may rename. The defaults match
 * Cookiebot's stock templates; check them against the live banner when turning
 * the suite on.
 */
export type CookiebotSelectors = {
  dialog: string
  acceptButton: string
  rejectButton: string
  customizeButton: string
  /** The site's link that reopens the banner. Not part of the banner itself. */
  settingsLink: string
}

const DEFAULT_SELECTORS: CookiebotSelectors = {
  dialog: "#CybotCookiebotDialog",
  // "Allow all" in the current stock banner, "Accept" in older and custom
  // templates. Only the visible one is used.
  acceptButton:
    "#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll, #CybotCookiebotDialogBodyButtonAccept",
  rejectButton: "#CybotCookiebotDialogBodyButtonDecline",
  customizeButton: "#CybotCookiebotDialogBodyLevelButtonCustomize",
  // Cookiebot's documented renew link calls `Cookiebot.renew()`.
  settingsLink: "[data-testid='consent-settings'], a[href*='Cookiebot.renew']",
}

/** Consent adapter for Cookiebot, loaded directly or through GTM. */
export class CookiebotAdapter implements ConsentAdapter {
  private readonly page: Page
  private eventsRecorded = false

  readonly dialog: Locator
  readonly acceptButton: Locator
  readonly rejectButton: Locator
  readonly customizeButton: Locator
  readonly necessaryCheckbox: Locator
  readonly optionalCheckboxes: Record<string, Locator>
  readonly settingsLink: Locator

  constructor(page: Page, selectors: Partial<CookiebotSelectors> = {}) {
    const {
      dialog,
      acceptButton,
      rejectButton,
      customizeButton,
      settingsLink,
    } = {
      ...DEFAULT_SELECTORS,
      ...selectors,
    }

    this.page = page
    this.dialog = page.locator(dialog)
    this.acceptButton = page
      .locator(acceptButton)
      .filter({ visible: true })
      .first()
    this.rejectButton = page.locator(rejectButton)
    this.customizeButton = page.locator(customizeButton)
    this.necessaryCheckbox = page.locator(
      "#CybotCookiebotDialogBodyLevelButtonNecessary"
    )
    this.optionalCheckboxes = {
      Preferences: page.locator(
        "#CybotCookiebotDialogBodyLevelButtonPreferences"
      ),
      Statistics: page.locator(
        "#CybotCookiebotDialogBodyLevelButtonStatistics"
      ),
      Marketing: page.locator("#CybotCookiebotDialogBodyLevelButtonMarketing"),
    }
    this.settingsLink = page.locator(settingsLink).first()
  }

  /** Loads `path` and waits for Cookiebot's per-visitor config. */
  async open(path: string, options: { country?: string } = {}) {
    // Timestamps read by `waitForStoredChoice`. Installed before the first
    // navigation so the first events are not missed. An init script runs on
    // every later navigation too, so it is added once per adapter.
    if (!this.eventsRecorded) {
      this.eventsRecorded = true
      await this.page.addInitScript(() => {
        window.addEventListener("CookiebotOnDialogDisplay", () => {
          document.documentElement.dataset.consentDialogDisplayedAt = String(
            performance.now()
          )
        })
        window.addEventListener("CookiebotOnLoad", () => {
          document.documentElement.dataset.consentLoadedAt = String(
            performance.now()
          )
        })
      })
    }

    // `uc_cmp_country` overrides the country Cookiebot resolves from the
    // request IP, so every regime is testable from anywhere, CI included.
    const url = new URL(path, "http://placeholder")
    if (options.country) {
      url.searchParams.set("uc_cmp_country", options.country)
    }
    await this.page.goto(`${url.pathname}${url.search}`)

    try {
      await this.page.waitForFunction(() => "Cookiebot" in window, undefined, {
        timeout: CMP_TIMEOUT,
      })
    } catch {
      throw new Error(
        "window.Cookiebot never appeared. Is the Cookiebot script (or its GTM tag) on the page, and is the host registered in the Cookiebot domain group?"
      )
    }

    // A returning visitor's regime is settled by the stored choice, and
    // `waitForStoredChoice` covers the rest.
    if (await this.readConsent()) return

    // `window.Cookiebot` exists as soon as uc.js runs, but the regional
    // behaviour arrives in a second request. `CookieConsentDialog` is created by
    // that config and nothing else, so it marks the point the regime is known.
    await this.page.waitForFunction(
      () => "CookieConsentDialog" in window,
      undefined,
      { timeout: CMP_TIMEOUT }
    )
  }

  async openCustomize() {
    await this.customizeButton.click()
  }

  async readConsent(): Promise<ConsentState | null> {
    const cookies = await this.page.context().cookies()
    const raw = cookies.find((c) => c.name === CONSENT_COOKIE)?.value

    return raw ? parseCookiebotCookie(raw) : null
  }

  /**
   * Waits for a `CookiebotOnLoad` newer than the last dialog display.
   *
   * `hasResponse` flips the moment a button is clicked, while the consent is
   * still being logged. Reopening the dialog in that window gets it torn down
   * by the tail of the previous choice.
   */
  async waitForStoredChoice() {
    await this.page.waitForFunction(
      () => {
        const { Cookiebot } = window as unknown as {
          Cookiebot?: { hasResponse?: boolean }
        }
        const { consentDialogDisplayedAt = "0", consentLoadedAt = "0" } =
          document.documentElement.dataset

        return (
          Cookiebot?.hasResponse === true &&
          Number(consentLoadedAt) > Number(consentDialogDisplayedAt)
        )
      },
      undefined,
      { timeout: CMP_TIMEOUT }
    )
  }
}
