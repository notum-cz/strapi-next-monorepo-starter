import type { Locator, Page } from "@playwright/test"

/**
 * The Strapi admin sign-in form, on the `STRAPI_URL` origin. Strapi's own UI
 * (English by default), so the same in every project.
 */
export class StrapiLoginPage {
  private readonly page: Page
  private readonly strapiUrl: string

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
    this.page = page
    this.strapiUrl = strapiUrl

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
    const response = await this.page.goto(
      new URL("/admin/auth/login", this.strapiUrl).href,
      { waitUntil: "domcontentloaded" }
    )
    await this.page.waitForLoadState("networkidle")

    return response
  }

  async signIn(email: string, password: string) {
    await this.emailInput.fill(email)
    await this.passwordInput.fill(password)
    await this.loginButton.click()
  }
}
