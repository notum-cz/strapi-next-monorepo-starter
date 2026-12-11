import type { Locator, Page } from "@playwright/test"

import { StrapiAdminPage } from "./StrapiAdminPage"

/**
 * The Strapi admin sign-in form, on the `STRAPI_URL` origin. Strapi's own UI
 * (English by default), so the same in every project.
 */
export class StrapiLoginPage extends StrapiAdminPage {
  readonly emailInput: Locator
  readonly passwordInput: Locator
  readonly showPasswordButton: Locator
  readonly rememberMeCheckbox: Locator
  readonly loginButton: Locator
  readonly forgotPasswordLink: Locator
  /** Form-level error, such as "Invalid credentials". */
  readonly errorAlert: Locator
  /** Field errors shown under empty required fields. */
  readonly requiredFieldErrors: Locator
  readonly invalidEmailError: Locator

  constructor(page: Page, strapiUrl: string) {
    super(page, strapiUrl)

    const main = page.getByRole("main")
    this.emailInput = main.getByRole("textbox", { name: "Email" })
    this.passwordInput = main.getByRole("textbox", { name: "Password" })
    this.showPasswordButton = main.getByRole("button", {
      name: "Show password",
    })
    this.rememberMeCheckbox = main.getByRole("checkbox", {
      name: "Remember me",
    })
    this.loginButton = main.getByRole("button", { name: "Login" })
    this.forgotPasswordLink = main.getByRole("link", {
      name: "Forgot your password?",
    })
    this.errorAlert = main.getByRole("alert")
    this.requiredFieldErrors = main.getByText("This value is required.")
    this.invalidEmailError = main.getByText("This is not a valid email")
  }

  async goTo() {
    const response = await this.open("/admin/auth/login")
    // The admin renders the form client-side, once its app has loaded.
    await this.emailInput.waitFor()

    return response
  }

  async signIn(email: string, password: string) {
    await this.emailInput.fill(email)
    await this.passwordInput.fill(password)
    await this.loginButton.click()
  }
}
