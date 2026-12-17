import { useEffect, useState } from 'react'
import { useStore } from '../lib/store'
import { Label } from './ui'

type Health = {
  kie_key: boolean
  elevenlabs_key: boolean
  cloner: { config: boolean; llm: string | null; products: number; ffmpeg: boolean; claude: boolean }
}

/**
 * Status: what the local server can see. GenCenter has no settings to type in
 * the browser: keys live in .env on the Mac, next to the server (see SETUP.md).
 */
export function Settings() {
  const { showSettings, toggleSettings, credits, refreshCredits } = useStore()
  const [h, setH] = useState<Health | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!showSettings) return
    void refreshCredits()
    fetch('/api/health')
      .then((r) => r.json())
      .then((j: Health) => setH(j))
      .catch(() => setErr('The GenCenter server is not answering. Is it running? (npm start)'))
  }, [showSettings, refreshCredits])

  if (!showSettings) return null

  const rows: [string, boolean | undefined, string][] = h
    ? [
        ['kie.ai API key', h.kie_key, 'KIE_API_KEY in .env. Needed for every image and video.'],
        ['kie.ai balance', credits !== undefined, credits !== undefined ? `${credits.toLocaleString()} credits` : 'not readable (check the key)'],
        ['ElevenLabs API key', h.elevenlabs_key, 'ELEVENLABS_API_KEY in .env. The Ad Cloner records voiceovers with it.'],
        ['Ad Cloner config', h.cloner.config, 'cloner/config/cloner.json (scripts/setup.sh makes it)'],
        ['Ad Cloner LLM', !!h.cloner.llm && h.cloner.llm !== 'agent', h.cloner.llm ? `llm.provider = ${h.cloner.llm}` : 'not set'],
        ['Claude Code CLI', h.cloner.claude, 'the default thinking model for the Ad Cloner (claude -p)'],
        ['ffmpeg', h.cloner.ffmpeg, 'brew install ffmpeg (needs libass for captions)'],
        ['Products', h.cloner.products > 0, `${h.cloner.products} in library/products`],
      ]
    : []

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-6 pt-[8vh]"
      onClick={() => toggleSettings(false)}
    >
      <div
        className="fadeup flex max-h-[84vh] w-full max-w-lg flex-col overflow-hidden rounded-[4px] border border-line-soft bg-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line-soft px-5 py-3.5">
          <Label>Status</Label>
          <button
            type="button"
            onClick={() => toggleSettings(false)}
            className="text-[18px] leading-none text-ink-faint hover:text-ink"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">
          {err && <p className="text-[12px] text-accent">{err}</p>}
          {!h && !err && <p className="text-[12px] text-ink-faint">Checking…</p>}
          <ul className="flex flex-col gap-2.5">
            {rows.map(([name, ok, note]) => (
              <li key={name} className="flex gap-2.5">
                <span className={ok ? 'text-ok' : 'text-accent'}>{ok ? '✓' : '✕'}</span>
                <div>
                  <div className="text-[13px] text-ink">{name}</div>
                  <div className="text-[11px] leading-snug text-ink-dim">{note}</div>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-[11px] leading-relaxed text-ink-faint">
            Keys live in <span className="mono">.env</span> in the GenCenter folder, never in the browser. After
            changing it, restart the server. SETUP.md walks through everything here.
          </p>
        </div>
      </div>
    </div>
  )
}
