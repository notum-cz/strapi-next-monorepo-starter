import type { Locator, Page } from "@playwright/test"

/**
 * Base of every Strapi admin page object: the page, the Strapi origin
 * (`STRAPI_URL`, which differs from the app's `BASE_URL`) and what every admin
 * screen shares. Strapi's own UI, so the same in every project.
 */
export abstract class StrapiAdminPage {
  protected readonly page: Page
  protected readonly strapiUrl: string

  constructor(page: Page, strapiUrl: string) {
    this.page = page
    this.strapiUrl = strapiUrl
  }

  /** Opens `path` (or a full URL) on the Strapi origin. */
  protected async open(path: string) {
    return this.page.goto(new URL(path, this.strapiUrl).href, {
      waitUntil: "domcontentloaded",
    })
  }

  /** A toast (notification) containing `text`. */
  protected toast(text: string | RegExp): Locator {
    return this.page.getByRole("status").filter({ hasText: text })
  }
}
