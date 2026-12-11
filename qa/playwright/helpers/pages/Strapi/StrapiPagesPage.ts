import type { Locator, Page } from "@playwright/test"

import { StrapiCollectionPage } from "./StrapiCollectionPage"

/**
 * How the admin labels a dynamic-zone component: its display name, followed by
 * ` - <value>` once its main field (such as `title`) has one.
 */
export function componentLabel(displayName: string): RegExp {
  return new RegExp(`^${RegExp.escape(displayName)}( - .*)?$`)
}

/**
 * The Page collection in the Strapi Content Manager: its fields, the `content`
 * dynamic zone, the `parent` relation and the `seo` component. What every
 * collection shares (save, publish, delete, …) is in StrapiCollectionPage.
 */
export class StrapiPagesPage extends StrapiCollectionPage {
  /** Headings of the components in the `content` dynamic zone, in order. */
  private readonly contentComponentHeadings: Locator

  protected readonly editorField: Locator

  readonly titleInput: Locator
  readonly slugInput: Locator
  /** Read-only: the system sets it, through Update hierarchy once published. */
  readonly fullPathInput: Locator
  /** "Add a component to content": opens the component picker of the `content` dynamic zone. */
  readonly addComponentButton: Locator
  /**
   * Labels of the components in the `content` dynamic zone, in order: the
   * expand/collapse button in each component's heading. Match them with
   * componentLabel().
   */
  readonly contentComponentNames: Locator
  /** The `parent` relation's search box. */
  readonly parentCombobox: Locator
  /** "No entry yet. Click to add one." of the `seo` component, the editor's last field. */
  readonly addSeoButton: Locator
  readonly metaTitleInput: Locator
  readonly metaDescriptionInput: Locator
  /**
   * The `seo` field at the end of the editor: its add button, or its first
   * field once the page has SEO.
   */
  readonly seoField: Locator
  /**
   * "Copy existing <component>": opened by "Use existing content…" when
   * adding a component, to copy one from another entry.
   */
  readonly copyExistingDialog: Locator
  /**
   * Entries in copyExistingDialog that have the component to copy ("/ 1
   * item"); the others are disabled.
   */
  readonly copyExistingEntries: Locator
  /** The document body, which a modal blocks (`pointer-events: none`) while open. */
  readonly documentBody: Locator

  constructor(page: Page, strapiUrl: string) {
    super(page, strapiUrl, "api::page.page")

    const main = page.getByRole("main")
    // A component in the dynamic zone can have its own "title" field; the
    // page's own fields come first.
    this.titleInput = main
      .getByRole("textbox", { name: "title", exact: true })
      .first()
    this.slugInput = main
      .getByRole("textbox", { name: "slug", exact: true })
      .first()
    this.fullPathInput = main
      .getByRole("textbox", { name: "fullPath", exact: true })
      .first()
    this.editorField = this.titleInput
    this.addComponentButton = main.getByRole("button", {
      name: "Add a component to content",
    })
    this.contentComponentHeadings = main
      .getByRole("listitem")
      .getByRole("heading", { level: 3 })
    // The label button is the heading's own child; Delete, Drag and More
    // actions sit in a group next to it (and More actions has an expanded
    // state too, so filtering by that would not tell them apart).
    this.contentComponentNames =
      this.contentComponentHeadings.locator(":scope > button")
    // Labelled "parent (1)" once it has a value.
    this.parentCombobox = main.getByRole("combobox", { name: /^parent\b/ })
    this.addSeoButton = main
      .getByRole("button", { name: "No entry yet. Click to add one." })
      .last()
    this.metaTitleInput = main.getByRole("textbox", {
      name: "metaTitle",
      exact: true,
    })
    this.metaDescriptionInput = main.getByRole("textbox", {
      name: "metaDescription",
      exact: true,
    })
    this.seoField = this.addSeoButton.or(this.metaTitleInput).first()
    this.copyExistingDialog = page.getByRole("dialog", {
      name: /^Copy existing /,
    })
    this.documentBody = page.locator("body")
    this.copyExistingEntries = this.copyExistingDialog.getByRole("button", {
      name: / items?$/,
    })
  }

  /**
   * Some setups (a plugin here) ask whether a new component starts empty or
   * copies content from another entry; others add it right away. Picks the
   * empty one when asked, once either the menu or `added` shows up.
   */
  private async pickEmptyIfAsked(added: Locator) {
    const empty = this.page.getByRole("menuitem", {
      name: /^Empty (component|entry)/,
    })
    await empty.or(added).first().waitFor()
    if (await empty.isVisible()) await empty.click()
  }

