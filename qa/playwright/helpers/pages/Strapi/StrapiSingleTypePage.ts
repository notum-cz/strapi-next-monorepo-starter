import type { Page } from "@playwright/test"

import { StrapiEditorPage } from "./StrapiEditorPage"

/**
 * A single type in the Strapi Content Manager: one entry, edited in place. A
 * subclass per single type adds its own fields. Navbar and Footer have no
 * draft & publish, so Save is all there is.
 */
export abstract class StrapiSingleTypePage extends StrapiEditorPage {
  private readonly editorPath: string

  /** `uid` is the single type's, such as `api::navbar.navbar`. */
  constructor(page: Page, strapiUrl: string, uid: string) {
    super(page, strapiUrl)
    this.editorPath = `/admin/content-manager/single-types/${uid}`
  }

  async goTo() {
    await this.openEditor(this.editorPath)
  }
}
