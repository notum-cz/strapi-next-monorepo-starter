/**
 * Settings of the migration check, filled per project. The paths to compare
 * are `migration` in helpers/urls.json.
 */

// The element that holds a page's own content, without navigation and footer.
// Old and new markup usually differ, so each site has its own selector.
export const OLD_CONTENT_SELECTOR = "main"
export const NEW_CONTENT_SELECTOR = "main"

// How alike a paragraph on the new site must be to count as migrated:
// 1 is the same words, 0 none in common. Tolerates small edits.
export const MIN_SIMILARITY = 0.9
