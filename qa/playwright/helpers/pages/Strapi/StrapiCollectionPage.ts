import type { Locator, Page } from "@playwright/test"

import { StrapiEditorPage } from "./StrapiEditorPage"

/**
 * A collection type in the Strapi Content Manager: its entry list, and in the
 * editor what every collection shares (publish, unpublish, discard, delete,
 * the status and their toasts) on top of StrapiEditorPage. A subclass per
 * collection adds its own fields.
 */
export abstract class StrapiCollectionPage extends StrapiEditorPage {
  private readonly collectionPath: string
  /** "N entries found" above the list, shown once the list has loaded. */
  private readonly entriesCount: Locator

  readonly createEntryLink: Locator
  readonly entriesGrid: Locator

  readonly publishButton: Locator
  /** Opens Unpublish, Discard changes, … */
  readonly moreDocumentActionsButton: Locator
  /** The header menu with Delete entry, Configure the view, … */
  readonly moreEntryActionsButton: Locator
  /** The entry's status in the header: Draft, Published or Modified. */
  readonly documentStatus: Locator
  /** The editor's locale switcher (localized collections only). */
  readonly localesCombobox: Locator
  /** "Fill in from another locale" in the editor header. */
  readonly fillFromLocaleButton: Locator

  /** Toast after publishing. */
  readonly publishedNotification: Locator
  /** Toast after unpublishing. */
  readonly unpublishedNotification: Locator
  /** Toast after deleting. */
  readonly deletedNotification: Locator
  /** Toast after discarding changes. */
  readonly discardedNotification: Locator

  /** `uid` is the collection's, such as `api::page.page`. */
  constructor(page: Page, strapiUrl: string, uid: string) {
    super(page, strapiUrl)
    this.collectionPath = `/admin/content-manager/collection-types/${uid}`

    const main = page.getByRole("main")
    this.createEntryLink = main.getByRole("link", { name: "Create new entry" })
    this.entriesGrid = main.getByRole("grid")
    this.entriesCount = main.getByText(/^\d+ entr(y|ies) found$/)

    this.publishButton = main.getByRole("button", {
      name: "Publish",
      exact: true,
    })
    this.moreDocumentActionsButton = main.getByRole("button", {
      name: "More document actions",
    })
    // Components in a dynamic zone have "More actions" buttons too; the
    // header's comes first.
    this.moreEntryActionsButton = main
      .getByRole("button", { name: "More actions", exact: true })
      .first()
    this.documentStatus = main.getByRole("status").first()
    this.localesCombobox = main.getByRole("combobox", { name: "Locales" })
    this.fillFromLocaleButton = main.getByRole("button", {
      name: "Fill in from another locale",
    })

    this.publishedNotification = this.toast("Published document")
    this.unpublishedNotification = this.toast("Unpublished document")
    this.deletedNotification = this.toast("Deleted document")
    this.discardedNotification = this.toast("Changes discarded")
  }

  /**
   * A row of the entry list with a cell that reads exactly `text` (a title,
   * slug, …), so "about" doesn't also match "about-us".
   */
  entryRow(text: string): Locator {
    return this.entriesGrid.getByRole("row").filter({
      has: this.page.getByRole("gridcell", { name: text, exact: true }),
    })
  }

  /**
   * The URL of the entry open in the editor, for openEntryUrl(): it holds the
   * document id (and locale), so it finds the entry again even when its title
   * or slug isn't unique or has changed.
   */
  entryUrl(): string {
    return this.page.url()
  }

  /** Opens the editor at a URL from entryUrl(). */
  async openEntryUrl(url: string) {
    await this.openEditor(url)
  }

  /**
   * Switches the open entry to a locale it doesn't have yet: the first
   * "Create <locale> locale" the locale switcher offers, so no locale is
   * named. Returns the locale's name, such as "Czech (cs)".
   */
  async createLocale(): Promise<string> {
    await this.localesCombobox.click()

    const option = this.page
      .getByRole("option", { name: /^Create .+ locale$/ })
      .first()
    const name = ((await option.textContent()) ?? "")
      .replace(/^Create /, "")
      .replace(/ locale$/, "")
      .trim()

    await option.click()
    await this.localesCombobox.filter({ hasText: name }).waitFor()

    return name
  }

  /**
   * Switches the open entry to an existing locale, by the name the switcher
   * shows (such as "English (en)").
   */
  async switchLocale(name: string) {
    await this.localesCombobox.click()
    await this.page
      .getByRole("option", { name: new RegExp(`^${RegExp.escape(name)}`) })
      .click()
    await this.localesCombobox.filter({ hasText: name }).waitFor()
    await this.editorField.waitFor()
  }

  /**
   * Fills the open locale with the content of another one, through "Fill in
   * from another locale": the first locale offered.
   */
  async fillFromAnotherLocale() {
    await this.fillFromLocaleButton.click()
    await this.confirmDialog.getByRole("combobox", { name: "Locale" }).click()
    await this.page.getByRole("option").first().click()
    await this.confirmDialog
      .getByRole("button", { name: "Yes, fill in", exact: true })
      .click()
    await this.confirmDialog.waitFor({ state: "hidden" })
  }

  /**
   * Unpublishes through More document actions. Strapi asks how to treat the
   * draft only when it has unsaved changes; that keeps the last draft.
   */
  async unpublish() {
    await this.moreDocumentActionsButton.click()
    await this.page
      .getByRole("menuitem", { name: "Unpublish", exact: true })
      .click()
    await this.unpublishedNotification.or(this.confirmDialog).first().waitFor()
    if (await this.confirmDialog.isVisible()) {
      await this.confirmDialog.getByRole("button", { name: "Confirm" }).click()
    }
  }

  /** Discards the draft's changes since the last publish and confirms. */
  async discardChanges() {
    await this.moreDocumentActionsButton.click()
    await this.page
      .getByRole("menuitem", { name: "Discard changes", exact: true })
      .click()
    await this.confirmDialog.getByRole("button", { name: "Confirm" }).click()
  }

  /**
   * Deletes the entry and confirms: "Delete entry" in a collection without
   * locales, "Delete entry (all locales)" in a localized one.
   */
  async deleteEntry() {
    await this.moreEntryActionsButton.click()
    await this.page
      .getByRole("menuitem", { name: /^Delete entry( \(all locales\))?$/ })
      .click()
    await this.confirmDialog.getByRole("button", { name: "Confirm" }).click()
  }

  /**
   * Opens the entry list and waits for it to load, so a check that an entry
   * is gone doesn't pass before the list is there. Works with an empty list.
   */
  async goTo() {
    await this.open(this.collectionPath)
    await this.entriesCount.waitFor()
  }

  /** Opens the editor of a new entry. */
  async goToCreate() {
    await this.openEditor(`${this.collectionPath}/create`)
  }
}
