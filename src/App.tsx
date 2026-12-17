import { useEffect } from 'react'
import { useStore } from './lib/store'
import { Header } from './components/Header'
import { ControlRail } from './components/ControlRail'
import { Stage } from './components/Stage'
import { Inspector } from './components/Inspector'
import { AdCloner } from './components/cloner/AdCloner'
import { Settings } from './components/Settings'
import { Spinner } from './components/ui'

export default function App() {
  const { ready, bootError, boot, selectedId, railMode } = useStore()

  useEffect(() => {
    void boot()
  }, [boot])

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center gap-2 bg-canvas text-ink-faint">
        <Spinner className="h-4 w-4" />
        <span className="mono text-[12px]">starting…</span>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <Header />

      {bootError && (
        <div className="border-b border-line-soft bg-accent-soft px-5 py-2.5">
          <p className="text-[12px] text-accent">
            {bootError}. It is showing empty, and anything you generate may not be saved. Check the
            GenCenter server is running (npm start), then reload.
          </p>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        <ControlRail />
        {railMode === 'cloner' ? (
          <AdCloner />
        ) : (
          <>
            <Stage />
            {selectedId && <Inspector />}
          </>
        )}
      </div>

      <Settings />
    </div>
  )
}
