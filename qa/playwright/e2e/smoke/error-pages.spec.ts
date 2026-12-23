import { tags } from "@repo/tests-shared/test-groups"

import { expect, test } from "../../helpers/fixtures"
import { NotFoundPage } from "../../helpers/pages/NotFoundPage"

test.describe("Not-found page", tags("errors"), () => {
  test.describe("unknown URL", () => {
    let notFoundPage: NotFoundPage
    let response: Awaited<ReturnType<NotFoundPage["goTo"]>>

    test.beforeEach(async ({ page }) => {
      notFoundPage = new NotFoundPage(page)
      response = await notFoundPage.goTo()
    })

    test("returns 404 and shows the not-found page", async () => {
      expect(response?.status()).toBe(404)
      await expect(notFoundPage.heading).toBeVisible()
      await expect(notFoundPage.homeLink).toBeVisible()
    })

    test("renders inside the site layout", async () => {
      await expect(notFoundPage.header).toBeVisible()
    })

    test("has a non-empty title", async ({ page }) => {
      await expect(page).toHaveTitle(/\S/)
    })
  })

  test("nested unknown URL returns 404", async ({ page }) => {
    const notFoundPage = new NotFoundPage(page)
    const response = await notFoundPage.goTo("/a/b/c")

    expect(response?.status()).toBe(404)
    await expect(notFoundPage.heading).toBeVisible()
  })
})
