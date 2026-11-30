import { existsSync, globSync } from "node:fs"
import path from "node:path"

/**
 * Source module next to each `src/**\/*.test.ts` (the Vitest include), e.g.
 * `src/lib/dates.test.ts` -> `src/lib/dates.ts`. Paths stay relative to this
 * app, which is where Stryker runs.
 */
function testedModules() {
  const root = import.meta.dirname

  return globSync("src/**/*.test.ts", { cwd: root })
    .map((testFile) => {
      const base = testFile.replace(/\.test\.ts$/, "")
      const source = [`${base}.ts`, `${base}.tsx`].find((file) =>
        existsSync(path.join(root, file))
      )

      if (!source) {
        throw new Error(
          `stryker.config.mjs: ${testFile} has no ${base}.ts(x) next to it to mutate.`
        )
      }

      return source.split(path.sep).join("/")
    })
    .sort((a, b) => a.localeCompare(b))
}

/**
 * StrykerJS mutation testing config.
 * Docs: apps/docs/docs/QA/mutation-testing.md
 *
 * @type {import("@stryker-mutator/api/core").PartialStrykerOptions}
 */
export default {
  // Listed explicitly: pnpm's isolated node_modules hides the runner from
  // Stryker's default "@stryker-mutator/*" plugin discovery.
  plugins: ["@stryker-mutator/vitest-runner"],
  testRunner: "vitest",
  vitest: {
    configFile: "vitest.config.ts",
  },
  // Every module with a colocated *.test.ts, derived at load time so a new
  // test is measured without editing this file.
  mutate: testedModules(),
  reporters: ["clear-text", "progress", "html", "json"],
  htmlReporter: {
    fileName: "reports/mutation/index.html",
  },
  jsonReporter: {
    fileName: "reports/mutation/mutation.json",
  },
  incremental: true,
  incrementalFile: "reports/mutation/stryker-incremental.json",
  ignoreStatic: true,
  // Report only for now; set `break` once a baseline score is established.
  thresholds: {
    high: 80,
    low: 60,
    break: null,
  },
  tempDirName: ".stryker-tmp",
  cleanTempDir: "always",
}
