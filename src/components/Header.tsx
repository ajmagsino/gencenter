import { useStore } from '../lib/store'
import { Button } from './ui'

export function Header() {
  const { credits, theme, setTheme, toggleSettings, batches, currentBatchId } = useStore()
  const batch = batches.find((b) => b.id === currentBatchId)

  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-line-soft bg-panel px-5 py-3">
      <div className="flex items-baseline gap-2.5">
        <span className="mono text-[13px] font-bold tracking-[0.18em] uppercase text-ink">
          GENCENTER
        </span>
        <span className="truncate text-[12px] text-ink-faint">
          / {batch?.title ?? 'untitled batch'}
        </span>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <span
          className="mono rounded-[3px] border border-line-soft px-2 py-1 text-[10px] text-ink"
          title="kie.ai credit balance"
        >
          {credits !== undefined ? `${credits.toLocaleString()} cr` : '— cr'}
        </span>

        <Button
          size="sm"
          variant="ghost"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          title="Toggle theme"
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? '☾' : '☀'}
        </Button>

        <Button size="sm" variant="outline" onClick={() => toggleSettings()}>
          Status
        </Button>
      </div>
    </header>
  )
}
