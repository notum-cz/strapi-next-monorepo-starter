import { randomUUID } from "node:crypto"

import { expect } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import {
  componentLabel,
  type StrapiPagesPage,
} from "../../../helpers/pages/Strapi/StrapiPagesPage"
import { strapiCmsTest as test } from "../../../helpers/strapi-fixtures"

/**
 * Page-builder components the test adds to the `content` dynamic zone, in
 * order: the category and display name shown in the admin's component picker,
 * and any text fields to fill (required ones must be). Adjust this list when
 * your project changes its page-builder components.
 */
const CONTENT_COMPONENTS: {
  category: string
  displayName: string
  fields?: Record<string, string>
}[] = [
  { category: "Sections", displayName: "Hero" },
  {
    category: "Sections",
    displayName: "HeadingWithCTAButton",
    fields: { title: "E2E heading" },
  },
  { category: "Sections", displayName: "CTABanner" },
  { category: "Utilities", displayName: "TipTapRichText" },
]

type ContentComponent = (typeof CONTENT_COMPONENTS)[number]

/** How the admin labels `components` in the dynamic zone, in order. */
const labelsOf = (components: ContentComponent[]) =>
  components.map((c) => componentLabel(c.displayName))

/** Opens a new page with a unique title and slug, filled in. */
async function createPage(pagesPage: StrapiPagesPage) {
  const id = randomUUID()
  const page = { title: `E2E page ${id}`, slug: `e2e-${id}` }

  await pagesPage.goToCreate()
  await pagesPage.titleInput.fill(page.title)
  await pagesPage.slugInput.fill(page.slug)

  return page
}

/** Adds `components` to the `content` dynamic zone and fills their fields. */
async function addComponents(
  pagesPage: StrapiPagesPage,
  components: ContentComponent[]
) {
  for (const { category, displayName, fields = {} } of components) {
    await test.step(`Add ${displayName}`, async () => {
      await pagesPage.addComponent(category, displayName)

      for (const [name, value] of Object.entries(fields)) {
        await pagesPage
          .componentFields(displayName)
          .getByRole("textbox", { name, exact: true })
          .fill(value)
      }
    })
  }
}

