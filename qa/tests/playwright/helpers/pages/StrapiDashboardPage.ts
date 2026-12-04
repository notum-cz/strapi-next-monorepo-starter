import type { Locator, Page } from "@playwright/test"

/** The Strapi admin home (`/admin`). Strapi's own UI, so the same in every project. */
export class StrapiDashboardPage {
  private readonly page: Page
  private readonly strapiUrl: string

  readonly mainNavigation: Locator
  readonly contentManagerLink: Locator

  constructor(page: Page, strapiUrl: string) {
    this.page = page
    this.strapiUrl = strapiUrl
    this.mainNavigation = page.getByRole("navigation")
    this.contentManagerLink = this.mainNavigation.getByRole("link", {
      name: "Content Manager",
    })
  }

  async goTo() {
    await this.page.goto(new URL("/admin", this.strapiUrl).href, {
      waitUntil: "domcontentloaded",
    })
  }
}
