import * as React from "react"
import {
  Button,
  NoticeLine,
  previewStoryRestore,
  projectErrorText,
  restoreStoryFile,
  useDatabaseStore,
  type StoryRestorePreview,
} from "@amby/plugin-api"
import { useCreativeT } from "./locales/i18n"
import { useProjectStore } from "./project-store"

/**
 * A story whose `amby-story.json` is gone: "Check" shows what can be rebuilt and writes nothing,
 * "Restore the file" writes exactly what was shown. When it is not certain, the reason is shown
 * with the files it is about, and there is nothing to press.
 */
export function StoryRestore({ folderPath }: { folderPath: string }) {
  const { t } = useCreativeT()
  const generation = useDatabaseStore((state) => state.vaultGeneration)
  const [preview, setPreview] = React.useState<StoryRestorePreview | null>(null)
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function attempt(work: (expectedGeneration: number) => Promise<void>) {
    if (generation === null || pending) return
    setPending(true)
    setError(null)
    try {
      await work(generation)
    } catch (caught) {
      // What was shown may no longer be what is on disk: it has to be checked again.
      setPreview(null)
      setError(t("creative.restore.failed", { message: projectErrorText(t, caught) }))
    } finally {
      setPending(false)
    }
  }

  const check = () =>
    attempt(async (expectedGeneration) => {
      setPreview(await previewStoryRestore(expectedGeneration, folderPath))
    })
  const restore = (expectedRevision: string) =>
    attempt(async (expectedGeneration) => {
      try {
        await restoreStoryFile({ expectedGeneration, folderPath, expectedRevision })
      } catch (caught) {
        // The story changed since the preview: when a reason can be named, name it with its files.
        const now = await previewStoryRestore(expectedGeneration, folderPath)
        if (now.blockers.length === 0) throw caught
        setPreview(now)
        return
      }
      await useProjectStore.getState().refresh?.()
    })

  const names = (list: { name: string }[]) => list.map((entry) => entry.name).join(", ")
  const revision = preview?.revision ?? null
  return (
    <div data-testid="story-restore" className="mt-1 space-y-1 text-fg-muted">
      {preview?.blockers.map((blocker) => (
        <div key={blocker.code} role="status">
          <p className="wrap-break-word">
            {t(`creative.restore.blocker.${blocker.code}`, {
              defaultValue: t("creative.restore.blocker.storySchemaUnclear"),
            })}
          </p>
          {blocker.paths.map((path) => (
            <span key={path} className="block break-all">
              {path}
            </span>
          ))}
        </div>
      ))}
      {preview && revision !== null && (
        <div role="status" className="space-y-0.5 wrap-break-word">
          <p>{t(`creative.restore.source.${preview.source}`)}</p>
          <p>{t("creative.restore.levels", { names: names(preview.levels) })}</p>
          <p>{t("creative.restore.formats", { names: names(preview.formats) })}</p>
          <p>{t("creative.restore.properties", { names: names(preview.properties) })}</p>
          {preview.otherProperties.length > 0 && (
            <p>{t("creative.restore.other", { names: preview.otherProperties.join(", ") })}</p>
          )}
        </div>
      )}
      <Button
        size="sm"
        variant="outline"
        className="h-auto min-h-7 whitespace-normal py-1 text-left"
        disabled={pending || generation === null}
        onClick={() => void (revision === null ? check() : restore(revision))}
      >
        {revision === null ? t("creative.restore.check") : t("creative.restore.run")}
      </Button>
      {error && <NoticeLine role="alert" text={error} className="wrap-break-word" />}
    </div>
  )
}
