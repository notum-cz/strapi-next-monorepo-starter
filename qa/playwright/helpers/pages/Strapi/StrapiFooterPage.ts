import type { Locator, Page } from "@playwright/test"

import { StrapiSingleTypePage } from "./StrapiSingleTypePage"

/** Repeatable component fields of the Footer. */
export const FOOTER_FIELDS = {
  sections: "sections",
  links: "links",
} as const

/**
 * The Footer single type in the Strapi Content Manager: the `copyRight` text,
 * and the `sections` and `links` repeatable components, handled with the
 * `*ComponentEntry*` methods and FOOTER_FIELDS.
 */
export class StrapiFooterPage extends StrapiSingleTypePage {
  protected readonly editorField: Locator

  readonly copyRightInput: Locator
  /** Titles of the footer sections, in order. */
  readonly sectionLabels: Locator
  /** Labels of the footer links, in order. */
  readonly linkLabels: Locator

  constructor(page: Page, strapiUrl: string) {
    super(page, strapiUrl, "api::footer.footer")

    this.copyRightInput = page
      .getByRole("main")
      .getByRole("textbox", { name: "copyRight", exact: true })
    this.editorField = this.copyRightInput
    this.sectionLabels = this.componentEntryLabels(FOOTER_FIELDS.sections)
    this.linkLabels = this.componentEntryLabels(FOOTER_FIELDS.links)
  }
}
