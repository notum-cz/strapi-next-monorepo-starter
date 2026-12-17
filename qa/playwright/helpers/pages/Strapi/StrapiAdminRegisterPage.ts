import type { Locator, Page } from "@playwright/test"

import { StrapiAdminPage } from "./StrapiAdminPage"

/**
 * The registration form an invited admin opens from their link
 * (`/admin/auth/register?registrationToken=…`). Strapi's own UI.
 */
export class StrapiAdminRegisterPage extends StrapiAdminPage {
  readonly firstnameInput: Locator
  readonly emailInput: Locator
  readonly passwordInput: Locator
  readonly confirmPasswordInput: Locator
  readonly submitButton: Locator

  constructor(page: Page, strapiUrl: string) {
    super(page, strapiUrl)
    this.firstnameInput = page.getByRole("textbox", { name: "First name" })
    this.emailInput = page.getByRole("textbox", { name: "Email" })
    this.passwordInput = page.getByRole("textbox", {
      name: "Password",
      exact: true,
    })
    this.confirmPasswordInput = page.getByRole("textbox", {
      name: "Confirm Password",
    })
    this.submitButton = page.getByRole("button", { name: "Let's start" })
  }

  /** Sets the password and finishes the registration, which signs in. */
  async register(password: string) {
    await this.passwordInput.fill(password)
    await this.confirmPasswordInput.fill(password)
    await this.submitButton.click()
    await this.page.waitForURL((url) => !url.pathname.startsWith("/admin/auth"))
  }

  async goTo(registrationToken: string) {
    const query = new URLSearchParams({ registrationToken })

    await this.open(`/admin/auth/register?${query}`)
    await this.passwordInput.waitFor()
  }
}
