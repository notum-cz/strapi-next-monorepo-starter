import { randomUUID } from "node:crypto"

import { expect } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import { StrapiAdminRegisterPage } from "../../../helpers/pages/Strapi/StrapiAdminRegisterPage"
import { StrapiAdminUsersPage } from "../../../helpers/pages/Strapi/StrapiAdminUsersPage"
import { StrapiDashboardPage } from "../../../helpers/pages/Strapi/StrapiDashboardPage"
import { strapiCmsTest as test } from "../../../helpers/strapi-fixtures"

/** Strapi's built-in roles below Super Admin. */
const RESTRICTED_ROLES = ["Editor", "Author"] as const

// Invites admins: strapiCmsTest runs it only against a local Strapi and resets
// its DB to the seed before every test, which removes the invited admins again.
test.describe("Strapi admin roles", tags("cms"), () => {
  for (const role of RESTRICTED_ROLES) {
    test(`registers an invited ${role}, who can't open the schema or admin settings`, async ({
      adminUsersPage,
      browser,
      strapiUrl,
    }) => {
      const id = randomUUID()
      const email = `e2e.${role.toLowerCase()}+${id}@example.com`
      // Strapi requires 8+ characters with an uppercase letter, a lowercase
      // letter and a number.
      const password = `E2e-Pass-${id}`

      await adminUsersPage.goTo()
      const registrationToken = await adminUsersPage.invite({
        firstname: "E2E",
        lastname: role,
        email,
        role,
      })

      await expect(adminUsersPage.userRow(email)).toContainText(role)

      // The invited admin registers in a browser of their own, signed out.
      const invitedContext = await browser.newContext()
      try {
        const invitedPage = await invitedContext.newPage()
        const registerPage = new StrapiAdminRegisterPage(invitedPage, strapiUrl)
        const dashboard = new StrapiDashboardPage(invitedPage, strapiUrl)
        const invitedUsersPage = new StrapiAdminUsersPage(
          invitedPage,
          strapiUrl
        )

        await registerPage.goTo(registrationToken)

        await expect(registerPage.emailInput).toHaveValue(email)

        await registerPage.register(password)

        await expect(dashboard.contentManagerLink).toBeVisible()
        await expect(dashboard.contentTypeBuilderLink).toHaveCount(0)

        await dashboard.goToContentTypeBuilder()

        await expect(dashboard.noPermissionsMessage).toBeVisible()

        await invitedUsersPage.goTo()

        await expect(dashboard.noPermissionsMessage).toBeVisible()
      } finally {
        await invitedContext.close()
      }

      await adminUsersPage.goTo()

      await expect(adminUsersPage.userRow(email)).toContainText("Active")
    })
  }
})
