import fs from "node:fs"
import path from "node:path"

import { defineConfig, devices, type Project } from "@playwright/test"
import { groupsGrep, resolveTestEnv } from "@repo/tests-shared/test-groups"
import dotenv from "dotenv"

// One .env for every QA suite (Playwright and k6), in qa/.
const envPath = path.resolve(__dirname, "../.env")
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath, override: false })
}

// Filtering here rather than in the pipeline also covers local runs and the
// VS Code extension, so a @no-prod spec can never touch production by accident.
const targetsProd = resolveTestEnv() === "prod"

const mobileViewportsEnabled =
  process.env.MOBILE_VIEWPORTS_TESTING_ENABLED === "true"

const baseProjects: Project[] = [
  {
    name: "chromium",
    use: { ...devices["Desktop Chrome"] },
  },
  {
    name: "firefox",
    use: { ...devices["Desktop Firefox"] },
  },
  {
    name: "webkit",
    use: {
      ...devices["Desktop Safari"],
      // Desktop Safari defaults to deviceScaleFactor: 2, overriding to match Chromium/Firefox
      deviceScaleFactor: 1,
    },
  },
]

const mobileProjects: Project[] = mobileViewportsEnabled
  ? [
      // Android
      {
        name: "Mobile Chrome (Pixel 7)",
        use: { ...devices["Pixel 7"] },
      },
      // iOS
      {
        name: "Mobile Safari (iPhone 15)",
        use: { ...devices["iPhone 15"] },
      },
    ]
  : []

const specializedProjects: Project[] = [
  {
    name: "visual-chromium",
    testMatch: ["visual/**/*.spec.ts"],
    retries: 0,
    use: {
      ...devices["Desktop Chrome"],
      trace: "off",
      video: "off",
      screenshot: "off",
    },
  },
  {
    name: "visual-firefox",
    testMatch: ["visual/**/*.spec.ts"],
    retries: 0,
    use: {
      ...devices["Desktop Firefox"],
      trace: "off",
      video: "off",
      screenshot: "off",
    },
  },
  {
    name: "visual-webkit",
    testMatch: ["visual/**/*.spec.ts"],
    retries: 0,
    use: {
      ...devices["Desktop Safari"],
      deviceScaleFactor: 1,
      trace: "off",
      video: "off",
      screenshot: "off",
    },
  },
  {
    name: "seo",
    testMatch: ["seo/**/*.spec.ts"],
    retries: 1,
    use: {
      ...devices["Desktop Chrome"],
      trace: "off",
      screenshot: "off",
      video: "off",
    },
  },
  {
    // Every page in the sitemap; on demand, not part of the SEO run.
    name: "sitemap-crawl",
    testMatch: ["crawl/**/*.spec.ts"],
    // Plain requests: a retry would only hide a flaky page.
    retries: 0,
    use: {
      ...devices["Desktop Chrome"],
      trace: "off",
      screenshot: "off",
      video: "off",
    },
  },
  {
    // Strapi admin specs. Desktop Chromium only: the admin behaves the same in
    // every browser, and one keeps a run within Strapi's sign-in rate limit.
    // One worker, because specs that reset the DB wipe it under any spec
    // running in parallel.
    name: "cms",
    testMatch: "cms/**/*.spec.ts",
    workers: 1,
    fullyParallel: false,
    use: { ...devices["Desktop Chrome"] },
  },
  {
    name: "axe",
    testMatch: ["axe/**/*.spec.ts"],
    workers: 1,
    retries: 1,
    use: {
      ...devices["Desktop Chrome"],
      trace: "off",
      screenshot: "off",
      video: "off",
    },
  },
]

const projects: Project[] = [
  // Browser and mobile projects leave the Strapi admin specs to `cms`.
  ...[...baseProjects, ...mobileProjects].map((project) => ({
    ...project,
    testIgnore: "cms/**/*.spec.ts",
  })),
  ...specializedProjects,
]

export default defineConfig({
  testDir: ".",
  snapshotPathTemplate:
    "{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{platform}/{arg}{-projectName}{ext}",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Feature groups from shared/test-groups.ts. An untagged test never runs while this is set.
  grep: groupsGrep(),
  grepInvert: targetsProd ? /@no-prod/ : undefined,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 3 : undefined,
  reporter: [["html", { open: process.env.CI ? "never" : "on-failure" }]],

  use: {
    baseURL: process.env.BASE_URL,

    // Uncomment if credentials are needed
    // httpCredentials: {
    //   username: "xx",
    //   password: "yyy",
    //   // Only BASE_URL's origin gets them, never the http:// or other-www
    //   // probes in seo/redirects.spec.ts.
    //   origin: process.env.BASE_URL && new URL(process.env.BASE_URL).origin,
    // },

    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects,
})
