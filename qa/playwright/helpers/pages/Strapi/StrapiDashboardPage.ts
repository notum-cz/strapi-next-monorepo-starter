import type { Locator, Page } from "@playwright/test"

import { StrapiAdminPage } from "./StrapiAdminPage"

/** The Strapi admin home (`/admin`). Strapi's own UI, so the same in every project. */
export class StrapiDashboardPage extends StrapiAdminPage {
  readonly mainNavigation: Locator
  readonly contentManagerLink: Locator
  readonly contentTypeBuilderLink: Locator
  /** What Strapi shows on a page the signed-in admin's role may not open. */
  readonly noPermissionsMessage: Locator

  constructor(page: Page, strapiUrl: string) {
    super(page, strapiUrl)
    this.mainNavigation = page.getByRole("navigation")
    this.contentManagerLink = this.mainNavigation.getByRole("link", {
      name: "Content Manager",
    })
    this.contentTypeBuilderLink = this.mainNavigation.getByRole("link", {
      name: "Content-Type Builder",
    })
    this.noPermissionsMessage = page
      .getByRole("main")
      .getByText("You don't have the permissions to access that content")
  }

  /** Opens the Content-Type Builder, the schema editor. */
  async goToContentTypeBuilder() {
    await this.open("/admin/plugins/content-type-builder")
    await this.page.getByRole("main").waitFor()
  }

  async goTo() {
    await this.open("/admin")
  }
}
