#!/usr/bin/env node
/**
 * GenCenter local server. One process, no dependencies (Node 20+), runs on your Mac.
 *
 *   /api/kie              proxy to kie.ai. Your API key stays here, never in the browser.
 *   /api/kie/upload       upload a reference file to kie.ai
 *   /api/library/...      your generation history (JSON on disk, in data/library/)
 *   /media/...            finished images and videos, copied out of kie.ai before they expire
 *   /api/cloner/...       Ad Cloner job queue (runs cloner/scripts/adcloner/gencenter.py)
 *   /cloner-data/...      Ad Cloner project files (frames, clips, cuts) and the project index
 *   everything else       the built web app (dist/)
 *
 * Config comes from .env in the repo root (see .env.example).
 */
import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
loadEnv(path.join(ROOT, '.env'))

const PORT = Number(process.env.PORT || 5180)
const HOST = process.env.HOST || '127.0.0.1'
const DATA = path.resolve(ROOT, process.env.GENCENTER_DATA || 'data')
const DIST = path.join(ROOT, 'dist')
const CLONER = path.join(ROOT, 'cloner')
const CLONER_CONFIG = process.env.ADCLONER_CONFIG
  ? path.resolve(ROOT, process.env.ADCLONER_CONFIG)
  : path.join(CLONER, 'config', 'cloner.json')
const PYTHON = process.env.GENCENTER_PYTHON || 'python3'
const MAX_PARALLEL_TASKS = Number(process.env.CLONER_PARALLEL_TASKS || 2)

const KIE_API = 'https://api.kie.ai'
const KIE_UPLOAD = 'https://kieai.redpandaai.co'
/** Only these kie.ai endpoints can be reached through the proxy. */
const KIE_ALLOWED = {
  '/api/v1/jobs/createTask': 'POST',
  '/api/v1/jobs/recordInfo': 'GET',
  '/api/v1/veo/generate': 'POST',
  '/api/v1/veo/record-info': 'GET',
  '/api/v1/chat/credit': 'GET',
  '/api/file-url-upload': 'POST',
}

const LIB = path.join(DATA, 'library')
const MEDIA = path.join(DATA, 'media')
const UPLOADS = path.join(DATA, 'uploads')
const TASKS_FILE = path.join(DATA, 'cloner-tasks.json')
for (const d of [LIB, MEDIA, UPLOADS]) fs.mkdirSync(d, { recursive: true })

// ------------------------------------------------------------------ helpers

function loadEnv(file) {
  if (!fs.existsSync(file)) return
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || !line.includes('=')) continue
    const i = line.indexOf('=')
    const k = line.slice(0, i).trim()
    const v = line.slice(i + 1).trim().replace(/^["']|["']$/g, '')
    if (!(k in process.env)) process.env[k] = v
  }
}

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' || Buffer.isBuffer(body) ? 'text/plain; charset=utf-8' : 'application/json',
    'Cache-Control': 'no-store',
    ...headers,
  })
  res.end(data)
}

async function readBody(req, limit = 5 * 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > limit) throw Object.assign(new Error('Request body too large'), { status: 413 })
    chunks.push(c)
  }
  return Buffer.concat(chunks)
}

async function readJson(req) {
  const b = await readBody(req)
  return b.length ? JSON.parse(b.toString('utf8')) : {}
}

/** Streams a request body to a file (for big uploads). */
function bodyToFile(req, file, limit) {
  return new Promise((resolve, reject) => {
    let size = 0
    const out = fs.createWriteStream(file)
    req.on('data', (c) => {
      size += c.length
      if (size > limit) {
        req.destroy()
        out.destroy()
        fs.rm(file, { force: true }, () => {})
        reject(Object.assign(new Error(`File too large (max ${Math.round(limit / 1e6)} MB)`), { status: 413 }))
      }
    })
    req.pipe(out)
    out.on('finish', () => resolve(size))
    out.on('error', reject)
    req.on('error', reject)
  })
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.srt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.zip': 'application/zip',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml',
  '.fcpxml': 'application/xml',
  '.edl': 'text/plain; charset=utf-8',
}

