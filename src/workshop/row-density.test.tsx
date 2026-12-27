// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react"
import { Folder } from "lucide-react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { setupCreativeTestI18n } from "../locales/test-setup.test-support"
import { Accordion } from "./accordion"
import { ScopeBar } from "./scope-bar"

beforeEach(() => setupCreativeTestI18n("en"))
afterEach(cleanup)

const rowPadding = (container: HTMLElement) =>
  container.querySelector<HTMLElement>(".amby-tree-row")?.style.paddingBlock

/**
 * Compact density pads `.amby-tree-row` from the host stylesheet. A row whose button already has
 * vertical padding must refuse it, or the row grows from 28 px to 36 px instead of shrinking.
 */
describe("rows that hold a padded button", () => {
  it("adds no padding of its own to a folding part", () => {
    const { container } = render(
      <Accordion icon={Folder} label="Anchors" open={false} onToggle={vi.fn()}>
        {null}
      </Accordion>,
    )
    expect(rowPadding(container)).toMatch(/^0/)
  })

  it("adds none to the story choice", () => {
    const { container } = render(
      <ScopeBar
        story={{
          ariaLabel: "Story",
          icon: null,
          name: "All stories",
          value: "all",
          options: [{ value: "all", label: "All stories" }],
          onValueChange: vi.fn(),
        }}
      />,
    )
    expect(rowPadding(container)).toMatch(/^0/)
  })
})
