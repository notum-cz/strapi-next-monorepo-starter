import type { Locator, Page } from "@playwright/test"

// Locators are structural, not copy-based, so the spec works on any project
// built from the starter, whatever its 404 page says.
export class NotFoundPage {
  private readonly page: Page

  readonly heading: Locator
  readonly homeLink: Locator
  readonly header: Locator

  constructor(page: Page) {
    this.page = page
    this.heading = page.getByRole("heading").first()
    // A link back to the home page (logo, CTA, …).
    this.homeLink = page.locator('a[href="/"]').first()
    this.header = page.getByRole("banner")
  }

  /** Visits a URL that does not exist; a timestamp keeps it out of any cache. */
  async goTo(prefix = "") {
    const response = await this.page.goto(`${prefix}/not-found-${Date.now()}`, {
      waitUntil: "domcontentloaded",
    })
    await this.page.waitForLoadState("networkidle")

    return response
  }
}