/** Resolves `rel` under `base`, refusing anything that escapes it. */
function safeJoin(base, rel) {
  const p = path.resolve(base, '.' + path.sep + decodeURIComponent(rel))
  return p === base || p.startsWith(base + path.sep) ? p : null
}

/** Serves a file with HTTP range support, so video scrubbing works. */
async function serveFile(req, res, file, cache = 'no-cache') {
  let st
  try {
    st = await fsp.stat(file)
  } catch {
    return send(res, 404, 'Not found')
  }
  if (!st.isFile()) return send(res, 404, 'Not found')
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
  const range = req.headers.range
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cache }
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range)
    let start = m && m[1] ? Number(m[1]) : 0
    let end = m && m[2] ? Number(m[2]) : st.size - 1
    if (m && !m[1] && m[2]) {
      start = st.size - Number(m[2])
      end = st.size - 1
    }
    if (start >= st.size || end >= st.size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}` })
      return res.end()
    }
    res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 })
    return fs.createReadStream(file, { start, end }).pipe(res)
  }
  res.writeHead(200, { ...base, 'Content-Length': st.size })
  if (req.method === 'HEAD') return res.end()
  fs.createReadStream(file).pipe(res)
}

// ------------------------------------------------------------------ JSON store

/** A tiny JSON-file table. Single process, so writes are serialized here. */
class Table {
  constructor(name) {
    this.file = path.join(LIB, `${name}.json`)
    this.rows = new Map()
    if (fs.existsSync(this.file)) {
      for (const r of JSON.parse(fs.readFileSync(this.file, 'utf8'))) this.rows.set(r.id, r)
    }
    this.timer = null
  }
  list() {
    return [...this.rows.values()].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
  }
  get(id) {
    return this.rows.get(id)
  }
  put(row) {
    this.rows.set(row.id, row)
    this.save()
  }
  patch(id, patch) {
    const r = this.rows.get(id)
    if (!r) return undefined
    const next = { ...r, ...patch }
    for (const [k, v] of Object.entries(patch)) if (v === null) delete next[k]
    this.rows.set(id, next)
    this.save()
    return next
  }
  delete(id) {
    this.rows.delete(id)
    this.save()
  }
  save() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), 150)
  }
  flush() {
    clearTimeout(this.timer)
    const tmp = this.file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify([...this.rows.values()]))
    fs.renameSync(tmp, this.file)
  }
}

const tables = { generations: new Table('generations'), batches: new Table('batches'), presets: new Table('presets') }
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    for (const t of Object.values(tables)) t.flush()
    flushTasks()
    process.exit(0)
  })
}

const TERMINAL = ['success', 'fail', 'cancelled']

async function library(req, res, parts, url) {
  const [table, id] = parts
  if (table === 'pending' && req.method === 'GET') {
    return send(res, 200, tables.generations.list().filter((g) => !TERMINAL.includes(g.state)))
  }
  if (table === 'media' && id && req.method === 'POST') return persistMedia(req, res, id)
  const t = tables[table]
  if (!t) return send(res, 404, { error: 'unknown table' })
  if (!id) {
    if (req.method !== 'GET') return send(res, 405, { error: 'method' })
    const limit = Number(url.searchParams.get('limit') || 500)
    const offset = Number(url.searchParams.get('offset') || 0)
    return send(res, 200, t.list().slice(offset, offset + limit))
  }
  if (req.method === 'GET') return t.get(id) ? send(res, 200, t.get(id)) : send(res, 404, { error: 'not found' })
  if (req.method === 'PUT') {
    const row = await readJson(req)
    t.put({ ...row, id })
    return send(res, 200, { ok: true })
  }
  if (req.method === 'PATCH') {
    const row = t.patch(id, await readJson(req))
    return send(res, 200, row ?? { ok: false })
  }
  if (req.method === 'DELETE') {
    const row = t.get(id)
    t.delete(id)
    if (table === 'generations' && row?.mediaFile) await fsp.rm(path.join(MEDIA, row.mediaFile), { force: true })
    return send(res, 200, { ok: true })
  }
  return send(res, 405, { error: 'method' })
}

const EXT_OF = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
}

/** Copies a finished result out of kie.ai (its links expire) into data/media. */
async function persistMedia(req, res, id) {
  const { sourceUrl } = await readJson(req)
  if (!/^https:\/\//.test(sourceUrl ?? '')) return send(res, 400, { error: 'sourceUrl must be https' })
  try {
    const r = await fetch(sourceUrl)
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const type = (r.headers.get('content-type') || '').split(';')[0].trim()
    const ext = EXT_OF[type] || path.extname(new URL(sourceUrl).pathname).toLowerCase() || '.bin'
    const name = `${id.replace(/[^a-zA-Z0-9-]/g, '')}${ext}`
    const tmp = path.join(MEDIA, name + '.part')
    await fsp.writeFile(tmp, Buffer.from(await r.arrayBuffer()))
    await fsp.rename(tmp, path.join(MEDIA, name))
    tables.generations.patch(id, { mediaFile: name })
    return send(res, 200, { mediaUrl: `/media/${name}`, mimeType: type || undefined, persisted: true })
  } catch (e) {
    return send(res, 200, { mediaUrl: sourceUrl, persisted: false, error: String(e.message || e) })
  }
}

// ------------------------------------------------------------------ kie.ai proxy

function kieKey() {
  return process.env.KIE_API_KEY || ''
}

async function kieProxy(req, res) {
  const key = kieKey()
  if (!key) return send(res, 200, { code: 500, msg: 'KIE_API_KEY is not set in .env (see SETUP.md)', data: null })
  const p = await readJson(req)
  const expected = KIE_ALLOWED[p.path ?? '']
  if (!expected) return send(res, 200, { code: 403, msg: `Path not allowed: ${p.path}`, data: null })
  const method = String(p.method || 'GET').toUpperCase()
  if (method !== expected) return send(res, 200, { code: 405, msg: `${p.path} expects ${expected}`, data: null })
  const url = new URL(p.path, p.host === 'upload' ? KIE_UPLOAD : KIE_API)
  for (const [k, v] of Object.entries(p.query ?? {})) url.searchParams.set(k, String(v))
  try {
    const r = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      body: method === 'POST' ? JSON.stringify(p.body ?? {}) : undefined,
    })
    return send(res, 200, await r.text(), { 'Content-Type': 'application/json' })
  } catch (e) {
    return send(res, 200, { code: 502, msg: `Could not reach kie.ai: ${e.message}`, data: null })
  }
}

/** Raw file body in, kie.ai file-stream upload out. Name in ?name=, type in Content-Type. */
async function kieUpload(req, res, url) {
  const key = kieKey()
  if (!key) return send(res, 200, { code: 500, msg: 'KIE_API_KEY is not set in .env', data: null })
  const name = (url.searchParams.get('name') || 'reference').replace(/[^\w.-]+/g, '_')
  const type = req.headers['content-type'] || 'application/octet-stream'
  try {
    const buf = await readBody(req, 200 * 1024 * 1024)
    const form = new FormData()
    form.append('file', new Blob([buf], { type }), name)
    form.append('uploadPath', 'gencenter')
    const r = await fetch(`${KIE_UPLOAD}/api/file-stream-upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    })
    return send(res, 200, await r.text(), { 'Content-Type': 'application/json' })
  } catch (e) {
    return send(res, e.status || 200, { code: e.status || 502, msg: `Upload failed: ${e.message}`, data: null })
  }
}

