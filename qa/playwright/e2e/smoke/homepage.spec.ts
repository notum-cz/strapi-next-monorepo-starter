import { expect, test } from "@playwright/test"

import { tags } from "../../../shared/test-groups"
import { HomePage } from "../../helpers/pages/HomePage"

test.describe("Homepage", tags("homepage"), () => {
  test("loads successfully and has a title", async ({ page }) => {
    const homePage = new HomePage(page)
    const response = await homePage.goTo()

    expect(response?.ok()).toBe(true)
    await expect(page).toHaveTitle(/.+/)
  })
})
