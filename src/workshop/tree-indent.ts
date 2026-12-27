/** The left edge of a row, on the file tree's own grid: one icon-sized step per level. */
export function treeIndent(level: number): number {
  return 14 + level * 22
}

/**
 * For a tree row whose button brings its own vertical padding. Compact density pads the row too,
 * from the host stylesheet, so without this the row grows instead of shrinking.
 */
export const BUTTON_PADS_ROW = { paddingBlock: 0 } as const
