import type { Locator, Page } from "@playwright/test"

import { StrapiCollectionPage } from "./StrapiCollectionPage"

/**
 * The Redirect collection in the Strapi Content Manager: its `source` and
 * `destination` fields. What every collection shares (save, publish, delete,
 * …) is in StrapiCollectionPage.
 */
export class StrapiRedirectsPage extends StrapiCollectionPage {
  protected readonly editorField: Locator

  readonly sourceInput: Locator
  readonly destinationInput: Locator

  constructor(page: Page, strapiUrl: string) {
    super(page, strapiUrl, "api::redirect.redirect")

    const main = page.getByRole("main")
    this.sourceInput = main.getByRole("textbox", {
      name: "source",
      exact: true,
    })
    this.destinationInput = main.getByRole("textbox", {
      name: "destination",
      exact: true,
    })
    this.editorField = this.sourceInput
  }

  /**
   * The list row of a redirect whose source and destination end with the
   * given paths: Strapi prefixes them with the locale (`/en/…`) when the
   * hierarchy creates them.
   */
  redirectRow(sourcePath: string, destinationPath: string): Locator {
    const endsWith = (path: string) =>
      this.page.getByRole("gridcell", {
        name: new RegExp(`${RegExp.escape(path)}$`),
      })

    return this.entriesGrid
      .getByRole("row")
      .filter({ has: endsWith(sourcePath) })
      .filter({ has: endsWith(destinationPath) })
  }
}
