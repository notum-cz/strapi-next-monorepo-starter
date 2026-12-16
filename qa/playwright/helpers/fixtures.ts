import { test as base, expect } from "@playwright/test"

type ConsoleFixtures = {
  /** Fails a test on JavaScript errors from our app. Runs on its own. */
  consoleErrors: void
}

type MockFixtures = {
  /**
   * Fulfills every request matching `url` with a JSON response, without
   * hitting the real backend. See https://playwright.dev/docs/mock
   */
  mockJson: (
    url: string | RegExp,
    body: unknown,
    options?: { status?: number }
  ) => Promise<void>
}

/**
 * Playwright's `test` with a console check: an uncaught exception or a
 * console error from our origin fails the test. Errors from third-party
 * scripts (analytics, chat widgets, …) are ignored, and so are failed
 * requests: an API status is the app's design, and broken links and images
 * are covered by crawl/broken-links.spec.ts.
 */
export const test = base.extend<ConsoleFixtures>({
  consoleErrors: [
    async ({ page, baseURL }, use) => {
      const origin = new URL(baseURL!).origin
      const errors: string[] = []

      // Uncaught exceptions: ours when the stack includes one of our scripts.
      page.on("pageerror", (error) => {
        if (error.stack?.includes(origin)) errors.push(error.message)
      })
      // console.error() from our scripts. The browser logs a failed request
      // ("Failed to load resource: … 404") as a console error too; skipped.
      page.on("console", (msg) => {
        const { url } = msg.location()
        if (
          msg.type() === "error" &&
          url.startsWith(origin) &&
          !msg.text().startsWith("Failed to load resource")
        ) {
          errors.push(`${msg.text()}\n  at ${url}`)
        }
      })

      await use()

      // On failure, Playwright lists the errors under "Received".
      expect(errors, "No JavaScript errors from our app").toEqual([])
    },
    { auto: true },
  ],
})

export const mockTest = test.extend<MockFixtures>({
  mockJson: async ({ page }, use) => {
    // Playwright's fixture callback parameter, not a React hook.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    await use(async (url, body, options = {}) => {
      await page.route(url, (route) =>
        route.fulfill({
          status: options.status ?? 200,
          json: body,
        })
      )
    })
  },
})

export { expect } from "@playwright/test"
