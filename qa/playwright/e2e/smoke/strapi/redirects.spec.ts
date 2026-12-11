import { randomUUID } from "node:crypto"

import { expect } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import type { StrapiRedirectsPage } from "../../../helpers/pages/Strapi/StrapiRedirectsPage"
import { strapiCmsTest as test } from "../../../helpers/strapi-fixtures"

/** Paths unique to the test, so its redirect is told apart from any other. */
function uniquePaths() {
  const id = randomUUID()

  return { source: `/e2e-from-${id}`, destination: `/e2e-to-${id}` }
}

/**
 * Creates and publishes a redirect. The seed may have none, so tests that
 * edit or delete one start here.
 */
async function createRedirect(redirectsPage: StrapiRedirectsPage) {
  const redirect = uniquePaths()

  await redirectsPage.goToCreate()
  await redirectsPage.sourceInput.fill(redirect.source)
  await redirectsPage.destinationInput.fill(redirect.destination)
  await redirectsPage.publishButton.click()

  await expect(redirectsPage.publishedNotification).toBeVisible()

  return redirect
}

// Changes content: strapiCmsTest runs it only against a local Strapi and
// resets its DB to the seed before every test.
test.describe("Strapi redirects", tags("cms"), () => {
  test("creates and publishes a redirect", async ({ redirectsPage }) => {
    const { source, destination } = await createRedirect(redirectsPage)

    // Reloaded, the editor shows what Strapi stored, not the form state.
    await redirectsPage.reload()

    await expect(redirectsPage.sourceInput).toHaveValue(source)
    await expect(redirectsPage.destinationInput).toHaveValue(destination)
    await expect(redirectsPage.documentStatus).toHaveText("Published")

    await redirectsPage.goTo()

    await expect(redirectsPage.entryRow(source)).toContainText(destination)
    await expect(redirectsPage.entryRow(source)).toContainText("Published")
  })

  test("does not publish a redirect without a source and destination", async ({
    redirectsPage,
  }) => {
    const { source, destination } = uniquePaths()

    await redirectsPage.goToCreate()
    // Saving needs a changed form, so the fields are filled and cleared.
    await redirectsPage.sourceInput.fill(source)
    await redirectsPage.sourceInput.clear()
    await redirectsPage.destinationInput.fill(destination)
    await redirectsPage.destinationInput.clear()
    // A draft saves without its required fields; only publishing checks them.
    await redirectsPage.saveButton.click()

    await expect(redirectsPage.savedNotification).toBeVisible()

    await redirectsPage.publishButton.click()

    await expect(redirectsPage.validationErrorAlert).toBeVisible()
    await expect(redirectsPage.requiredFieldErrors).toHaveCount(2)
    await expect(redirectsPage.sourceInput).toHaveAttribute(
      "aria-invalid",
      "true"
    )
    await expect(redirectsPage.destinationInput).toHaveAttribute(
      "aria-invalid",
      "true"
    )
    await expect(redirectsPage.documentStatus).toHaveText("Draft")
  })

  test("changes the destination of a redirect", async ({ redirectsPage }) => {
    const { source } = await createRedirect(redirectsPage)
    const newDestination = `${uniquePaths().destination}-new`

    await redirectsPage.destinationInput.fill(newDestination)
    await redirectsPage.publishButton.click()

    await expect(redirectsPage.publishedNotification).toBeVisible()

    await redirectsPage.reload()

    await expect(redirectsPage.destinationInput).toHaveValue(newDestination)

    await redirectsPage.goTo()

    await expect(redirectsPage.entryRow(source)).toContainText(newDestination)
  })

  test("deletes a redirect", async ({ redirectsPage }) => {
    const { source } = await createRedirect(redirectsPage)

    await redirectsPage.deleteEntry()

    await expect(redirectsPage.deletedNotification).toBeVisible()

    await redirectsPage.goTo()

    await expect(redirectsPage.entryRow(source)).toHaveCount(0)
  })
})
