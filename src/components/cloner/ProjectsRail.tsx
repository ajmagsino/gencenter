import { useEffect, useState } from 'react'
import { NewClone } from './NewClone'
import clsx from 'clsx'
import { useClonerNav } from '../../lib/cloner/store'
import { CLONER_BASE } from '../../lib/cloner/types'

/** The Ad Cloner's project list, in the left rail. Click to switch projects. */
export function ProjectsRail() {
  const { index, projectId, setProjectId, refreshIndex } = useClonerNav()

  useEffect(() => {
    void refreshIndex()
    const iv = setInterval(() => void refreshIndex(), 15000)
    return () => clearInterval(iv)
  }, [refreshIndex])

  const projects = index?.projects ?? []
  const [adding, setAdding] = useState(false)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <div className="label">Projects</div>
        <span className="mono text-[10px] text-ink-faint">{projects.length}</span>
      </div>
      {adding ? (
        <NewClone onDone={() => setAdding(false)} />
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="rounded-[3px] border border-dashed border-line-soft px-2 py-2 text-[12px] font-medium text-ink hover:border-ink"
        >
          + New clone
        </button>
      )}
      {projects.length === 0 && <p className="text-[12px] text-ink-faint">No projects yet.</p>}
      <ul className="flex flex-col gap-1.5">
        {projects.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => setProjectId(p.id)}
              className={clsx(
                'flex w-full gap-2.5 rounded-[3px] border p-2 text-left transition-colors',
                p.id === projectId ? 'border-ink bg-panel-2' : 'border-line-soft hover:border-ink',
              )}
            >
              {p.thumb ? (
                <img src={`${CLONER_BASE}/${p.thumb}`} alt="" className="h-[52px] w-[29px] shrink-0 rounded-[2px] object-cover" />
              ) : (
                <div className="h-[52px] w-[29px] shrink-0 rounded-[2px] bg-panel-2" />
              )}
              <div className="min-w-0">
                <div className="line-clamp-2 text-[12px] leading-snug font-medium text-ink">{p.title}</div>
                <div className="mono mt-0.5 truncate text-[10px] text-ink-faint">{p.product}</div>
                <div className="mt-0.5 truncate text-[10px] text-ink-dim">{p.status}</div>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
