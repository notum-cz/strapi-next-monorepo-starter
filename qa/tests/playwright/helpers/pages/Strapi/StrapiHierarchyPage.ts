import type { Locator, Page } from "@playwright/test"

import { StrapiSingleTypePage } from "./StrapiSingleTypePage"

/**
 * The Hierarchy single type: the starter's own panel (Page hierarchy) that
 * lists the pending fullPath changes of published pages and applies them,
 * creating a redirect from each old path.
 */
export class StrapiHierarchyPage extends StrapiSingleTypePage {
  protected readonly editorField: Locator

  /** "Pending N full path changes", or "All full paths are up to date." */
  readonly status: Locator
  readonly updateButton: Locator
  /** The confirmation listing every pending change. */
  readonly recalculationDialog: Locator
  readonly applyButton: Locator
  /** Toast after applying the changes. */
  readonly recalculatedNotification: Locator

  constructor(page: Page, strapiUrl: string) {
    super(page, strapiUrl, "api::hierarchy.hierarchy")

    const panel = page.getByRole("complementary")
    this.status = panel.getByText(/^(Pending \d+ full path|All full paths)/)
    this.updateButton = panel.getByRole("button", {
      name: "Update hierarchy",
      exact: true,
    })
    // The panel renders once the pending changes have loaded.
    this.editorField = this.updateButton
    this.recalculationDialog = page.getByRole("dialog", {
      name: "Hierarchy recalculation",
    })
    this.applyButton = this.recalculationDialog.getByRole("button", {
      name: "Apply all changes",
      exact: true,
    })
    this.recalculatedNotification = this.toast(
      "All fullPaths were recalculated"
    )
  }

  /**
   * A change in recalculationDialog: "Fullpath: <from> → <to>" (or the
   * redirect line, "Redirect: <from> → <to>", with `line` "Redirect").
   */
  pendingChange(from: string, to: string, line = "Fullpath"): Locator {
    const pattern = String.raw`${line}: ${RegExp.escape(from)}\s*→\s*${RegExp.escape(to)}$`

    return this.recalculationDialog.getByText(new RegExp(pattern))
  }

  async openRecalculation() {
    await this.updateButton.click()
    await this.recalculationDialog.waitFor()
  }
}
