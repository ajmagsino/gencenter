import type { Batch, Generation, Preset } from '../types'

/**
 * Everything the app needs from persistence, behind one interface.
 *
 * GenCenter ships one implementation, `ServerAdapter`: the local GenCenter
 * server keeps the library as JSON files and the media on disk (data/), so it
 * survives browser resets and is the same from any browser on your network.
 */
export interface StorageAdapter {
  init(): Promise<void>

  /** Always null: GenCenter is single-user. Kept so rows carry the field. */
  currentUserId(): string | null

  // ---- generations
  saveBatch(batch: Batch): Promise<void>
  listBatches(limit?: number): Promise<Batch[]>

  saveGeneration(gen: Generation): Promise<void>
  updateGeneration(id: string, patch: Partial<Generation>): Promise<void>
  getGeneration(id: string): Promise<Generation | undefined>
  /** Newest first. `offset` lets boot load a fast first page and backfill the rest. */
  listGenerations(limit?: number, offset?: number): Promise<Generation[]>
  deleteGeneration(id: string): Promise<void>

  /** Non-terminal jobs, so pollers can be resumed after a reload. */
  pendingGenerations(): Promise<Generation[]>

  /**
   * Copies a finished result out of kie.ai (whose URLs expire) into permanent
   * storage. Returns the URL the UI should render, plus whether the copy
   * actually succeeded — a failed copy falls back to the expiring URL rather
   * than losing the generation.
   */
  persistMedia(
    genId: string,
    sourceUrl: string,
  ): Promise<{ mediaUrl: string; mimeType?: string; persisted: boolean }>

  /** A usable URL for already-stored media. */
  resolveMediaUrl(gen: Generation): Promise<string | undefined>

  /** Sends a user-supplied reference file to kie.ai and returns a URL its models can read. */
  uploadReference(file: File): Promise<{ kieUrl: string; previewUrl: string }>

  // ---- presets
  listPresets(): Promise<Preset[]>
  savePreset(preset: Preset): Promise<void>
  deletePreset(id: string): Promise<void>
}
