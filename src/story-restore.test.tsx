// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useDatabaseStore, type StoryRestorePreview } from "@amby/plugin-api"
import { setupCreativeTestI18n } from "./locales/test-setup.test-support"
import { useProjectStore } from "./project-store"
import { StoryRestore } from "./story-restore"

const previewStoryRestore = vi.fn()
const restoreStoryFile = vi.fn()
vi.mock("@amby/plugin-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@amby/plugin-api")>()),
  previewStoryRestore: (...args: unknown[]) => previewStoryRestore(...args),
  restoreStoryFile: (...args: unknown[]) => restoreStoryFile(...args),
}))

const FOLDER = "Saga/Истории/Дом"
const found = (over: Partial<StoryRestorePreview> = {}): StoryRestorePreview => ({
  folderPath: FOLDER,
  name: "Дом",
  storyId: "s1",
  source: "database",
  levels: [
    { key: "l1", name: "Книга" },
    { key: "l2", name: "Глава" },
  ],
  formats: [{ key: "manuscript", name: "Рукопись" }],
  properties: [{ key: "level", name: "Уровень" }],
  otherProperties: ["Моё поле"],
  revision: "r1",
  blockers: [],
  ...over,
})
const refresh = vi.fn(async () => {})
const text = () => screen.getByTestId("story-restore").textContent ?? ""

beforeEach(async () => {
  await setupCreativeTestI18n()
  useDatabaseStore.setState({ vaultGeneration: 7 })
  useProjectStore.setState({ refresh } as never)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("StoryRestore", () => {
  it("writes nothing before the preview is shown, then restores exactly what was shown", async () => {
    previewStoryRestore.mockResolvedValue(found())
    restoreStoryFile.mockResolvedValue({ storyId: "s1", storyRevision: "r1", replayed: false })
    render(<StoryRestore folderPath={FOLDER} />)
    expect(previewStoryRestore).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Проверить, что можно вернуть" }))
    await waitFor(() => expect(text()).toContain("Книга, Глава"))
    expect(text()).toContain("Моё поле")
    expect(restoreStoryFile).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Восстановить файл" }))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    expect(restoreStoryFile).toHaveBeenCalledWith({
      expectedGeneration: 7,
      folderPath: FOLDER,
      expectedRevision: "r1",
    })
  })

  it("names the files of a collision and offers no restore", async () => {
    previewStoryRestore.mockResolvedValue(
      found({ revision: null, blockers: [{ code: "storyIdCollision", paths: ["Copy.md"] }] }),
    )
    render(<StoryRestore folderPath={FOLDER} />)
    fireEvent.click(screen.getByRole("button"))
    await waitFor(() => expect(text()).toContain("Copy.md"))
    expect(screen.queryByRole("button", { name: "Восстановить файл" })).toBeNull()
  })

  it("asks to check again when the story changed after the preview", async () => {
    previewStoryRestore.mockResolvedValue(found())
    restoreStoryFile.mockRejectedValue(new Error("raw text"))
    render(<StoryRestore folderPath={FOLDER} />)
    fireEvent.click(screen.getByRole("button"))
    fireEvent.click(await screen.findByRole("button", { name: "Восстановить файл" }))
    expect(await screen.findByRole("alert")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Проверить, что можно вернуть" })).toBeTruthy()
    expect(refresh).not.toHaveBeenCalled()
  })

  it("names the reason when another file claims the story after the preview", async () => {
    previewStoryRestore
      .mockResolvedValueOnce(found())
      .mockResolvedValueOnce(
        found({ revision: null, blockers: [{ code: "storyIdCollision", paths: ["Copy.md"] }] }),
      )
    restoreStoryFile.mockRejectedValue(new Error("raw text"))
    render(<StoryRestore folderPath={FOLDER} />)
    fireEvent.click(screen.getByRole("button"))
    fireEvent.click(await screen.findByRole("button", { name: "Восстановить файл" }))
    await waitFor(() => expect(text()).toContain("Copy.md"))
    expect(screen.queryByRole("alert")).toBeNull()
    expect(refresh).not.toHaveBeenCalled()
  })
})
