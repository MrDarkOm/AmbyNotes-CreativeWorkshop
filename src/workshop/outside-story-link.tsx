import { useCreativeT } from "../locales/i18n"

export function OutsideStoryLink({ count, onShow }: { count: number; onShow: () => void }) {
  const { t } = useCreativeT()
  if (count <= 0) return null
  return (
    <button
      type="button"
      onClick={onShow}
      className="w-fit rounded px-2 py-1 text-left text-xs text-fg-muted hover:text-fg hover:underline focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-focus"
    >
      {t("creative.workshop.outsideStory", { count })}
    </button>
  )
}