// ------------------------------------------------------------------ Ad Cloner

function readClonerConfig() {
  try {
    return JSON.parse(fs.readFileSync(CLONER_CONFIG, 'utf8'))
  } catch {
    return null
  }
}

function clonerPath(key, fallback) {
  const cfg = readClonerConfig()
  let v = fallback
  if (cfg) {
    if (key === 'projects') v = cfg.projects_dir ?? fallback
    if (key === 'products') v = cfg.library?.products ?? fallback
  }
  v = v.replace(/^~(?=\/)/, process.env.HOME || '~')
  return path.isAbsolute(v) ? v : path.resolve(CLONER, v)
}

const projectsDir = () => clonerPath('projects', '../data/cloner/projects')
const productsDir = () => clonerPath('products', '../library/products')

function projectStatus(p) {
  for (const s of p.steps ?? []) if (s.status !== 'done') return `${s.label}: ${s.status === 'review' ? 'needs review' : s.status}`
  return 'done'
}

async function clonerIndex() {
  const dir = projectsDir()
  const out = []
  let names = []
  try {
    names = await fsp.readdir(dir)
  } catch {
    /* no projects yet */
  }
  for (const id of names) {
    try {
      const p = JSON.parse(await fsp.readFile(path.join(dir, id, 'project.json'), 'utf8'))
      const sh = p.shots?.[1] ?? p.shots?.[0]
      out.push({
        id,
        title: p.title,
        created: p.created,
        product: p.product?.name ?? '',
        thumb: sh?.first ? `${id}/${sh.first}` : '',
        status: p.intake && !p.intake.done ? (p.intake.error ? 'setup failed' : 'setting up…') : projectStatus(p),
      })
    } catch {
      /* not a project */
    }
  }
  out.sort((a, b) => String(b.created).localeCompare(String(a.created)) || b.id.localeCompare(a.id))
  // Projects whose new_project task is queued but hasn't created a folder yet.
  for (const t of tasks) {
    if (t.kind === 'new_project' && !out.some((p) => p.id === t.project_id) && (t.status === 'queued' || t.status === 'running')) {
      out.unshift({ id: t.project_id, title: t.payload.title || 'New clone', created: t.created_at, product: t.payload.product, thumb: '', status: 'queued' })
    }
  }
  return { projects: out }
}

