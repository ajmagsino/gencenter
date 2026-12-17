import { useCallback, useEffect, useRef, useState } from 'react'
import { CLONER_BASE, type ClonerProject } from './types'

/**
 * Ad Cloner jobs. The browser queues a task on the local GenCenter server
 * (POST /api/cloner/tasks); the server runs it through the cloner engine, one
 * task per project at a time, and keeps its progress. project.json (served at
 * /cloner-data/<project>/) is the result, so while anything is queued or
 * running we re-read it every few seconds.
 */

export type TaskKind =
  | 'approve'
  | 'pick_voice'
  | 'frames'
  | 'clips'
  | 'cut'
  | 'retime'
  | 'music'
  | 'review'
  | 'edit'
  | 'fix'
  | 'nudge'
  | 'settings'
  | 'resolve'
  | 'package'
  | 'restore'
  | 'unpin'
  | 'new_project'
export type TaskStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'

export type CloneTask = {
  id: string
  project_id: string
  kind: TaskKind
  payload: Record<string, unknown>
  status: TaskStatus
  progress: string | null
  result: Record<string, unknown> | null
  error: string | null
  created_at: string
  updated_at: string
}

const POLL_MS = 3000

/** Queues one Ad Cloner task on the local server. */
export async function queueTask(projectId: string, kind: TaskKind, payload: Record<string, unknown> = {}) {
  const r = await fetch('/api/cloner/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project_id: projectId, kind, payload }),
  })
  const j = (await r.json().catch(() => ({}))) as { error?: string }
  if (!r.ok) throw new Error(j.error ?? `Could not queue the task (HTTP ${r.status})`)
  return j as CloneTask
}

export function useClonerProject(projectId: string | null) {
  const [project, setProject] = useState<ClonerProject | null>(null)
  const [tasks, setTasks] = useState<CloneTask[]>([])
  const [error, setError] = useState<string | null>(null)
  const lastSig = useRef('')

  const reload = useCallback(async () => {
    if (!projectId) return
    try {
      const r = await fetch(`${CLONER_BASE}/${projectId}/project.json`, { cache: 'no-store' })
      if (!r.ok) throw new Error(`project.json: HTTP ${r.status}`)
      setProject((await r.json()) as ClonerProject)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [projectId])

  const refreshTasks = useCallback(async () => {
    if (!projectId) return
    const r = await fetch(`/api/cloner/tasks?project=${encodeURIComponent(projectId)}`, { cache: 'no-store' }).catch(() => null)
    if (!r?.ok) return
    const rows = (await r.json()) as CloneTask[]
    setTasks(rows)
    // Any change in a task's status or progress can mean new files: re-read the project.
    const sig = rows.map((t) => `${t.id}:${t.status}:${t.progress}`).join('|')
    if (sig !== lastSig.current) {
      lastSig.current = sig
      void reload()
    }
  }, [projectId, reload])

  useEffect(() => {
    void reload()
    void refreshTasks()
  }, [reload, refreshTasks])

  const busy = tasks.some((t) => t.status === 'queued' || t.status === 'running')
  useEffect(() => {
    const iv = setInterval(() => {
      void refreshTasks()
      if (busy) void reload()
    }, busy ? POLL_MS : POLL_MS * 4)
    return () => clearInterval(iv)
  }, [busy, refreshTasks, reload])

  const queue = useCallback(
    async (kind: TaskKind, payload: Record<string, unknown> = {}) => {
      if (!projectId) throw new Error('Open a project first')
      await queueTask(projectId, kind, payload)
      await refreshTasks()
    },
    [projectId, refreshTasks],
  )

  const cancel = useCallback(
    async (id: string) => {
      await fetch(`/api/cloner/tasks/${id}/cancel`, { method: 'POST' })
      await refreshTasks()
    },
    [refreshTasks],
  )

  return { project, tasks, error, queue, cancel, canRun: true, busy }
}

/** Is a task of this kind (optionally for this shot) queued or running? */
export function pending(tasks: CloneTask[], kind: TaskKind, shot?: string): CloneTask | undefined {
  return tasks.find(
    (t) =>
      t.kind === kind &&
      (t.status === 'queued' || t.status === 'running') &&
      (!shot || !Array.isArray(t.payload.shots) || (t.payload.shots as string[]).includes(shot)),
  )
}
