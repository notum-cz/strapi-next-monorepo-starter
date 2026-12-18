---
sidebar_position: 3
---

# Mutation Testing

[StrykerJS](https://stryker-mutator.io/docs/stryker-js/introduction/) measures how good the Vitest suites are at catching bugs. Coverage only tells you which lines run during tests. Stryker makes small changes to the source, called **mutants**, such as flipping `>` to `>=`, replacing `&&` with `||`, or emptying a string. It runs the tests against each mutant. If a test fails, the mutant is **killed**. If every test still passes, the mutant **survived**, which means a real bug in that spot would go unnoticed.

Both Vitest apps are configured:

| App    | Config                           | Report                                    |
| ------ | -------------------------------- | ----------------------------------------- |
| UI     | `apps/ui/stryker.config.mjs`     | `apps/ui/reports/mutation/index.html`     |
| Strapi | `apps/strapi/stryker.config.mjs` | `apps/strapi/reports/mutation/index.html` |

## Commands

```bash
pnpm test:mutation          # Stryker in all apps
pnpm test:mutation:ui       # Stryker in Next.js UI
pnpm test:mutation:strapi   # Stryker in Strapi
```

Each run prints a score table and writes an HTML report, a JSON report (`mutation.json`) and an incremental file to `reports/mutation/`. That folder and the `.stryker-tmp/` sandbox are gitignored.

Open the HTML report to see each surviving mutant inline in the source.

## What Gets Mutated

Only modules that already have tests are mutated, so untested files don't drag the score down. Tested modules can still have untested branches, which show up as `No coverage`. The score over covered code tells you how good the assertions are where tests do run. How each app builds its `mutate` list:

- **UI** derives it when the config loads: every `src/**/*.test.ts` adds the `.ts` or `.tsx` module next to it, so a new colocated test is measured without touching the config. A test file with no matching module fails the config load.
- **Strapi** lists modules explicitly, because its tests live in `tests/` and their names don't map to source files. **When you add a Strapi test for a module that isn't covered yet, add that module to `apps/strapi/stryker.config.mjs` `mutate`.** The other way round also holds: a module in `mutate` without tests only produces `No coverage` mutants.

## Reading the Results

| Status      | Meaning                                                                                                                                                                                                                                                                  | What to do                                                                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Killed      | A test failed on the mutant.                                                                                                                                                                                                                                             | Nothing. This is the goal.                                                                                                                                    |
| Survived    | Tests ran over the mutated code and still passed.                                                                                                                                                                                                                        | Add or tighten an assertion for that behavior.                                                                                                                |
| No coverage | No test executes the mutated code at all.                                                                                                                                                                                                                                | Add a test for that branch, or accept that it isn't covered yet.                                                                                              |
| Timeout     | The tests ran past the time limit, usually because the mutant caused an infinite loop or a hang. It counts as detected.                                                                                                                                                  | Usually nothing. If the mutant has no reason to hang, the machine may have been overloaded: rerun with `--force` (see [Incremental Mode](#incremental-mode)). |
| Ignored     | Stryker skipped the mutant, so it was not tested and does not count towards the score. Here `ignoreStatic` skips static mutants, which only run while a file loads, such as module-level constants. A `// Stryker disable` comment does the same for the code it covers. | Nothing.                                                                                                                                                      |

The **mutation score** is detected ÷ valid mutants. The table also shows the score over covered code only, which tells you how good the assertions are where tests do run.

Not every survivor is worth killing. Mutants in log messages, or equivalent mutants that don't change behavior, can be left alone.

## Incremental Mode

`incremental: true` stores the previous result in `reports/mutation/stryker-incremental.json`. The next run only retests mutants in changed source or test files and reuses the rest, so local reruns take seconds instead of a full run. Incremental mode only notices changes to mutated files and test files. After changing shared mocks, test helpers, `vitest.config.ts`, `stryker.config.mjs` or dependencies, force a full run so old results aren't reused: delete the file, or run `pnpm -F @repo/<app> exec stryker run --force`.

## CI

Mutation testing is one of the suites in the manual QA pipeline: **Actions → QA → Run workflow**, check **Mutation tests** (Azure DevOps: the `run_mutation` parameter of `.azuredevops/pipelines/qa.yml`). It runs a full pass for both apps on the checked-out source, so the `base_url` and `groups` inputs don't apply, and it can run alongside the other suites. Each app's report is uploaded as a `mutation-report-<app>` artifact. The run summary shows one score table per app, written by `scripts/mutation-summary.mjs` from the JSON report. If Stryker fails before it writes `mutation.json`, the summary shows "No mutation report found" and no artifact is uploaded; the error is in the **Run StrykerJS** step log. Vitest's own GitHub Actions reporter is switched off for this step, because Stryker runs Vitest once per mutant and it would add a summary block and failure annotations for every run. It stays out of the PR checks in `ci.yml` because it only reports: with `break: null` a low score never fails it (a Stryker error, such as a failing initial test run, still does), and the score only moves when something the run depends on changes, for example tests, tested code, shared mocks or helpers, dependencies, or the Vitest or Stryker config.

## Thresholds

`thresholds` in each config sets the score colors: green at 80 % and above, red below 60 %. `break` is `null`, so a low score never fails the run. Once the baseline is stable, set `break` a few points below the current score to fail runs that regress.
