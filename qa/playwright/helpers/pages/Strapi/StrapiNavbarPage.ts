import type { Locator, Page } from "@playwright/test"

import { StrapiSingleTypePage } from "./StrapiSingleTypePage"

/** Repeatable component fields of the Navbar. */
export const NAVBAR_FIELDS = {
  items: "navbarItems",
  primaryButtons: "primaryButtons",
} as const

/**
 * The Navbar single type in the Strapi Content Manager. Its `navbarItems` and
 * `primaryButtons` are repeatable components, handled with the
 * `*ComponentEntry*` methods and NAVBAR_FIELDS.
 */
export class StrapiNavbarPage extends StrapiSingleTypePage {
  protected readonly editorField: Locator

  /** Labels of the navbar items, in order. */
  readonly itemLabels: Locator
  /** Labels of the primary buttons, in order. */
  readonly primaryButtonLabels: Locator
  /** "Add asset" of the logo's `media` field, the editor's first media field. */
  readonly logoAddAssetButton: Locator

  constructor(page: Page, strapiUrl: string) {
    super(page, strapiUrl, "api::navbar.navbar")

    this.editorField = this.componentField(NAVBAR_FIELDS.items)
    this.itemLabels = this.componentEntryLabels(NAVBAR_FIELDS.items)
    this.primaryButtonLabels = this.componentEntryLabels(
      NAVBAR_FIELDS.primaryButtons
    )
    this.logoAddAssetButton = page
      .getByRole("main")
      .getByRole("button", { name: "Add asset", exact: true })
      .first()
  }

  /**
   * Adds a primary button labelled `label` that links to a page: the first
   * one the `page` relation offers, so no page is named.
   */
  async addPrimaryButton(label: string) {
    const button = await this.addComponentEntry(NAVBAR_FIELDS.primaryButtons)

    await button
      .getByRole("textbox", { name: "label", exact: true })
      .fill(label)
    await button.getByRole("combobox", { name: /^page\b/ }).click()
    // While the relations load, the list holds only "Create a relation" (it
    // stays last afterwards); a page's option carries its status.
    await this.page
      .getByRole("option")
      .filter({ has: this.page.getByRole("status") })
      .first()
      .click()
  }
}