async function clonerProducts() {
  const dir = productsDir()
  const out = []
  let names = []
  try {
    names = await fsp.readdir(dir)
  } catch {
    return { products: [], error: `No product library at ${dir}` }
  }
  for (const folder of names.sort()) {
    const pd = path.join(dir, folder)
    if (!fs.existsSync(path.join(pd, 'PRODUCT.md'))) continue
    let meta = {}
    try {
      meta = JSON.parse(await fsp.readFile(path.join(pd, 'product.json'), 'utf8'))
    } catch {
      /* optional */
    }
    out.push({
      code: folder,
      name: meta.name || folder,
      brand: meta.brand || '',
      sayable: fs.existsSync(path.join(pd, 'SAYABLE.md')),
      has_pack: fs.existsSync(path.join(pd, 'pack.png')),
      thumb: fs.existsSync(path.join(pd, 'pack.png')) ? `_products/${folder}/pack.png` : '',
    })
  }
  return { products: out }
}

// ---- task queue (persisted to data/cloner-tasks.json)

let tasks = []
try {
  tasks = JSON.parse(fs.readFileSync(TASKS_FILE, 'utf8'))
  for (const t of tasks) {
    if (t.status === 'running') Object.assign(t, { status: 'error', error: 'The GenCenter server restarted while this ran. Press the button again: finished work is kept.' })
  }
} catch {
  tasks = []
}
let taskTimer = null
function saveTasks() {
  clearTimeout(taskTimer)
  taskTimer = setTimeout(flushTasks, 200)
}
function flushTasks() {
  clearTimeout(taskTimer)
  tasks = tasks.slice(-2000)
  fs.writeFileSync(TASKS_FILE + '.tmp', JSON.stringify(tasks))
  fs.renameSync(TASKS_FILE + '.tmp', TASKS_FILE)
}

const running = new Map() // task id -> child process

function pump() {
  if (running.size >= MAX_PARALLEL_TASKS) return
  const busy = new Set(tasks.filter((t) => t.status === 'running').map((t) => t.project_id))
  const next = tasks.find((t) => t.status === 'queued' && !busy.has(t.project_id))
  if (!next) return
  runTask(next)
  pump()
}

