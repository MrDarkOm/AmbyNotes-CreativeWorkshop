// @vitest-environment happy-dom

import { act } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { usePanelSectionsStore } from "@amby/plugin-api"
import { showWorkshopSection } from "./creative-nav-store"
import {
  dockShowsButton,
  useWorkshopPlacementStore,
  WORKSHOP_PLACEMENT_KEY,
} from "./creative-placement-store"

describe("workshop placement store", () => {
  beforeEach(() => {
    localStorage.clear()
    useWorkshopPlacementStore.setState({ placement: "button" })
    usePanelSectionsStore.setState({ view: "tree" })
  })

  it("defaults to button placement when nothing is stored", async () => {
    vi.resetModules()
    const fresh = await import("./creative-placement-store")
    expect(fresh.useWorkshopPlacementStore.getState().placement).toBe("button")
    expect(fresh.WORKSHOP_PLACEMENT_KEY).toBe(WORKSHOP_PLACEMENT_KEY)
  })

  it("reads stored placement and falls back to button for unknown values", async () => {
    localStorage.setItem(WORKSHOP_PLACEMENT_KEY, "dock")
    vi.resetModules()
    expect(
      (await import("./creative-placement-store")).useWorkshopPlacementStore.getState().placement,
    ).toBe("dock")

    localStorage.setItem(WORKSHOP_PLACEMENT_KEY, "tree")
    vi.resetModules()
    expect(
      (await import("./creative-placement-store")).useWorkshopPlacementStore.getState().placement,
    ).toBe("button")
  })

  it("syncs changes from another window via the storage event", () => {
    localStorage.setItem(WORKSHOP_PLACEMENT_KEY, "dock")
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: WORKSHOP_PLACEMENT_KEY }))
    })
    expect(useWorkshopPlacementStore.getState().placement).toBe("dock")
  })

  it("filters only the creativeTree dock button by placement", () => {
    expect(dockShowsButton("creativeTree", "dock")).toBe(true)
    expect(dockShowsButton("creativeTree", "button")).toBe(false)
    expect(dockShowsButton("creative", "button")).toBe(true)
    expect(dockShowsButton("files", "button")).toBe(true)
  })

  it("reveals the workshop view in files panel when placement is button, or creativeTree when dock", () => {
    const activate = vi.fn()
    usePanelSectionsStore.setState({ view: "favorites" })
    act(() => showWorkshopSection(activate))
    expect(activate).toHaveBeenCalledWith("files")
    expect(usePanelSectionsStore.getState().view).toBe("workshop")

    activate.mockClear()
    usePanelSectionsStore.setState({ view: "tree" })
    useWorkshopPlacementStore.setState({ placement: "dock" })
    act(() => showWorkshopSection(activate))
    expect(activate).toHaveBeenCalledWith("creativeTree")
    expect(usePanelSectionsStore.getState().view).toBe("tree")
  })
})