// Changes content: strapiCmsTest runs it only against a local Strapi and
// resets its DB to the seed before every test.
test.describe("Strapi pages", tags("cms"), () => {
  test("creates and publishes a page with page-builder components", async ({
    pagesPage,
  }) => {
    const componentLabels = labelsOf(CONTENT_COMPONENTS)

    const { title, slug } = await createPage(pagesPage)
    await addComponents(pagesPage, CONTENT_COMPONENTS)

    await expect(pagesPage.contentComponentNames).toHaveText(componentLabels)

    await pagesPage.saveButton.click()

    await expect(pagesPage.savedNotification).toBeVisible()

    await pagesPage.publishButton.click()

    await expect(pagesPage.publishedNotification).toBeVisible()

    // Reloaded, the editor shows what Strapi stored, not the form state.
    await pagesPage.reload()

    await expect(pagesPage.contentComponentNames).toHaveText(componentLabels)

    await pagesPage.goTo()

    await expect(pagesPage.entryRow(slug)).toContainText(title)
    await expect(pagesPage.entryRow(slug)).toContainText("Published")
  })

  test("creates a second locale of a page, filled from the first", async ({
    pagesPage,
  }) => {
    const { title, slug } = await createPage(pagesPage)
    await pagesPage.saveButton.click()

    await expect(pagesPage.savedNotification).toBeVisible()

    const firstLocale = (
      (await pagesPage.localesCombobox.textContent()) ?? ""
    ).trim()
    const secondLocale = await pagesPage.createLocale()

    // A new locale starts empty.
    await expect(pagesPage.titleInput).toHaveValue("")

    await pagesPage.fillFromAnotherLocale()

    await expect(pagesPage.titleInput).toHaveValue(title)
    await expect(pagesPage.slugInput).toHaveValue(slug)

    const localizedTitle = `${title} (${secondLocale})`
    await pagesPage.titleInput.fill(localizedTitle)
    await pagesPage.saveButton.click()

    await expect(pagesPage.savedNotification).toBeVisible()

    await pagesPage.reload()

    await expect(pagesPage.titleInput).toHaveValue(localizedTitle)

    // Each locale keeps its own content.
    await pagesPage.switchLocale(firstLocale)

    await expect(pagesPage.titleInput).toHaveValue(title)
  })

  test("saves a page as a draft without publishing it", async ({
    pagesPage,
  }) => {
    const { title, slug } = await createPage(pagesPage)
    await pagesPage.saveButton.click()

    await expect(pagesPage.savedNotification).toBeVisible()

    await pagesPage.reload()

    await expect(pagesPage.documentStatus).toHaveText("Draft")

    await pagesPage.goTo()

    await expect(pagesPage.entryRow(slug)).toContainText(title)
    await expect(pagesPage.entryRow(slug)).toContainText("Draft")
  })

  test("does not publish a page without a title", async ({ pagesPage }) => {
    const { slug } = await createPage(pagesPage)
    await pagesPage.titleInput.clear()
    // A draft saves without its required fields; only publishing checks them.
    await pagesPage.saveButton.click()

    await expect(pagesPage.savedNotification).toBeVisible()

    await pagesPage.publishButton.click()

    await expect(pagesPage.validationErrorAlert).toBeVisible()
    await expect(pagesPage.requiredFieldErrors).toHaveCount(1)
    await expect(pagesPage.titleInput).toHaveAttribute("aria-invalid", "true")

    await pagesPage.goTo()

    await expect(pagesPage.entryRow(slug)).toContainText("Draft")
  })

  test("reorders and removes page-builder components", async ({
    pagesPage,
  }) => {
    const [first, second, third] = CONTENT_COMPONENTS
    await createPage(pagesPage)
    await addComponents(pagesPage, [first, second, third])
    await pagesPage.saveButton.click()

    await expect(pagesPage.savedNotification).toBeVisible()

    await pagesPage.reload()
    await pagesPage.deleteComponent(0)
    await pagesPage.moveComponentDown(0)

    await expect(pagesPage.contentComponentNames).toHaveText(
      labelsOf([third, second])
    )

    await pagesPage.saveButton.click()

    await expect(pagesPage.savedNotification).toBeVisible()

    await pagesPage.reload()

    await expect(pagesPage.contentComponentNames).toHaveText(
      labelsOf([third, second])
    )
  })

  // The tests below act on pages from the seed, which the reset restores
  // before every test, picked from the entry list without naming them.

  test("unpublishes a page", async ({ pagesPage }) => {
    await pagesPage.openListedEntry()

    await expect(pagesPage.documentStatus).toHaveText("Published")

    await pagesPage.unpublish()

    await expect(pagesPage.unpublishedNotification).toBeVisible()

    await pagesPage.reload()

    await expect(pagesPage.documentStatus).toHaveText("Draft")
  })

  test("deletes a page", async ({ pagesPage }) => {
    const title = await pagesPage.openListedEntry()

    await pagesPage.deleteEntry()

    await expect(pagesPage.deletedNotification).toBeVisible()

    await pagesPage.goTo()

    await expect(pagesPage.entryRow(title)).toHaveCount(0)
  })

  test("sets a parent page", async ({ pagesPage }) => {
    const parentTitle = await pagesPage.openListedEntry(1)
    await pagesPage.openListedEntry(0)

    await pagesPage.selectParent(parentTitle)

    await expect(pagesPage.selectedParent(parentTitle)).toBeVisible()

    await pagesPage.saveButton.click()

    await expect(pagesPage.savedNotification).toBeVisible()

    await pagesPage.publishButton.click()

    await expect(pagesPage.publishedNotification).toBeVisible()

    await pagesPage.reload()

    await expect(pagesPage.selectedParent(parentTitle)).toBeVisible()
  })

  test("fills the SEO section of a page", async ({ pagesPage }) => {
    const metaTitle = "E2E meta title"
    const metaDescription = "E2E meta description of the page."

    await pagesPage.openListedEntry()
    await pagesPage.addSeo()
    await pagesPage.metaTitleInput.fill(metaTitle)
    await pagesPage.metaDescriptionInput.fill(metaDescription)
    await pagesPage.saveButton.click()

    await expect(pagesPage.savedNotification).toBeVisible()

    await pagesPage.reload()

    await expect(pagesPage.metaTitleInput).toHaveValue(metaTitle)
    await expect(pagesPage.metaDescriptionInput).toHaveValue(metaDescription)
  })

  // A modal opened from the component picker once left `body` blocked and
  // scroll-locked after it closed, so the editor couldn't be scrolled.
  // Checked for every way out of the modal.
  for (const how of ["close", "cancel", "escape", "use"] as const) {
    test(`keeps the editor scrollable after closing "Use existing content" (${how})`, async ({
      pagesPage,
    }) => {
      const [{ category, displayName }] = CONTENT_COMPONENTS
      await pagesPage.openListedEntry()
      await pagesPage.openCopyExisting(category, displayName)

      const entry = pagesPage.copyExistingEntries.first()
      await expect(entry, `No other entry has a ${displayName}`).toBeVisible()
      await entry.click()
      await pagesPage.closeCopyExisting(how)

      await expect(pagesPage.documentBody).not.toHaveCSS(
        "pointer-events",
        "none"
      )

      // Scrolled to the end of the form, the `seo` field comes into view.
      await expect(async () => {
        await pagesPage.scrollEditorDown()
        await expect(pagesPage.seoField).toBeInViewport()
      }).toPass({ timeout: 15_000 })
    })
  }

  test("discards changes to a published page", async ({ pagesPage }) => {
    const title = await pagesPage.openListedEntry()
    await pagesPage.titleInput.fill(`${title} (edited)`)
    await pagesPage.saveButton.click()

    await expect(pagesPage.savedNotification).toBeVisible()
    await expect(pagesPage.documentStatus).toHaveText("Modified")

    await pagesPage.discardChanges()

    await expect(pagesPage.discardedNotification).toBeVisible()
    await expect(pagesPage.titleInput).toHaveValue(title)
    await expect(pagesPage.documentStatus).toHaveText("Published")
  })
})
