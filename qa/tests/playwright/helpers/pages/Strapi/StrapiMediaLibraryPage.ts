import type { Locator, Page } from "@playwright/test"

import { StrapiAdminPage } from "./StrapiAdminPage"

/** A file to upload, built in the test instead of read from disk. */
export type UploadFile = { name: string; mimeType: string; buffer: Buffer }

/**
 * The Strapi Media Library (Upload plugin): its assets and folders, the
 * upload, file details, move and delete flows.
 */
export class StrapiMediaLibraryPage extends StrapiAdminPage {
  private readonly main: Locator

  /** "Home (34 items)", or the open folder's name and item count. */
  readonly heading: Locator
  /** Opens New folder, File upload, … */
  readonly newButton: Locator
  /** Shown once an upload has finished, listing the uploaded files. */
  readonly uploadSuccessDialog: Locator
  /** A file's details, opened by clicking it. */
  readonly detailsDialog: Locator
  readonly altTextInput: Locator
  readonly captionInput: Locator
  readonly saveDetailsButton: Locator
  readonly moveDialog: Locator
  readonly deleteDialog: Locator

  /** Toast after saving a file's details. */
  readonly fileUpdatedNotification: Locator
  /** Toast after creating a folder. */
  readonly folderCreatedNotification: Locator
  /** Toast after moving files or folders. */
  readonly movedNotification: Locator
  /** Toast after deleting files or folders. */
  readonly deletedNotification: Locator

  constructor(page: Page, strapiUrl: string) {
    super(page, strapiUrl)
    this.main = page.getByRole("main")

    this.heading = this.main.getByRole("heading", { level: 1 })
    this.newButton = this.main.getByRole("button", {
      name: "New",
      exact: true,
    })
    this.uploadSuccessDialog = page.getByRole("dialog", {
      name: "Upload successful!",
    })
    this.detailsDialog = page.getByRole("dialog", { name: "File details" })
    this.altTextInput = this.detailsDialog.getByRole("textbox", {
      name: "Alternative text",
    })
    this.captionInput = this.detailsDialog.getByRole("textbox", {
      name: "Caption",
    })
    this.saveDetailsButton = this.detailsDialog.getByRole("button", {
      name: "Save changes",
    })
    this.moveDialog = page.getByRole("dialog", { name: "Move elements to" })
    this.deleteDialog = page.getByRole("alertdialog", { name: /^Delete / })

    this.fileUpdatedNotification = this.toast("File updated")
    this.folderCreatedNotification = this.toast("Folder has been created")
    this.movedNotification = this.toast(/ moved /)
    this.deletedNotification = this.toast(/ been deleted/)
  }

  /** An asset or folder in the open folder, by its name. */
  item(name: string): Locator {
    return this.main.getByRole("listitem").filter({
      has: this.page.getByRole("checkbox", {
        name: `Select ${name}`,
        exact: true,
      }),
    })
  }

  /**
   * Uploads `files` through New → File upload. Checking the outcome
   * (uploadSuccessDialog) is left to the test.
   */
  async upload(...files: UploadFile[]) {
    await this.newButton.click()
    const fileChooser = this.page.waitForEvent("filechooser")
    await this.page
      .getByRole("menuitem", { name: "File upload", exact: true })
      .click()
    await (await fileChooser).setFiles(files)
  }

  async closeUploadDialog() {
    await this.uploadSuccessDialog
      .getByRole("button", { name: "Close", exact: true })
      .click()
    await this.uploadSuccessDialog.waitFor({ state: "hidden" })
  }

  /** Opens the details of the asset `name`. */
  async openDetails(name: string) {
    await this.item(name).getByRole("button", { name, exact: true }).click()
    await this.detailsDialog.waitFor()
  }

  async closeDetails() {
    await this.page.keyboard.press("Escape")
    await this.detailsDialog.waitFor({ state: "hidden" })
  }

  /** Creates a folder in the open folder through New → New folder. */
  async createFolder(name: string) {
    await this.newButton.click()
    await this.page
      .getByRole("menuitem", { name: "New folder", exact: true })
      .click()

    const dialog = this.page.getByRole("dialog", { name: /^New folder in / })
    await dialog.getByRole("textbox", { name: "Folder name" }).fill(name)
    await dialog.getByRole("button", { name: "Create folder" }).click()
  }

  /** Moves the asset or folder `name` into the folder `folder`. */
  async moveToFolder(name: string, folder: string) {
    await this.item(name).getByRole("button", { name: "More actions" }).click()
    await this.page
      .getByRole("menuitem", { name: "Move to folder", exact: true })
      .click()
    await this.moveDialog.getByRole("combobox", { name: "Location" }).click()
    await this.page.getByRole("option", { name: folder, exact: true }).click()
    await this.moveDialog
      .getByRole("button", { name: "Move", exact: true })
      .click()
  }

  /** Opens the folder `name` (double click, as in a file manager). */
  async openFolder(name: string) {
    await this.item(name).getByText(name, { exact: true }).dblclick()
    await this.heading.filter({ hasText: name }).waitFor()
  }

  /** Deletes the asset or folder `name` and confirms. */
  async deleteItem(name: string) {
    await this.item(name).getByRole("button", { name: "More actions" }).click()
    // "Delete" for an asset, "Delete folder" for a folder.
    await this.page.getByRole("menuitem", { name: /^Delete/ }).click()
    await this.deleteDialog
      .getByRole("button", { name: "Confirm", exact: true })
      .click()
  }

  /** Opens the Media Library at its root and waits for its items. */
  async goTo() {
    await this.open("/admin/plugins/upload")
    await this.heading.waitFor()
  }
}
