import createPreset from "conventional-changelog-conventionalcommits"

// The default preset (angular) does not parse `feat!:`, so such a commit would
// not be released at all. This one reads `!` as a breaking change.
//
// Imported here rather than set as `preset: "conventionalcommits"`: by name,
// the plugins resolve the copy that commitlint depends on, and that newer
// major does not work with semantic-release 25.
const { parser, writer } = createPreset({
  // Every type that triggers a release needs a section here, otherwise its
  // release notes are empty. Types not listed are left out of the notes.
  types: [
    { type: "feat", section: "Features" },
    { type: "fix", section: "Bug Fixes" },
    { type: "perf", section: "Performance Improvements" },
    { type: "revert", section: "Reverts" },
    { type: "security", section: "Security" },
    { type: "chore", scope: "deps", section: "Dependencies" },
  ],
})

/** @type {import('semantic-release').GlobalConfig} */
const config = {
  branches: ["main"],
  plugins: [
    [
      "@semantic-release/commit-analyzer",
      {
        parserOpts: parser,
        releaseRules: [
          // The default rules apply only when no rule here matches, so without
          // this `chore(deps)!:` or a `security:` commit with a
          // `BREAKING CHANGE:` footer would be a patch.
          { breaking: true, release: "major" },
          // A `git revert` commit is released by the default rules; this
          // covers a hand-written `revert: …`.
          { type: "revert", release: "patch" },
          { type: "security", release: "patch" },
          { type: "chore", scope: "deps", release: "patch" },
        ],
      },
    ],
    [
      "@semantic-release/release-notes-generator",
      { parserOpts: parser, writerOpts: writer },
    ],
    "@semantic-release/github",
  ],
}

export default config
