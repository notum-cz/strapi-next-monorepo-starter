/* eslint-disable react-hooks/rules-of-hooks -- `use` is Playwright's fixture callback, not a React hook. */
import { test } from "@playwright/test"

import { StrapiAdminUsersPage } from "./pages/Strapi/StrapiAdminUsersPage"
import { StrapiFooterPage } from "./pages/Strapi/StrapiFooterPage"
import { StrapiHierarchyPage } from "./pages/Strapi/StrapiHierarchyPage"
import { StrapiMediaLibraryPage } from "./pages/Strapi/StrapiMediaLibraryPage"
import { StrapiNavbarPage } from "./pages/Strapi/StrapiNavbarPage"
import { StrapiPagesPage } from "./pages/Strapi/StrapiPagesPage"
import { StrapiRedirectsPage } from "./pages/Strapi/StrapiRedirectsPage"
import { strapiAdminTest } from "./strapi-auth"
import { localDbBlocker, resetStrapiDb } from "./strapi-db"

type StrapiCmsFixtures = {
  /** STRAPI_URL: the Strapi origin, for page objects built in the test. */
  strapiUrl: string
  /** Skips the test without a local Strapi, else resets its DB. Automatic. */
  strapiDb: void
  pagesPage: StrapiPagesPage
  redirectsPage: StrapiRedirectsPage
  navbarPage: StrapiNavbarPage
  footerPage: StrapiFooterPage
  hierarchyPage: StrapiHierarchyPage
  mediaLibrary: StrapiMediaLibraryPage
  adminUsersPage: StrapiAdminUsersPage
}

/**
 * `test` for Strapi admin specs that change content (e2e/smoke/strapi, run
 * with pnpm tests:playwright:cms):
 *
 * - Skips the test unless STRAPI_URL, STRAPI_ADMIN_EMAIL and
 *   STRAPI_ADMIN_PASSWORD are set and Strapi and its DB are local
 *   (localDbBlocker). Not @no-prod: that follows BASE_URL, while these specs
 *   target STRAPI_URL.
 * - Restores the DB to the seed snapshot, admin included, before every test
 *   (resetStrapiDb), so tests don't depend on each other.
 * - Opens the admin signed in (strapiAdminTest).
 * - Provides the page objects, built for the test's `page`; navigating is up
 *   to the test.
 *
 * The skip and the reset are an automatic fixture, set up before `page`, so a
 * skipped test never signs in.
 */
export const strapiCmsTest = strapiAdminTest.extend<StrapiCmsFixtures>({
  // Playwright needs the object pattern even when a fixture uses no others.
  // eslint-disable-next-line no-empty-pattern
  strapiUrl: async ({}, use) => {
    const { STRAPI_URL, STRAPI_ADMIN_EMAIL, STRAPI_ADMIN_PASSWORD } =
      process.env

    test.skip(
      !STRAPI_URL || !STRAPI_ADMIN_EMAIL || !STRAPI_ADMIN_PASSWORD,
      "Set STRAPI_URL, STRAPI_ADMIN_EMAIL and STRAPI_ADMIN_PASSWORD to test the Strapi admin"
    )
    const blocker = localDbBlocker()
    test.skip(blocker !== undefined, `Needs a local Strapi: ${blocker}`)

    await use(STRAPI_URL!)
  },
  strapiDb: [
    // Depends on strapiUrl for its skip, which comes before the reset.
    async ({ strapiUrl: _ }, use) => {
      await resetStrapiDb()
      await use()
    },
    { auto: true },
  ],
  pagesPage: async ({ page, strapiUrl }, use) => {
    await use(new StrapiPagesPage(page, strapiUrl))
  },
  redirectsPage: async ({ page, strapiUrl }, use) => {
    await use(new StrapiRedirectsPage(page, strapiUrl))
  },
  navbarPage: async ({ page, strapiUrl }, use) => {
    await use(new StrapiNavbarPage(page, strapiUrl))
  },
  footerPage: async ({ page, strapiUrl }, use) => {
    await use(new StrapiFooterPage(page, strapiUrl))
  },
  hierarchyPage: async ({ page, strapiUrl }, use) => {
    await use(new StrapiHierarchyPage(page, strapiUrl))
  },
  mediaLibrary: async ({ page, strapiUrl }, use) => {
    await use(new StrapiMediaLibraryPage(page, strapiUrl))
  },
  adminUsersPage: async ({ page, strapiUrl }, use) => {
    await use(new StrapiAdminUsersPage(page, strapiUrl))
  },
})
