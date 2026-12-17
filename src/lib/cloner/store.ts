import { create } from 'zustand'
import { CLONER_BASE, type ClonerIndex } from './types'

/**
 * Which Ad Cloner project is open, shared by the rail (project list) and the
 * main view. Starts from ?cloner=<id> (a shareable link to a project), then the
 * last one opened in this browser, then the newest.
 */

const LS_KEY = 'adcloner.project'

function initial(): string | null {
  try {
    const q = new URLSearchParams(window.location.search).get('cloner')
    if (q) return q
    return localStorage.getItem(LS_KEY)
  } catch {
    return null
  }
}

type ClonerNav = {
  projectId: string | null
  /** Projects started in this browser that the server hasn't listed yet. */
  pending: string[]
  addPending: (id: string) => void
  index: ClonerIndex | null
  indexError: string | null
  setProjectId: (id: string) => void
  refreshIndex: () => Promise<void>
}

export const useClonerNav = create<ClonerNav>((set, get) => ({
  projectId: initial(),
  pending: [],
  addPending(id) {
    set((s) => ({ pending: [...s.pending, id] }))
  },
  index: null,
  indexError: null,
  setProjectId(id) {
    set({ projectId: id })
    try {
      localStorage.setItem(LS_KEY, id)
      const u = new URL(window.location.href)
      u.searchParams.set('cloner', id)
      window.history.replaceState(null, '', u)
    } catch {
      /* private window: just not remembered */
    }
  },
  async refreshIndex() {
    try {
      const r = await fetch(`${CLONER_BASE}/index.json`, { cache: 'no-store' })
      if (!r.ok) throw new Error(`index.json: HTTP ${r.status}`)
      const ix = (await r.json()) as ClonerIndex
      const cur = get().projectId
      const valid = ix.projects.some((p) => p.id === cur) || (!!cur && get().pending.includes(cur))
      set({ index: ix, indexError: null, ...(valid ? {} : { projectId: ix.projects[0]?.id ?? null }) })
    } catch (e) {
      set({ indexError: (e as Error).message })
    }
  },
}))
