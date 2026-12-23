import type { Locator, Page } from "@playwright/test"

import { StrapiAdminPage } from "./StrapiAdminPage"

/** A new admin to invite, with one of the admin roles (Editor, Author, …). */
export type AdminInvite = {
  firstname: string
  lastname: string
  email: string
  role: string
}

/**
 * Settings → Users in the Strapi admin: the admin accounts and the "Invite
 * new user" flow. Strapi's own UI, so the same in every project.
 */
export class StrapiAdminUsersPage extends StrapiAdminPage {
  readonly heading: Locator
  readonly inviteButton: Locator
  readonly inviteDialog: Locator
  readonly usersGrid: Locator

  constructor(page: Page, strapiUrl: string) {
    super(page, strapiUrl)

    const main = page.getByRole("main")
    this.heading = main.getByRole("heading", { level: 1, name: "Users" })
    this.inviteButton = main.getByRole("button", { name: "Invite new user" })
    this.inviteDialog = page.getByRole("dialog", { name: "Invite new user" })
    this.usersGrid = main.getByRole("grid")
  }

  /** The row of the admin with `email`. */
  userRow(email: string): Locator {
    return this.usersGrid.getByRole("row").filter({ hasText: email })
  }

  /**
   * Invites a new admin and returns their registration token, for
   * StrapiAdminRegisterPage. The dialog shows the registration link only
   * shortened, so the token comes from Strapi's response to the invite.
   */
  async invite({ firstname, lastname, email, role }: AdminInvite) {
    const dialog = this.inviteDialog

    await this.inviteButton.click()
    await dialog.getByRole("textbox", { name: "First name" }).fill(firstname)
    await dialog.getByRole("textbox", { name: "Last name" }).fill(lastname)
    await dialog.getByRole("textbox", { name: "Email" }).fill(email)
    await dialog.getByRole("combobox", { name: "User's roles" }).click()
    await this.page.getByRole("option", { name: role, exact: true }).click()
    // The roles list stays open (several roles can be picked).
    await this.page.keyboard.press("Escape")

    const invited = this.page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/admin/users"
    )
    await dialog
      .getByRole("button", { name: "Invite user", exact: true })
      .click()

    const { data } = (await (await invited).json()) as {
      data: { registrationToken: string }
    }

    await dialog.getByRole("button", { name: "Finish", exact: true }).click()
    await dialog.waitFor({ state: "hidden" })

    return data.registrationToken
  }

  async goTo() {
    await this.open("/admin/settings/users")
    await this.page.getByRole("main").waitFor()
  }
}
