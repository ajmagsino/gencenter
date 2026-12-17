import type { ModelDef, Values } from './types'
import { resolveTaskModel } from './registry'

/**
 * kie.ai API client.
 *
 * Every call goes to the local GenCenter server (POST /api/kie), which adds
 * your API key from .env and forwards it to kie.ai. The key never reaches the
 * browser. See server/index.mjs for the allowlist of endpoints it forwards.
 */

export interface KieConfig {
  /** Workers may supply a per-request deadline. */
  signal?: AbortSignal
}

export class KieError extends Error {
  readonly code?: number

  constructor(message: string, code?: number) {
    super(message)
    this.name = 'KieError'
    this.code = code
  }
}

/** Envelope every kie.ai endpoint returns. */
interface Envelope<T> {
  code: number
  msg: string
  data: T
}

async function call<T>(
  path: string,
  init: {
    method?: 'GET' | 'POST'
    body?: unknown
    query?: Record<string, string>
    /**
     * kie.ai splits its surface across two hosts: the task/account API on
     * api.kie.ai and the file-upload API on kieai.redpandaai.co.
     */
    host?: 'api' | 'upload'
  },
  config: KieConfig = {},
): Promise<T> {
  const method = init.method ?? 'GET'
  let res: Response
  try {
    res = await fetch('/api/kie', {
      signal: config.signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, method, body: init.body, query: init.query, host: init.host ?? 'api' }),
    })
  } catch {
    throw new KieError('Could not reach the GenCenter server. Is it running? (npm start)')
  }
  return unwrap<T>(res)
}

async function unwrap<T>(res: Response): Promise<T> {
  let json: Envelope<T>
  try {
    json = await res.json()
  } catch {
    throw new KieError(`kie.ai returned a non-JSON response (HTTP ${res.status})`, res.status)
  }
  // kie.ai reports failures in the envelope's `code`, not the HTTP status.
  if (json.code !== 200) {
    throw new KieError(json.msg || `kie.ai error ${json.code}`, json.code)
  }
  return json.data
}

// ---------------------------------------------------------------- tasks

export interface TaskStatus {
  taskId: string
  state: 'waiting' | 'queuing' | 'generating' | 'success' | 'fail'
  progress?: number
  resultUrls: string[]
  failMsg?: string
  creditsConsumed?: number
  completeTime?: number
}

/**
 * Submits one generation. Returns the kie.ai task ID.
 *
 * Veo lives on a different endpoint with a flat body — the registry declares
 * which contract a model speaks via `api`.
 */
export async function createTask(model: ModelDef, values: Values, transport?: KieConfig): Promise<string> {
  const input = model.buildInput(values)

  if (model.api === 'veo') {
    const data = await call<{ taskId: string }>('/api/v1/veo/generate', {
      method: 'POST',
      body: { ...input, model: resolveTaskModel(model, values) },
    }, transport)
    return data.taskId
  }

  const data = await call<{ taskId: string }>('/api/v1/jobs/createTask', {
    method: 'POST',
    body: { model: resolveTaskModel(model, values), input },
  }, transport)
  return data.taskId
}

interface RawRecord {
  taskId: string
  state?: string
  successFlag?: number
  progress?: number | string
  resultJson?: string
  failMsg?: string
  failCode?: string
  errorMessage?: string
  creditsConsumed?: number
  completeTime?: number
  response?: { resultUrls?: string[] }
}

/** Pulls result URLs out of the several shapes kie.ai uses across models. */
function extractUrls(raw: RawRecord): string[] {
  const out: string[] = []

  const pushAll = (v: unknown) => {
    if (typeof v === 'string' && v.startsWith('http')) out.push(v)
    else if (Array.isArray(v)) v.forEach(pushAll)
  }

  if (raw.resultJson) {
    try {
      const parsed = JSON.parse(raw.resultJson) as Record<string, unknown>
      pushAll(parsed.resultUrls)
      pushAll(parsed.result_urls)
      pushAll(parsed.resultUrl)
      // Some models nest under resultObject.
      const obj = parsed.resultObject
      if (obj && typeof obj === 'object') {
        for (const v of Object.values(obj as Record<string, unknown>)) pushAll(v)
      }
    } catch {
      /* malformed resultJson — fall through to the other shapes */
    }
  }
  pushAll(raw.response?.resultUrls)

  return [...new Set(out)]
}

export async function getTask(taskId: string, api: 'jobs' | 'veo', transport?: KieConfig): Promise<TaskStatus> {
  const path = api === 'veo' ? '/api/v1/veo/record-info' : '/api/v1/jobs/recordInfo'
  const raw = await call<RawRecord>(path, { query: { taskId } }, transport)

  // The veo endpoint reports completion via successFlag rather than `state`.
  let state: TaskStatus['state']
  if (raw.state) {
    state = raw.state as TaskStatus['state']
  } else if (raw.successFlag === 1) {
    state = 'success'
  } else if (raw.successFlag === 2 || raw.successFlag === 3) {
    state = 'fail'
  } else {
    state = 'generating'
  }

  const urls = extractUrls(raw)
  // Guard against a "success" with no media — treat it as a failure so the
  // UI never shows an empty successful tile.
  if (state === 'success' && urls.length === 0) {
    return {
      taskId,
      state: 'fail',
      resultUrls: [],
      failMsg: 'kie.ai reported success but returned no media URL',
      creditsConsumed: raw.creditsConsumed,
    }
  }

  return {
    taskId,
    state,
    progress: typeof raw.progress === 'string' ? Number(raw.progress) : raw.progress,
    resultUrls: urls,
    failMsg: raw.failMsg || raw.errorMessage || raw.failCode || undefined,
    creditsConsumed: raw.creditsConsumed,
    completeTime: raw.completeTime,
  }
}

// ---------------------------------------------------------------- account

export async function getCredits(transport?: KieConfig): Promise<number> {
  return call<number>('/api/v1/chat/credit', {}, transport)
}

// ---------------------------------------------------------------- uploads

export interface UploadResult {
  fileUrl: string
  fileName: string
  mimeType: string
  fileSize: number
}

/** What kie.ai actually returns from the upload endpoints. */
interface RawUpload {
  fileUrl?: string
  downloadUrl?: string
  filePath?: string
  fileName?: string
  mimeType?: string
  fileSize?: number
}

/**
 * Normalises an upload response into a URL we can hand to a model.
 *
 * The docs promise `fileUrl`, but the live API returns `downloadUrl` and no
 * `fileUrl` at all. Reading only the documented field yields `undefined`,
 * which then gets filtered out of the payload and the model runs with no
 * reference — so this throws rather than ever returning a URL-less result.
 */
function normaliseUpload(raw: RawUpload): UploadResult {
  const url = raw.fileUrl ?? raw.downloadUrl
  if (!url) {
    throw new KieError('Upload succeeded but kie.ai returned no usable file URL')
  }
  return {
    fileUrl: url,
    fileName: raw.fileName ?? 'reference',
    mimeType: raw.mimeType ?? '',
    fileSize: raw.fileSize ?? 0,
  }
}

/**
 * Uploads a local file to kie.ai through the GenCenter server and returns a
 * kie-hosted URL that models can read. kie.ai deletes uploads after a few days,
 * which is fine: the reference only has to live until the job is submitted.
 */
export async function uploadFile(file: File): Promise<UploadResult> {
  let res: Response
  try {
    res = await fetch(`/api/kie/upload?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    })
  } catch {
    throw new KieError('Could not reach the GenCenter server. Is it running? (npm start)')
  }
  return normaliseUpload(await unwrap<RawUpload>(res))
}
