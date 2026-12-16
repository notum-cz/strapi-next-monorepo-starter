import { randomUUID } from "node:crypto"

import { expect, test } from "@playwright/test"
import { tags } from "@repo/tests-shared/test-groups"

import { StrapiDashboardPage } from "../../../helpers/pages/Strapi/StrapiDashboardPage"
import { StrapiLoginPage } from "../../../helpers/pages/Strapi/StrapiLoginPage"
import { ensureStrapiAdmin } from "../../../helpers/strapi-db"

const STRAPI_URL = process.env.STRAPI_URL
const ADMIN_EMAIL = process.env.STRAPI_ADMIN_EMAIL
const ADMIN_PASSWORD = process.env.STRAPI_ADMIN_PASSWORD

// Strapi allows 5 sign-in attempts per email in 5 minutes. Only one test signs
// in with the real account; the wrong-credentials test uses a fresh unknown
// email, so it never uses up that account's attempts.

test.describe("Strapi admin login", tags("cms"), () => {
  test.skip(!STRAPI_URL, "Set STRAPI_URL to test the Strapi admin")

  // These tests only read, so they need no DB reset; they only need the admin
  // account they sign in with, which seed exports never contain.
  test.beforeAll(ensureStrapiAdmin)

  let loginPage: StrapiLoginPage

  test.beforeEach(async ({ page }) => {
    loginPage = new StrapiLoginPage(page, STRAPI_URL!)
  })

  test("shows the sign-in form", async () => {
    const response = await loginPage.goTo()

    expect(response?.ok()).toBe(true)
    await expect(loginPage.emailInput).toBeVisible()
    await expect(loginPage.passwordInput).toBeVisible()
    await expect(loginPage.rememberMeCheckbox).not.toBeChecked()
    await expect(loginPage.loginButton).toBeEnabled()
    await expect(loginPage.forgotPasswordLink).toBeVisible()
  })

  test("sends a signed-out visitor from the admin to the sign-in form", async ({
    page,
  }) => {
    await new StrapiDashboardPage(page, STRAPI_URL!).goTo()

    await expect(page).toHaveURL(/\/admin\/auth\/login$/)
    await expect(loginPage.loginButton).toBeVisible()
  })

  test("requires email and password", async ({ page }) => {
    await loginPage.goTo()
    await loginPage.loginButton.click()

    await expect(loginPage.requiredFieldErrors).toHaveCount(2)
    await expect(loginPage.emailInput).toHaveAttribute("aria-invalid", "true")
    await expect(loginPage.passwordInput).toHaveAttribute(
      "aria-invalid",
      "true"
    )
    await expect(page).toHaveURL(/\/admin\/auth\/login$/)
  })

  test("rejects an invalid email address", async ({ page }) => {
    await loginPage.goTo()
    await loginPage.signIn("not-an-email", "any-password")

    await expect(loginPage.invalidEmailError).toBeVisible()
    await expect(page).toHaveURL(/\/admin\/auth\/login$/)
  })

  test("rejects wrong credentials", async ({ page }) => {
    await loginPage.goTo()
    await loginPage.signIn(`qa-${randomUUID()}@example.com`, "wrong-password")

    await expect(loginPage.errorAlert).toHaveText("Invalid credentials")
    await expect(page).toHaveURL(/\/admin\/auth\/login$/)
  })

  test("shows and hides the password", async () => {
    await loginPage.goTo()
    await loginPage.passwordInput.fill("secret")

    await expect(loginPage.passwordInput).toHaveAttribute("type", "password")
    await loginPage.showPasswordButton.click()
    await expect(loginPage.passwordInput).toHaveAttribute("type", "text")
  })

  test("links to password recovery", async ({ page }) => {
    await loginPage.goTo()
    await loginPage.forgotPasswordLink.click()

    await expect(page).toHaveURL(/\/admin\/auth\/forgot-password$/)
  })

  test("signs in to the admin", async ({ page }) => {
    test.skip(
      !ADMIN_EMAIL || !ADMIN_PASSWORD,
      "Set STRAPI_ADMIN_EMAIL and STRAPI_ADMIN_PASSWORD to test signing in"
    )

    await loginPage.goTo()
    await loginPage.signIn(ADMIN_EMAIL!, ADMIN_PASSWORD!)

    const dashboard = new StrapiDashboardPage(page, STRAPI_URL!)
    await expect(dashboard.contentManagerLink).toBeVisible({ timeout: 15_000 })
    await expect(page).not.toHaveURL(/\/auth\//)
  })
})
