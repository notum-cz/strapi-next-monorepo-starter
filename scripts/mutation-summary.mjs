#!/usr/bin/env node
// Prints a Markdown summary of a StrykerJS JSON report: one row per mutated
// file plus a total, scored the same way as Stryker's clear-text table.
// Used by the QA pipelines to fill the job summary instead of per-run Vitest
// output. Usage: node scripts/mutation-summary.mjs <mutation.json> <title>

import { existsSync, readFileSync } from "node:fs"

const [reportPath, title = "Mutation testing"] = process.argv.slice(2)

if (!reportPath || !existsSync(reportPath)) {
  process.stdout.write(
    `## ${title}\n\nNo mutation report found at \`${reportPath}\`.\n`
  )
  process.exit(0)
}

const report = JSON.parse(readFileSync(reportPath, "utf8"))

const DETECTED = new Set(["Killed", "Timeout"])
const INVALID = new Set(["CompileError", "RuntimeError", "Ignored"])

const empty = () => ({ detected: 0, survived: 0, noCoverage: 0, valid: 0 })

const add = (stats, status) => {
  if (INVALID.has(status)) {
    return
  }
  stats.valid++
  if (DETECTED.has(status)) {
    stats.detected++
  } else if (status === "NoCoverage") {
    stats.noCoverage++
  } else {
    stats.survived++
  }
}

const percent = (part, whole) =>
  whole === 0 ? "n/a" : `${((part / whole) * 100).toFixed(2)} %`

const row = (name, s) =>
  `| ${name} | ${percent(s.detected, s.valid)} | ${percent(s.detected, s.valid - s.noCoverage)} | ${s.detected} | ${s.survived} | ${s.noCoverage} |`

const total = empty()
const rows = Object.entries(report.files)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([file, { mutants }]) => {
    const stats = empty()
    for (const { status } of mutants) {
      add(stats, status)
      add(total, status)
    }

    return row(`\`${file}\``, stats)
  })

process.stdout.write(
  [
    `## ${title}`,
    "",
    "| File | Score | Covered score | Detected | Survived | No coverage |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...rows,
    row("**All files**", total),
    "",
    "Detected = killed + timeout. Covered score leaves out mutants no test reaches. Full HTML report in the run's artifacts.",
    "",
  ].join("\n")
)
