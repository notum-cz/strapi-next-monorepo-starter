import { tags } from "@repo/tests-shared/test-groups"

import { expect, test } from "../../helpers/fixtures"
import { HomePage } from "../../helpers/pages/HomePage"

test.describe("Homepage", tags("homepage"), () => {
  test("loads successfully and has a title", async ({ page }) => {
    const homePage = new HomePage(page)
    const response = await homePage.goTo()

    expect(response?.ok()).toBe(true)
    await expect(page).toHaveTitle(/.+/)
  })
})
