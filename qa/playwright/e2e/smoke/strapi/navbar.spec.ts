import { randomUUID } from "node:crypto"

import { expect } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import { NAVBAR_FIELDS } from "../../../helpers/pages/Strapi/StrapiNavbarPage"
import { strapiCmsTest as test } from "../../../helpers/strapi-fixtures"

// Changes content: strapiCmsTest runs it only against a local Strapi and
// resets its DB to the seed before every test. The tests read the seed's
// navbar instead of naming its items.
test.describe("Strapi navbar", tags("cms"), () => {
  test.beforeEach(async ({ navbarPage }) => {
    await navbarPage.goTo()
  })

  test("adds a primary button linked to a page", async ({ navbarPage }) => {
    const label = `E2E button ${randomUUID()}`
    const labelsBefore = await navbarPage.readComponentEntryLabels(
      NAVBAR_FIELDS.primaryButtons
    )

    await navbarPage.addPrimaryButton(label)
    await navbarPage.saveButton.click()

    await expect(navbarPage.savedNotification).toBeVisible()

    // Reloaded, the editor shows what Strapi stored, not the form state.
    await navbarPage.reload()

    await expect(navbarPage.primaryButtonLabels).toHaveText([
      ...labelsBefore,
      label,
    ])
  })

  test("does not save a primary button without a label", async ({
    navbarPage,
  }) => {
    const button = await navbarPage.addComponentEntry(
      NAVBAR_FIELDS.primaryButtons
    )
    // Without draft & publish, saving checks the required fields.
    await navbarPage.saveButton.click()

    await expect(navbarPage.validationErrorAlert).toBeVisible()
    await expect(navbarPage.requiredFieldErrors.first()).toBeVisible()
    await expect(
      button.getByRole("textbox", { name: "label", exact: true })
    ).toHaveAttribute("aria-invalid", "true")
  })

  test("removes a navbar item", async ({ navbarPage }) => {
    const labelsBefore = await navbarPage.readComponentEntryLabels(
      NAVBAR_FIELDS.items
    )

    await navbarPage.deleteComponentEntry(NAVBAR_FIELDS.items, 0)
    await navbarPage.saveButton.click()

    await expect(navbarPage.savedNotification).toBeVisible()

    await navbarPage.reload()

    await expect(navbarPage.itemLabels).toHaveText(labelsBefore.slice(1))
  })

  test("reorders the primary buttons", async ({ navbarPage }) => {
    const [first, second, ...rest] = await navbarPage.readComponentEntryLabels(
      NAVBAR_FIELDS.primaryButtons
    )
    test.skip(second === undefined, "The seed's navbar has one primary button")

    await navbarPage.moveComponentEntryDown(NAVBAR_FIELDS.primaryButtons, 0)

    await expect(navbarPage.primaryButtonLabels).toHaveText([
      second,
      first,
      ...rest,
    ])

    await navbarPage.saveButton.click()

    await expect(navbarPage.savedNotification).toBeVisible()

    await navbarPage.reload()

    await expect(navbarPage.primaryButtonLabels).toHaveText([
      second,
      first,
      ...rest,
    ])
  })
})