function runTask(t) {
  const now = new Date().toISOString()
  Object.assign(t, { status: 'running', progress: 'starting…', updated_at: now })
  saveTasks()
  const pf = path.join(DATA, 'cloner-payloads', `${t.id}.json`)
  fs.mkdirSync(path.dirname(pf), { recursive: true })
  fs.writeFileSync(pf, JSON.stringify(t.payload ?? {}))
  const logDir = path.join(DATA, 'cloner-logs')
  fs.mkdirSync(logDir, { recursive: true })
  const logFile = fs.createWriteStream(path.join(logDir, `${t.id}.log`))
  const env = {
    ...process.env,
    PYTHONPATH: path.join(CLONER, 'scripts'),
    PYTHONUNBUFFERED: '1',
    ADCLONER_CONFIG: CLONER_CONFIG,
    PATH: `${process.env.PATH || ''}:/opt/homebrew/bin:/usr/local/bin:${process.env.HOME}/.local/bin`,
  }
  const child = spawn(PYTHON, ['-m', 'adcloner.gencenter', t.project_id, t.kind, pf], {
    cwd: path.join(CLONER, 'scripts'),
    env,
  })
  running.set(t.id, child)
  let stdout = ''
  let errTail = ''
  child.stdout.on('data', (c) => {
    stdout += c
    logFile.write(c)
  })
  child.stderr.on('data', (c) => {
    logFile.write(c)
    errTail = (errTail + c).slice(-4000)
    const lines = String(c).split('\n').map((l) => l.trim()).filter(Boolean)
    const last = lines.at(-1)
    if (last && !/^(Traceback|File |\s)/.test(last)) {
      t.progress = last.replace(/^\d\d:\d\d:\d\d\s+/, '').slice(0, 140)
      t.updated_at = new Date().toISOString()
      saveTasks()
    }
  })
  child.on('close', (code) => {
    running.delete(t.id)
    logFile.end()
    fs.rm(pf, { force: true }, () => {})
    let out = null
    for (const line of stdout.trim().split('\n').reverse()) {
      try {
        out = JSON.parse(line)
        break
      } catch {
        /* keep looking */
      }
    }
    if (t.status === 'cancelled') {
      /* stopped by the user */
    } else if (code === 0 && out?.ok) {
      Object.assign(t, { status: 'done', result: out.result ?? {}, progress: null })
    } else {
      const err = out?.error || errTail.trim().split('\n').slice(-3).join(' ') || `exited with code ${code}`
      Object.assign(t, { status: 'error', error: err.slice(0, 800), progress: null })
    }
    t.updated_at = new Date().toISOString()
    saveTasks()
    pump()
  })
  child.on('error', (e) => {
    running.delete(t.id)
    Object.assign(t, { status: 'error', error: `Could not start ${PYTHON}: ${e.message}`, progress: null })
    saveTasks()
    pump()
  })
}

const KINDS = new Set([
  'new_project', 'approve', 'pick_voice', 'frames', 'clips', 'retime', 'music', 'cut', 'settings',
  'review', 'fix', 'edit', 'nudge', 'restore', 'unpin', 'resolve', 'package',
])

async function cloner(req, res, parts, url) {
  const [what, id, action] = parts
  if (what === 'tasks' && !id && req.method === 'GET') {
    const pid = url.searchParams.get('project')
    const list = tasks.filter((t) => !pid || t.project_id === pid).slice(-30).reverse()
    return send(res, 200, list)
  }
  if (what === 'tasks' && !id && req.method === 'POST') {
    const b = await readJson(req)
    if (!KINDS.has(b.kind)) return send(res, 400, { error: `Unknown task kind: ${b.kind}` })
    if (!/^[a-z0-9][a-z0-9._-]{2,80}$/.test(b.project_id ?? '')) return send(res, 400, { error: 'Bad project id' })
    if (!readClonerConfig()) return send(res, 400, { error: 'The Ad Cloner is not set up: cloner/config/cloner.json is missing (see SETUP.md, step 6).' })
    const now = new Date().toISOString()
    const t = {
      id: crypto.randomUUID(),
      project_id: b.project_id,
      kind: b.kind,
      payload: b.payload ?? {},
      status: 'queued',
      progress: null,
      result: null,
      error: null,
      created_at: now,
      updated_at: now,
    }
    tasks.push(t)
    saveTasks()
    pump()
    return send(res, 200, t)
  }
  if (what === 'tasks' && id && action === 'cancel' && req.method === 'POST') {
    const t = tasks.find((x) => x.id === id)
    if (!t) return send(res, 404, { error: 'not found' })
    if (t.status === 'queued') Object.assign(t, { status: 'cancelled' })
    else if (t.status === 'running') {
      t.status = 'cancelled'
      running.get(t.id)?.kill('SIGTERM')
    }
    saveTasks()
    return send(res, 200, t)
  }
  if (what === 'upload' && req.method === 'POST') {
    const pid = url.searchParams.get('project') || ''
    if (!/^[a-z0-9][a-z0-9._-]{2,80}$/.test(pid)) return send(res, 400, { error: 'Bad project id' })
    const name = (url.searchParams.get('name') || 'reference.mp4').replace(/[^\w.-]+/g, '_')
    const dir = path.join(UPLOADS, pid)
    await fsp.mkdir(dir, { recursive: true })
    const file = path.join(dir, name)
    try {
      await bodyToFile(req, file, 1024 * 1024 * 1024)
    } catch (e) {
      return send(res, e.status || 500, { error: e.message })
    }
    return send(res, 200, { upload_path: file })
  }
  if (what === 'status' && req.method === 'GET') return send(res, 200, await health())
  return send(res, 404, { error: 'not found' })
}

