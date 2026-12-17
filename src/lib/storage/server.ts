import type { Batch, Generation, Preset } from '../types'
import type { StorageAdapter } from './types'
import { uploadFile } from '../kie'

/**
 * Storage on the local GenCenter server (server/index.mjs): the library is JSON
 * in data/library/, finished media is copied to data/media/ and served from
 * /media/. Nothing is kept in the browser, so clearing site data loses nothing.
 */
export class ServerAdapter implements StorageAdapter {
  private base = '/api/library'

  async init() {
    const r = await fetch('/api/health')
    if (!r.ok) throw new Error(`The GenCenter server answered HTTP ${r.status}`)
  }

  currentUserId() {
    return null
  }

  private async req<T>(path: string, init?: RequestInit): Promise<T> {
    const r = await fetch(this.base + path, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    })
    if (!r.ok) throw new Error(`Library ${init?.method ?? 'GET'} ${path}: HTTP ${r.status}`)
    return (await r.json()) as T
  }

  async saveBatch(batch: Batch) {
    await this.req(`/batches/${batch.id}`, { method: 'PUT', body: JSON.stringify(batch) })
  }

  async listBatches(limit = 100) {
    return this.req<Batch[]>(`/batches?limit=${limit}`)
  }

  async saveGeneration(gen: Generation) {
    // mediaUrl is derived on load from the stored file; never persist it.
    const { mediaUrl: _m, ...row } = gen
    await this.req(`/generations/${gen.id}`, { method: 'PUT', body: JSON.stringify(row) })
  }

  async updateGeneration(id: string, patch: Partial<Generation>) {
    const { mediaUrl: _m, ...rest } = patch
    // undefined would be dropped by JSON; null tells the server to clear the key.
    const body = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v === undefined ? null : v]))
    await this.req(`/generations/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
  }

  async getGeneration(id: string) {
    try {
      return await this.req<Generation>(`/generations/${id}`)
    } catch {
      return undefined
    }
  }

  async listGenerations(limit = 500, offset = 0) {
    return this.req<Generation[]>(`/generations?limit=${limit}&offset=${offset}`)
  }

  async deleteGeneration(id: string) {
    await this.req(`/generations/${id}`, { method: 'DELETE' })
  }

  async pendingGenerations() {
    return this.req<Generation[]>('/pending')
  }

  async persistMedia(genId: string, sourceUrl: string) {
    try {
      return await this.req<{ mediaUrl: string; mimeType?: string; persisted: boolean }>(`/media/${genId}`, {
        method: 'POST',
        body: JSON.stringify({ sourceUrl }),
      })
    } catch {
      return { mediaUrl: sourceUrl, persisted: false }
    }
  }

  async resolveMediaUrl(gen: Generation) {
    const file = (gen as Generation & { mediaFile?: string }).mediaFile
    return file ? `/media/${file}` : gen.sourceUrl
  }

  async uploadReference(file: File) {
    const previewUrl = URL.createObjectURL(file)
    const result = await uploadFile(file)
    return { kieUrl: result.fileUrl, previewUrl }
  }

  async listPresets() {
    return this.req<Preset[]>('/presets')
  }

  async savePreset(preset: Preset) {
    await this.req(`/presets/${preset.id}`, { method: 'PUT', body: JSON.stringify(preset) })
  }

  async deletePreset(id: string) {
    await this.req(`/presets/${id}`, { method: 'DELETE' })
  }
}