  /**
   * Opens the component picker of the `content` dynamic zone and picks a
   * component: the category (`Sections`, `Utilities`, …) is expanded when it
   * isn't, then the component is picked by its display name.
   */
  private async pickComponent(category: string, displayName: string) {
    const main = this.page.getByRole("main")

    await this.addComponentButton.click()

    const categoryButton = main
      .getByRole("heading", { level: 3, name: category, exact: true })
      .getByRole("button")
    if ((await categoryButton.getAttribute("aria-expanded")) !== "true") {
      await categoryButton.click()
    }
    await main
      .getByRole("region", { name: category, exact: true })
      .getByRole("button", { name: displayName, exact: true })
      .click()
  }

  /** The selected parent page, shown under the `parent` search box. */
  selectedParent(title: string): Locator {
    return this.page
      .getByRole("main")
      .getByRole("listitem")
      .filter({
        has: this.page.getByRole("button", { name: title, exact: true }),
      })
  }

  /**
   * Rows of the entry list that can be acted on freely: every entry but the
   * homepage (full path `/`). Nothing is named, so this works with any seed.
   */
  listedEntries(): Locator {
    return this.entriesGrid
      .getByRole("row")
      .filter({ has: this.page.getByRole("link") })
      .filter({
        hasNot: this.page.getByRole("gridcell", { name: "/", exact: true }),
      })
  }

  /**
   * Opens the editor of the `index`-th entry in listedEntries() and returns
   * its title. Starts from the entry list.
   */
  async openListedEntry(index = 0): Promise<string> {
    await this.goTo()
    await this.listedEntries().nth(index).getByRole("link").first().click()
    await this.editorField.waitFor()

    return this.titleInput.inputValue()
  }

  /**
   * The fields of the last component named `displayName` in the dynamic zone,
   * such as the one just added.
   */
  componentFields(displayName: string): Locator {
    return this.page
      .getByRole("main")
      .getByRole("region", { name: componentLabel(displayName) })
      .last()
  }

  /** Adds an empty component to the `content` dynamic zone through the picker. */
  async addComponent(category: string, displayName: string) {
    const added = this.componentFields(displayName)
    const addedRegions = this.page.getByRole("main").getByRole("region", {
      name: componentLabel(displayName),
    })
    const countBefore = await addedRegions.count()

    await this.pickComponent(category, displayName)
    await this.pickEmptyIfAsked(addedRegions.nth(countBefore))
    await added.waitFor()
  }

  /**
   * Picks a component for the `content` dynamic zone, then "Use existing
   * content…", which opens copyExistingDialog.
   */
  async openCopyExisting(category: string, displayName: string) {
    await this.pickComponent(category, displayName)
    await this.page
      .getByRole("menuitem", { name: /^Use existing content/ })
      .click()
    await this.copyExistingDialog.waitFor()
  }

  /**
   * Closes copyExistingDialog the way a user can: its Close button, Cancel,
   * Escape, or "Use content", which copies the picked entry's component.
   */
  async closeCopyExisting(how: "close" | "cancel" | "escape" | "use") {
    const dialog = this.copyExistingDialog

    if (how === "escape") {
      await this.page.keyboard.press("Escape")
    } else {
      const name = {
        close: "Close modal",
        cancel: "Cancel",
        use: "Use content",
      }[how]
      await dialog.getByRole("button", { name, exact: true }).click()
    }
    await dialog.waitFor({ state: "hidden" })
  }

  /**
   * Scrolls the editor down with the mouse wheel, as a user would. The mouse
   * goes over the editor (`main`), not a field, so hovering doesn't scroll it
   * back to that field; hovering fails while something blocks the page (such
   * as a modal's `pointer-events: none` left on `body`).
   */
  async scrollEditorDown() {
    await this.page.getByRole("main").hover()
    await this.page.mouse.wheel(0, 600)
  }

  /** Removes the `index`-th component of the `content` dynamic zone. */
  async deleteComponent(index: number) {
    await this.deleteByHeading(this.contentComponentHeadings.nth(index))
  }

  /** Moves the `index`-th component of the `content` dynamic zone one place down. */
  async moveComponentDown(index: number) {
    await this.moveDownByHeading(this.contentComponentHeadings.nth(index))
  }

  /** Searches the `parent` relation for `title` and picks it. */
  async selectParent(title: string) {
    await this.parentCombobox.click()
    await this.parentCombobox.pressSequentially(title)
    await this.page
      .getByRole("option", { name: new RegExp(`^${RegExp.escape(title)}`) })
      .click()
  }

  /** Shows the `seo` fields, adding the empty component when the page has none. */
  async addSeo() {
    await this.addSeoButton.or(this.metaTitleInput).first().waitFor()
    if (await this.metaTitleInput.isVisible()) return

    await this.addSeoButton.click()
    await this.pickEmptyIfAsked(this.metaTitleInput)
    await this.metaTitleInput.waitFor()
  }
}
