import type { Locator, Page } from "@playwright/test"

import { StrapiAdminPage } from "./StrapiAdminPage"

/**
 * The entry editor of the Strapi Content Manager, for collection and single
 * types alike: save, toasts, validation errors and repeatable components.
 * StrapiCollectionPage and StrapiSingleTypePage build on it. Without a locale
 * in the URL, Strapi opens the default one.
 */
export abstract class StrapiEditorPage extends StrapiAdminPage {
  /**
   * A field the editor always shows, waited for once it opens: Strapi renders
   * the fields only after the entry has loaded.
   */
  protected abstract readonly editorField: Locator

  readonly heading: Locator
  readonly saveButton: Locator
  readonly confirmDialog: Locator
  /** Shown when saving or publishing an entry whose fields don't validate. */
  readonly validationErrorAlert: Locator
  /** The errors under required fields left empty, one per field. */
  readonly requiredFieldErrors: Locator
  /** Toast after saving. */
  readonly savedNotification: Locator

  constructor(page: Page, strapiUrl: string) {
    super(page, strapiUrl)

    const main = page.getByRole("main")
    this.heading = main.getByRole("heading", { level: 1 })
    this.saveButton = main.getByRole("button", { name: "Save", exact: true })
    this.confirmDialog = page.getByRole("alertdialog", { name: "Confirmation" })
    this.validationErrorAlert = page.getByText(
      "There are validation errors in your document"
    )
    this.requiredFieldErrors = main.getByText("This value is required.")
    this.savedNotification = this.toast("Saved document")
  }

  /**
   * The label of a repeatable component field, which reads "<name> (<count>)".
   * Not scoped to `main`: componentField() uses it inside `has`, which looks
   * for it within each candidate element.
   */
  private componentFieldLabel(name: string): Locator {
    return this.page.locator("label", {
      hasText: new RegExp(String.raw`^${RegExp.escape(name)}\b`),
    })
  }

  /** Opens `path` (or a full URL) in the admin and waits for the editor's fields. */
  protected async openEditor(path: string) {
    await this.open(path)
    await this.editorField.waitFor()
  }

  /** Deletes the entry or component whose heading (level 3) is `heading`. */
  protected async deleteByHeading(heading: Locator) {
    await heading.getByRole("button", { name: /^Delete/ }).click()
  }

  /**
   * Moves the entry or component whose heading (level 3) is `heading` one
   * place down, with the keyboard on its Drag button (pick up, move, drop).
   */
  protected async moveDownByHeading(heading: Locator) {
    await heading.getByRole("button", { name: /^Drag/ }).focus()
    await this.page.keyboard.press("Space")
    await this.page.keyboard.press("ArrowDown")
    await this.page.keyboard.press("Space")
  }

  /**
   * A repeatable component field, by its attribute name (`links`, …): its
   * label, its entries and its "Add an entry" button. Strapi doesn't name the
   * field's container, so this is the innermost element holding both the
   * label and the button.
   */
  componentField(name: string): Locator {
    return this.page
      .getByRole("main")
      .locator("div")
      .filter({ has: this.componentFieldLabel(name) })
      .filter({
        has: this.page.getByRole("button", { name: "Add an entry" }),
      })
      .last()
  }

  /**
   * Labels of the entries of a repeatable component field, in order: each
   * entry's expand/collapse button, named after its main field (empty when
   * that is).
   */
  componentEntryLabels(name: string): Locator {
    return this.componentField(name)
      .getByRole("heading", { level: 3 })
      .locator(":scope > button")
  }

  /**
   * Reads the entry labels of a repeatable component field (see
   * componentEntryLabels) once Strapi has rendered them all. The field's label
   * counts the entries ("links (3)") as soon as the entry loads, but the
   * entries themselves render a moment later, so reading them right away can
   * come back short or empty.
   */
  async readComponentEntryLabels(name: string): Promise<string[]> {
    const labelText = (await this.componentFieldLabel(name).textContent()) ?? ""
    const count = Number(/\((\d+)\)/.exec(labelText)?.[1] ?? 0)
    const labels = this.componentEntryLabels(name)

    if (count > 0) await labels.nth(count - 1).waitFor()

    return labels.allTextContents()
  }

  /**
   * Adds an entry to a repeatable component field and returns its fields,
   * which Strapi shows expanded.
   */
  async addComponentEntry(name: string): Promise<Locator> {
    const field = this.componentField(name)
    const headings = field.getByRole("heading", { level: 3 })
    const countBefore = await headings.count()

    await field.getByRole("button", { name: "Add an entry" }).click()
    await headings.nth(countBefore).waitFor()

    return field.getByRole("region").last()
  }

  /** Removes the `index`-th entry of a repeatable component field. */
  async deleteComponentEntry(name: string, index: number) {
    await this.deleteByHeading(
      this.componentField(name).getByRole("heading", { level: 3 }).nth(index)
    )
  }

  /** Moves the `index`-th entry of a repeatable component field one place down. */
  async moveComponentEntryDown(name: string, index: number) {
    await this.moveDownByHeading(
      this.componentField(name).getByRole("heading", { level: 3 }).nth(index)
    )
  }

  /**
   * An asset picked in a media field, by its file name: its Remove button,
   * which Strapi labels "Remove <file name>".
   */
  mediaAsset(fileName: string): Locator {
    return this.page
      .getByRole("main")
      .getByRole("button", { name: `Remove ${fileName}`, exact: true })
  }

  /**
   * Picks an asset from the Media Library for a media field, through its
   * "Add asset" button and "Browse library": the first asset the field doesn't
   * have yet, so no file is named. Returns its file name.
   */
  async pickLibraryAsset(addAssetButton: Locator): Promise<string> {
    await addAssetButton.click()
    await this.page.getByRole("menuitem", { name: "Browse library" }).click()

    const dialog = this.page.getByRole("dialog", { name: /^Add asset for / })
    const asset = dialog
      .getByRole("listitem")
      .filter({ has: this.page.getByRole("checkbox", { checked: false }) })
      .first()
    // Each asset is a checkbox plus a button named after the file.
    const fileName =
      (await asset.getByRole("button").first().textContent()) ?? ""

    await asset.getByRole("checkbox").check()
    await dialog.getByRole("button", { name: "Confirm", exact: true }).click()
    await dialog.waitFor({ state: "hidden" })

    return fileName.trim()
  }

  /** Reloads the editor and waits for its fields. */
  async reload() {
    await this.page.reload({ waitUntil: "domcontentloaded" })
    await this.editorField.waitFor()
  }
}
