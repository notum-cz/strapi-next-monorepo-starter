#!/usr/bin/env node
// Lists the mutants that tests did not catch, read from a StrykerJS JSON report.
//
// Usage (from the repo root):
//   node .claude/skills/mutation-test/scripts/survivors.mjs <ui|strapi> [--statuses=<list>] [file ...]
//
// <file> is a path relative to the app (e.g. src/lib/dates.ts), as listed in
// the app's stryker.config.mjs `mutate`. With no files, every mutated file is
// summarised. --statuses is a comma-separated list of mutant statuses to show
// (default Survived,NoCoverage); pass --statuses=Survived to hide NoCoverage.

import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { parseArgs } from "node:util"

const USAGE = "Usage: survivors.mjs <ui|strapi> [--statuses=<list>] [file ...]"

// Mutant statuses from the mutation-testing-report-schema, keyed lowercase so
// the flag value is case-insensitive.
const KNOWN_STATUSES = new Map(
  [
    "Killed",
    "Survived",
    "NoCoverage",
    "Timeout",
    "CompileError",
    "RuntimeError",
    "Ignored",
    "Pending",
  ].map((status) => [status.toLowerCase(), status])
)

const fail = (message) => {
  console.error(`${message}\n${USAGE}`)
  process.exit(2)
}

let parsed
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: { statuses: { type: "string", default: "Survived,NoCoverage" } },
  })
} catch (error) {
  fail(error.message)
}

const [app, ...files] = parsed.positionals

if (!app || !["ui", "strapi"].includes(app)) fail("Missing or unknown app.")

const statuses = parsed.values.statuses
  .split(",")
  .map((status) => status.trim())
  .filter(Boolean)
  .map(
    (status) =>
      KNOWN_STATUSES.get(status.toLowerCase()) ??
      fail(
        `Unknown status "${status}". Known: ${[...KNOWN_STATUSES.values()].join(", ")}.`
      )
  )

if (!statuses.length) fail("--statuses needs at least one status.")

const reportPath = path.join(
  "apps",
  app,
  "reports",
  "mutation",
  "mutation.json"
)

if (!existsSync(reportPath)) {
  console.error(
    `No report at ${reportPath}. Run Stryker first: pnpm test:mutation:${app}`
  )
  process.exit(1)
}

const report = JSON.parse(readFileSync(reportPath, "utf8"))

// Test id -> "test file > test name", for the "covered by" hint.
const testNames = new Map()
for (const [testFile, { tests }] of Object.entries(report.testFiles ?? {})) {
  for (const test of tests) testNames.set(test.id, `${testFile} > ${test.name}`)
}

const detected = new Set(["Killed", "Timeout"])
const invalid = new Set(["CompileError", "RuntimeError", "Ignored"])

const score = (mutants) => {
  const valid = mutants.filter((m) => !invalid.has(m.status))
  const caught = valid.filter((m) => detected.has(m.status)).length
  return valid.length ? ((caught / valid.length) * 100).toFixed(1) : "n/a"
}

const snippet = (source, { start, end }) => {
  const lines = source.split("\n")
  const text =
    start.line === end.line
      ? lines[start.line - 1].slice(start.column - 1, end.column - 1)
      : `${lines[start.line - 1].slice(start.column - 1)} …`
  const oneLine = text.replace(/\s+/g, " ").trim()
  return oneLine.length > 70 ? `${oneLine.slice(0, 67)}...` : oneLine
}

// Report keys are POSIX paths relative to the app, e.g. "src/lib/dates.ts".
const toReportKey = (file) => file.replaceAll("\\", "/").replace(/^\.\//, "")

const targets = files.length
  ? files.map(toReportKey)
  : Object.keys(report.files).sort()
let exitCode = 0

for (const file of targets) {
  const entry = report.files[file]

  if (!entry) {
    console.error(
      app === "ui"
        ? `\n${file}: not in the report. Add a colocated ${file.replace(/\.tsx?$/, ".test.ts")} and rerun Stryker.`
        : `\n${file}: not in the report. Add it to apps/${app}/stryker.config.mjs \`mutate\` and rerun Stryker.`
    )
    exitCode = 1
    continue
  }

  const open = entry.mutants
    .filter((m) => statuses.includes(m.status))
    .sort((a, b) => a.location.start.line - b.location.start.line)

  console.log(
    `\n${file}  score ${score(entry.mutants)}%  (${open.length} ${statuses.join("/")} of ${entry.mutants.length})`
  )

  if (!files.length) continue

  for (const m of open) {
    const { line, column } = m.location.start
    const covered = (m.coveredBy ?? []).map((id) => testNames.get(id) ?? id)
    console.log(
      `  ${String(line).padStart(4)}:${String(column).padEnd(3)} ${m.status.padEnd(10)} ${m.mutatorName}: ${snippet(entry.source, m.location)}  ->  ${m.replacement ?? "?"}`
    )
    if (covered.length) {
      const shown = covered.slice(0, 2).join("; ")
      const more = covered.length > 2 ? ` (+${covered.length - 2} more)` : ""
      console.log(`             covered by: ${shown}${more}`)
    }
  }
}

process.exit(exitCode)
