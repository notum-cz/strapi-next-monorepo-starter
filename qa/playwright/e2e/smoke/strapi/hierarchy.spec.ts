import { randomUUID } from "node:crypto"

import { expect } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import type { StrapiHierarchyPage } from "../../../helpers/pages/Strapi/StrapiHierarchyPage"
import { strapiCmsTest as test } from "../../../helpers/strapi-fixtures"

/** Applies every pending change through Update hierarchy. */
async function updateHierarchy(hierarchyPage: StrapiHierarchyPage) {
  await hierarchyPage.applyButton.click()

  await expect(hierarchyPage.recalculatedNotification).toBeVisible()
  await expect(hierarchyPage.status).toHaveText(
    "All full paths are up to date."
  )
}

// The starter's own page hierarchy: a published page keeps its fullPath until
// Update hierarchy (the Hierarchy single type) recalculates it and creates a
// redirect from the old path. Changes content: strapiCmsTest runs it only
// against a local Strapi and resets its DB to the seed before every test. The
// seed may already have pending changes; the tests apply them along with their
// own.
test.describe("Strapi page hierarchy", tags("cms"), () => {
  test("recalculates the full path and adds a redirect after a slug change", async ({
    pagesPage,
    hierarchyPage,
    redirectsPage,
  }) => {
    await pagesPage.openListedEntry()
    const pageUrl = pagesPage.entryUrl()
    const slug = await pagesPage.slugInput.inputValue()
    const oldFullPath = await pagesPage.fullPathInput.inputValue()
    const newSlug = `${slug}-e2e-${randomUUID().slice(0, 8)}`
    // The last segment of the path is the page's own slug.
    const newFullPath = `${oldFullPath.slice(0, oldFullPath.lastIndexOf("/") + 1)}${newSlug}`

    await pagesPage.slugInput.fill(newSlug)
    await pagesPage.publishButton.click()

    await expect(pagesPage.publishedNotification).toBeVisible()

    // Published, the page keeps its full path until the hierarchy is updated.
    await pagesPage.reload()

    await expect(pagesPage.fullPathInput).toHaveValue(oldFullPath)

    await hierarchyPage.goTo()

    await expect(hierarchyPage.status).toContainText("Pending")

    await hierarchyPage.openRecalculation()

    await expect(
      hierarchyPage.pendingChange(oldFullPath, newFullPath)
    ).toBeVisible()

    await updateHierarchy(hierarchyPage)
    await pagesPage.openEntryUrl(pageUrl)

    await expect(pagesPage.fullPathInput).toHaveValue(newFullPath)

    await redirectsPage.goTo()

    await expect(
      redirectsPage.redirectRow(oldFullPath, newFullPath)
    ).toContainText("Published")
  })

  test("recalculates the full path and adds a redirect after a parent change", async ({
    pagesPage,
    hierarchyPage,
    redirectsPage,
  }) => {
    // Opened again by URL later: titles and slugs need not be unique.
    const parentTitle = await pagesPage.openListedEntry(1)
    const parentUrl = pagesPage.entryUrl()
    await pagesPage.openListedEntry(0)
    const pageUrl = pagesPage.entryUrl()
    const slug = await pagesPage.slugInput.inputValue()
    const oldFullPath = await pagesPage.fullPathInput.inputValue()

    await pagesPage.selectParent(parentTitle)
    await pagesPage.publishButton.click()

    await expect(pagesPage.publishedNotification).toBeVisible()

    await hierarchyPage.goTo()
    await hierarchyPage.openRecalculation()
    await updateHierarchy(hierarchyPage)

    // The parent's own path may have been pending too, so it is read after
    // the update.
    await pagesPage.openEntryUrl(parentUrl)
    const parentFullPath = await pagesPage.fullPathInput.inputValue()
    const newFullPath = `${parentFullPath}/${slug}`
    await pagesPage.openEntryUrl(pageUrl)

    await expect(pagesPage.fullPathInput).toHaveValue(newFullPath)

    await redirectsPage.goTo()

    await expect(
      redirectsPage.redirectRow(oldFullPath, newFullPath)
    ).toContainText("Published")
  })
})
