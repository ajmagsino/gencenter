import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { queueTask } from '../../lib/cloner/tasks'
import { useClonerNav } from '../../lib/cloner/store'
import { CLONER_BASE, type Product } from '../../lib/cloner/types'
import { Spinner } from '../ui'

/**
 * Start a new clone: a link (Meta Ad Library, a direct video link, TikTok /
 * Instagram / YouTube via yt-dlp) or a video file, plus the product it's for.
 * The server does the rest: shots, transcript, beats, the script and its fact check.
 */

const MAX_UPLOAD = 1024 * 1024 * 1024 // the local server's cap

const slug = (x: string) =>
  x
    .toLowerCase()
    .replace(/https?:\/\/(www\.)?/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28)

export function NewClone({ onDone }: { onDone: () => void }) {
  const { setProjectId, addPending, refreshIndex } = useClonerNav()
  const [products, setProducts] = useState<Product[]>([])
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [product, setProduct] = useState('')
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [drag, setDrag] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  useEffect(() => {
    fetch(`${CLONER_BASE}/products.json`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j: { products: Product[]; error?: string }) => {
        setProducts(j.products)
        if (!j.products.length) setErr(j.error ?? 'No products yet: add one to library/products (see SETUP.md, step 7)')
      })
      .catch(() => setErr("Couldn't load the product list"))
  }, [])

  const pick = (f: File | undefined | null) => {
    if (!f) return
    if (!f.type.startsWith('video/')) return setErr('That file is not a video')
    if (f.size > MAX_UPLOAD) return setErr(`That file is ${Math.round(f.size / 1e6)} MB; the limit is 1 GB.`)
    setErr(null)
    setFile(f)
    setUrl('')
  }

  const start = async () => {
    const p = products.find((x) => x.code === product)
    if (!p) return setErr('Pick the product this clone is for')
    if (!file && !/^https?:\/\//.test(url.trim())) return setErr('Paste a link or drop a video file')
    setBusy(true)
    setErr(null)
    try {
      const day = new Date().toISOString().slice(0, 10)
      const src = file ? file.name.replace(/\.[a-z0-9]+$/i, '') : url.trim()
      const pid = `${day}_${slug(p.name)}_${slug(src) || 'ad'}-${Math.random().toString(36).slice(2, 6)}`
      const payload: Record<string, unknown> = { project_id: pid, product: p.code, title: title.trim() || undefined }
      if (file) {
        const name = file.name.replace(/[^A-Za-z0-9._-]+/g, '_')
        const r = await fetch(`/api/cloner/upload?project=${encodeURIComponent(pid)}&name=${encodeURIComponent(name)}`, {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'video/mp4' },
          body: file,
        })
        const j = (await r.json().catch(() => ({}))) as { upload_path?: string; error?: string }
        if (!r.ok || !j.upload_path) throw new Error(`Upload failed: ${j.error ?? `HTTP ${r.status}`}`)
        payload.upload_path = j.upload_path
        payload.upload_name = file.name
      } else {
        payload.source_url = url.trim()
      }
      await queueTask(pid, 'new_project', payload)
      addPending(pid)
      setProjectId(pid)
      void refreshIndex()
      onDone()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const sel = products.find((x) => x.code === product)
  return (
    <div className="flex flex-col gap-2.5 rounded-[3px] border border-ink p-2.5">
      <div className="text-[12px] font-semibold text-ink">New clone</div>
      <input
        value={url}
        onChange={(e) => {
          setUrl(e.target.value)
          if (e.target.value) setFile(null)
        }}
        placeholder="Paste a link: Meta Ad Library, TikTok, or a video URL"
        className="w-full rounded-[3px] border border-line-soft bg-panel-2 px-2 py-1.5 text-[12px] text-ink focus:border-ink focus:outline-none"
      />
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          pick(e.dataTransfer.files?.[0])
        }}
        onClick={() => picker.current?.click()}
        className={clsx(
          'cursor-pointer rounded-[3px] border border-dashed px-2 py-3 text-center text-[11px]',
          drag ? 'border-ink text-ink' : 'border-line-soft text-ink-faint hover:border-ink',
        )}
      >
        {file ? (
          <span className="text-ink">
            {file.name} · {Math.round(file.size / 1e6)} MB
          </span>
        ) : (
          'or drop a video file here'
        )}
        <input ref={picker} type="file" accept="video/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>
      <select
        value={product}
        onChange={(e) => setProduct(e.target.value)}
        className="w-full rounded-[3px] border border-line-soft bg-panel px-2 py-1.5 text-[12px]"
      >
        <option value="">Our product…</option>
        {products.map((p) => (
          <option key={p.code} value={p.code}>
            {p.name}{p.brand ? ` · ${p.brand}` : ''}
          </option>
        ))}
      </select>
      {sel && !sel.sayable && (
        <p className="text-[10px] leading-snug text-warn">
          {sel.name} has no SAYABLE.md (the outcome lines you stand behind), so the copywriter can only use label facts and
          the copy comes out flatter. See SETUP.md, step 7.
        </p>
      )}
      {sel && !sel.has_pack && (
        <p className="text-[10px] leading-snug text-warn">
          {sel.name} has no pack.png, so start frames can't show your real pack.
        </p>
      )}
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Name (optional)"
        className="w-full rounded-[3px] border border-line-soft bg-panel-2 px-2 py-1.5 text-[12px] text-ink focus:border-ink focus:outline-none"
      />
      {err && <p className="text-[11px] leading-snug text-accent">{err}</p>}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void start()}
          className="flex items-center gap-1.5 rounded-[3px] bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-ink disabled:opacity-40"
        >
          {busy && <Spinner className="h-3 w-3" />}
          {busy ? (file ? 'Uploading…' : 'Starting…') : 'Start the clone'}
        </button>
        <button type="button" className="text-[11px] text-ink-faint underline" onClick={onDone}>
          cancel
        </button>
      </div>
      <p className="text-[10px] leading-snug text-ink-faint">
        GenCenter downloads it, finds every cut, reads each shot, transcribes the voiceover, maps the beats and writes your
        script with a fact check. About 10–20 minutes; it lands on Script review. Nothing is generated on kie.ai until you
        approve the script.
      </p>
    </div>
  )
}
