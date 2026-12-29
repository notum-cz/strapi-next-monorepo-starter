import type { Locator, Page } from "@playwright/test"

/** The optional categories a visitor can grant or refuse. Necessary is always on. */
export type ConsentState = {
  preferences: boolean
  statistics: boolean
  marketing: boolean
}

/**
 * Everything the consent suite needs from a consent management platform.
 * One implementation per CMP (Cookiebot, OneTrust, a custom banner, …), so the
 * rules in `e2e/smoke/consent.spec.ts` stay the same across projects.
 */
export interface ConsentAdapter {
  /** The first layer of the banner. */
  readonly dialog: Locator
  readonly acceptButton: Locator
  readonly rejectButton: Locator
  readonly necessaryCheckbox: Locator
  /** Checkboxes of the optional categories in the customize panel, keyed by a readable name. */
  readonly optionalCheckboxes: Record<string, Locator>
  /** The persistent link that reopens the consent settings, usually in the footer. */
  readonly settingsLink: Locator

  /**
   * Loads `path` and waits until the CMP is ready, without expecting a banner,
   * because the opt-out regime never shows one. `country` forces the region the
   * CMP would otherwise resolve from the request IP. Only passed when
   * `regions` is set in the consent config. Can be called again on the same
   * page to navigate elsewhere.
   */
  open: (path: string, options?: { country?: string }) => Promise<void>

  /** Opens the panel with the per-category checkboxes. */
  openCustomize: () => Promise<void>

  /** The stored choice, or `null` before the visitor has made one. */
  readConsent: () => Promise<ConsentState | null>

  /**
   * Waits until the CMP has finished processing the visitor's choice, so a
   * reload, a navigation or reopening the banner does not race it.
   */
  waitForStoredChoice: () => Promise<void>
}

export type ConsentConfig = {
  /** Builds the adapter for the project's CMP. `null` skips the whole suite. */
  cmp: ((page: Page) => ConsentAdapter) | null

  /**
   * Whether the site pushes a Google Consent Mode v2 `default` before GTM.
   * Turn off for a site without Google tags.
   */
  googleConsentMode: boolean

  /**
   * Cookies allowed before the visitor has made a choice. Keep it written by
   * hand: scoring against the CMP's own cookie declaration would pass a
   * tracker that is misclassified as necessary.
   */
  preConsentCookies: string[]

  /**
   * Pages that must carry the settings link. The second one is also the
   * target of the "survives navigation" test, which is skipped with fewer than
   * two pages.
   */
  pages: string[]

  /**
   * Countries for the regional tests, or `null` to skip them. `optOut` must
   * fall into the CMP's opt-out regime (CCPA), `optIn` into the opt-in one
   * (GDPR).
   */
  regions: { optIn: string; optOut: string } | null
}
