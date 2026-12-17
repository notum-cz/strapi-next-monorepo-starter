import { randomUUID } from "node:crypto"

import { expect } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import { FOOTER_FIELDS } from "../../../helpers/pages/Strapi/StrapiFooterPage"
import { strapiCmsTest as test } from "../../../helpers/strapi-fixtures"

// Changes content: strapiCmsTest runs it only against a local Strapi and
// resets its DB to the seed before every test. The tests read the seed's
// footer instead of naming its sections and links.
test.describe("Strapi footer", tags("cms"), () => {
  test.beforeEach(async ({ footerPage }) => {
    await footerPage.goTo()
  })

  test("changes the copyright", async ({ footerPage }) => {
    const copyRight = `© E2E ${randomUUID()}`

    await footerPage.copyRightInput.fill(copyRight)
    await footerPage.saveButton.click()

    await expect(footerPage.savedNotification).toBeVisible()

    // Reloaded, the editor shows what Strapi stored, not the form state.
    await footerPage.reload()

    await expect(footerPage.copyRightInput).toHaveValue(copyRight)
  })

  test("removes a footer link", async ({ footerPage }) => {
    const labelsBefore = await footerPage.readComponentEntryLabels(
      FOOTER_FIELDS.links
    )

    await footerPage.deleteComponentEntry(FOOTER_FIELDS.links, 0)
    await footerPage.saveButton.click()

    await expect(footerPage.savedNotification).toBeVisible()

    await footerPage.reload()

    await expect(footerPage.linkLabels).toHaveText(labelsBefore.slice(1))
  })

  test("reorders the footer sections", async ({ footerPage }) => {
    const [first, second, ...rest] = await footerPage.readComponentEntryLabels(
      FOOTER_FIELDS.sections
    )
    test.skip(second === undefined, "The seed's footer has one section")

    await footerPage.moveComponentEntryDown(FOOTER_FIELDS.sections, 0)

    await expect(footerPage.sectionLabels).toHaveText([second, first, ...rest])

    await footerPage.saveButton.click()

    await expect(footerPage.savedNotification).toBeVisible()

    await footerPage.reload()

    await expect(footerPage.sectionLabels).toHaveText([second, first, ...rest])
  })
})
