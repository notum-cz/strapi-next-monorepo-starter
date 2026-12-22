---
sidebar_position: 2
---

# GitHub Actions QA Pipeline

## Trigger — manual only

```yaml
on:
  # schedule:
  #   - cron: "0 0 * * 1-5"
  workflow_dispatch:
    inputs:
      run_e2e: { type: boolean, default: false }
      run_axe: { type: boolean, default: false }
      run_seo: { type: boolean, default: false }
      run_web_vitals: { type: boolean, default: false }
      run_visual: { type: boolean, default: false }
      run_visual_update: { type: boolean, default: false }
      run_mutation: { type: boolean, default: false }
      base_url: { type: string, required: false, default: "" }
      groups: { type: string, required: false, default: auto }
```

- Only `workflow_dispatch` is active — nothing runs on its own until someone (or a cron) starts it.
- Every suite defaults to `false` — an empty checkbox set runs the shell, not a job.
- Empty `base_url` → falls back to the repo/environment variable `BASE_URL` (Settings → Actions → Variables).
- `groups` picks the [test groups](./index.md#test-groups) to run, comma-separated (`homepage,auth`). `auto` runs what `ENV_GROUPS` in `qa/shared/test-groups.ts` lists for the target environment. The workflow exports it as `QA_GROUPS`, which `turbo.json` lists in `globalEnv` so Turborepo passes it to the test task. A suite with no test for the picked groups passes with zero tests.
- `run-name` is built from the checked inputs and the groups (`[E2E, AXE] QA – https://staging... – auto`) — a scannable run list.

## Job structure

- 7 jobs: `e2e`, `axe`, `seo`, `visual`, `visual_update`, `web_vitals`, `mutation`.
- Each gated by `if: ${{ inputs.run_X }}` and runs in parallel, except `visual_update`, which has `needs: [visual]` and reacts to the visual result (see [below](#automatic-visual-snapshots-pr)).
- Unchecked = _skipped_, not failed.
- Shared steps: checkout → setup-pnpm → cache/install Playwright → the same `pnpm tests:playwright:...` command as locally → upload report on failure.
- `mutation` is the exception: it runs StrykerJS over the `ui` and `strapi` Vitest suites as a two-entry matrix, on the checked-out source rather than `BASE_URL`, so `base_url` and `groups` don't apply. See [Mutation Testing](../mutation-testing.md).

## Concurrency

```yaml
concurrency:
  group: ${{ github.workflow }}-${{ github.head_ref || github.run_id }}
  cancel-in-progress: true
```

- **On a PR:** push new code → the CI run already going for that PR gets killed, the new one takes over. No point finishing a check on code you just replaced.
- **Manual runs:** always independent. Click "Run workflow" twice → both run to the end, neither one cancels the other.

## Artifacts on failure

| Job          | Uploads                                        | Note                                                                                          |
| ------------ | ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `e2e`        | `playwright-report`, `playwright-traces`       | trace = `trace.zip`, open via `playwright show-trace`                                         |
| `axe`        | `axe-report`                                   | tarball                                                                                       |
| `seo`        | `seo-report`                                   | tarball                                                                                       |
| `visual`     | `visual-report`                                | only if a comparison actually ran                                                             |
| `web_vitals` | `web-vitals-report`                            | `if: always()` — even on a green run                                                          |
| `mutation`   | `mutation-report-ui`, `mutation-report-strapi` | HTML + JSON report, uploaded unless the run was cancelled or Stryker failed before writing it |

- `retention-days: 7`, `if-no-files-found: warn` — nothing to upload ≠ failure.

## The visual job's extra step

- First looks for committed `*.png` under `visual.spec.ts-snapshots`.
- Found nothing → skip the run ("no baseline yet" ≠ failure).
- Found some → cache/pull a pinned Playwright Docker image (version must match `package.json`) → `tests:playwright:visual:docker`.

## Automatic visual snapshots PR

Visual tests often fail only because the **content** changed, not because the UI broke. The `visual_update` job regenerates the snapshots and opens a PR, so nobody has to do it by hand.

**When it runs:**

| Selected                           | Result                                                        |
| ---------------------------------- | ------------------------------------------------------------- |
| `run_visual`                       | tests only, no PR                                             |
| `run_visual` + `run_visual_update` | PR only if the visual tests fail                              |
| `run_visual_update`                | regenerates right away — also creates the **first baselines** |
| Cron (once enabled)                | PR when the visual tests fail                                 |

**What it does:**

1. Checks out `dev` and runs `tests:playwright:visual:docker:update` — only snapshots that no longer match are rewritten.
2. `peter-evans/create-pull-request` commits them to `feat/STAR-0-visual-snapshots-auto-update` and opens a PR into `dev`, or updates the one already open. Label: `auto-generated`.
   - The `STAR` key is read from the pattern in `scripts/validate-branch-name.sh`, so a fork with its own key gets e.g. `feat/ABC-0-visual-snapshots-auto-update`. No key found → `feat/visual-snapshots-auto-update`.
3. Nothing changed against `dev` → the branch is deleted, which closes an obsolete PR.
4. The run summary links to the PR.

- The branch is always `dev` + one commit — intermediate runs aren't kept in history.
- If the regeneration itself fails (page doesn't load, timeout), no PR is created — that's a real problem, not a content change.
- If `groups` selects no visual test (e.g. only `auth`), the job stops before regenerating and leaves the PR as it is, instead of taking the empty run for "nothing changed" and closing it.
- Job-level `concurrency` keeps two runs from pushing the same branch at once.
- PRs opened with `GITHUB_TOKEN` don't trigger other workflows. If `dev` requires status checks, use a PAT or GitHub App token.
- Settings → Actions → General → **Allow GitHub Actions to create and approve pull requests** must be on.

**Reviewing the PR:** the _Files changed_ tab shows image diffs (side-by-side, swipe, onion skin). Merge only content changes; broken UI → close the PR and fix the code.

## Running it on demand

1. Actions → **QA** → **Run workflow**.
2. Pick the branch — determines the version of `qa.yml` and the test code.
3. Check the suites, fill in `base_url`, and leave `groups` on `auto` or list the groups to run.
4. Run, watch in parallel, artifacts from the run summary.

## Cron schedule (commented out)

```yaml
# schedule:
#   - cron: "0 3 * * 1"
#   - cron: "0 0 * * 1-5"
```

- `0 3 * * 1` — Core Web Vitals, Mondays 03:00 UTC. The `web_vitals` job already runs on it; nothing else does.
- `0 0 * * 1-5` — 00:00 UTC on weekdays, for the other suites.
- **Uncommenting the weekday cron alone isn't enough** — `if: inputs.run_X` is always false outside `workflow_dispatch`.
- Each job that should run on it additionally needs: `if: ${{ inputs.run_e2e || github.event.schedule == '0 0 * * 1-5' }}`. Match the cron string, not `github.event_name == 'schedule'`, or the job also runs on the weekly Core Web Vitals cron.
- `run-name` already handles "SCHEDULED" on its own, and `visual_update` already reacts to scheduled visual failures.

**Decide before enabling:**

- Which suites run nightly (not Visual — the slowest).
- `vars.BASE_URL` must point at something stable (no one types it in by hand).
- How a failure gets noticed (the default email is easy to miss → Slack/Teams).
- Multiple `cron:` entries are fine (nightly smoke + weekly full run).
- Cron always targets the default branch, never a PR branch.

## Quick recap

| Trigger                      | Started by               | Runs against                    | Needs                                |
| ---------------------------- | ------------------------ | ------------------------------- | ------------------------------------ |
| Manual (`workflow_dispatch`) | Anyone with write access | Chosen branch + `base_url`      | Works today                          |
| Cron                         | GitHub, unattended       | Default branch, `vars.BASE_URL` | Uncomment + update `if:` in each job |