async function clonerData(req, res, rel) {
  if (rel === 'index.json') return send(res, 200, await clonerIndex())
  if (rel === 'products.json') return send(res, 200, await clonerProducts())
  if (rel.startsWith('_products/')) {
    const f = safeJoin(productsDir(), rel.slice('_products/'.length))
    return f ? serveFile(req, res, f) : send(res, 403, 'Forbidden')
  }
  const f = safeJoin(projectsDir(), rel)
  if (!f || path.basename(f).startsWith('.')) return send(res, 403, 'Forbidden')
  return serveFile(req, res, f)
}

// ------------------------------------------------------------------ health

function which(bin) {
  const dirs = `${process.env.PATH || ''}:/opt/homebrew/bin:/usr/local/bin:${process.env.HOME}/.local/bin`.split(':')
  return dirs.some((d) => d && fs.existsSync(path.join(d, bin)))
}

async function health() {
  const cfg = readClonerConfig()
  const products = await clonerProducts()
  return {
    ok: true,
    kie_key: !!kieKey(),
    elevenlabs_key: !!process.env.ELEVENLABS_API_KEY,
    cloner: {
      config: !!cfg,
      llm: cfg?.llm?.provider ?? null,
      products: products.products.length,
      ffmpeg: which('ffmpeg'),
      claude: which('claude'),
    },
  }
}

// ------------------------------------------------------------------ router

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const p = url.pathname
  try {
    if (p === '/api/health') return send(res, 200, await health())
    if (p === '/api/kie' && req.method === 'POST') return await kieProxy(req, res)
    if (p === '/api/kie/upload' && req.method === 'POST') return await kieUpload(req, res, url)
    if (p.startsWith('/api/library/')) return await library(req, res, p.split('/').slice(3).filter(Boolean), url)
    if (p.startsWith('/api/cloner/')) return await cloner(req, res, p.split('/').slice(3).filter(Boolean), url)
    if (p.startsWith('/media/')) {
      const f = safeJoin(MEDIA, p.slice('/media/'.length))
      return f ? serveFile(req, res, f, 'public, max-age=31536000, immutable') : send(res, 403, 'Forbidden')
    }
    if (p.startsWith('/cloner-data/')) return await clonerData(req, res, p.slice('/cloner-data/'.length))
    if (p.startsWith('/api/')) return send(res, 404, { error: 'not found' })

    // The web app. `npm run build` makes dist/; `npm run dev` serves it from Vite instead.
    if (!fs.existsSync(path.join(DIST, 'index.html'))) {
      return send(res, 200, 'GenCenter server is running, but the web app is not built yet. Run: npm run build')
    }
    const f = safeJoin(DIST, p === '/' ? 'index.html' : p.slice(1))
    if (f && fs.existsSync(f) && fs.statSync(f).isFile()) {
      return serveFile(req, res, f, p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
    }
    return serveFile(req, res, path.join(DIST, 'index.html'))
  } catch (e) {
    console.error(e)
    if (!res.headersSent) send(res, e.status || 500, { error: String(e.message || e) })
  }
})

server.listen(PORT, HOST, () => {
  console.log(`GenCenter on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`)
  if (!kieKey()) console.log('  ! KIE_API_KEY is not set in .env: image and video generation will fail')
  if (!readClonerConfig()) console.log('  ! cloner/config/cloner.json is missing: the Ad Cloner is not set up yet')
  pump()
})
