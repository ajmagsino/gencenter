# Architecture

```
 Browser (React app, served from dist/)
   │  fetch /api/*, /media/*, /cloner-data/*
   ▼
 server/index.mjs  ── Node 20+, no dependencies, one process, 127.0.0.1:5180
   ├─ /api/kie ─────────────► api.kie.ai        (adds KIE_API_KEY; allow-listed paths only)
   ├─ /api/library ─────────► data/library/*.json  (generations, batches, presets)
   ├─ /media ───────────────► data/media/        (copies of finished kie.ai outputs)
   └─ /api/cloner/tasks ────► queue ─► python3 -m adcloner.gencenter <project> <kind> <payload>
                                         │  (cwd cloner/scripts, env from .env)
                                         ├─ claude -p … (thinking steps)
                                         ├─ cloner/adapters/kie/*.sh ─► api.kie.ai (frames, clips, music, plates)
                                         ├─ ElevenLabs API (voice, alignment, transcription)
                                         └─ ffmpeg (shots, cuts, captions, renders)
                                         writes data/cloner/projects/<id>/project.json + media
```

## Image and Video

1. `src/lib/registry.ts` describes each model: its kie.ai id, its form fields, how they map to the request and what they cost. `ControlRail` renders the form from it.
2. Generate calls `createTask` (`src/lib/kie.ts`), which POSTs `{path, method, body}` to `/api/kie`. Reference images go first to `/api/kie/upload`, which streams them to kie.ai's file upload.
3. `src/lib/jobs.ts` polls `recordInfo` until the task finishes.
4. The finished row is saved with `PUT /api/library/generations/:id`, and `POST /api/library/media/:id {sourceUrl}` downloads the output into `data/media/`. kie.ai links expire; the local copy doesn't.
5. On load, `/api/library/pending` resumes polling anything still running when the page closed.

## Ad Cloner

Every button queues a **task**: `POST /api/cloner/tasks {project_id, kind, payload}`. The server runs at most one task per project and `CLONER_PARALLEL_TASKS` overall (default 2). It persists the queue to `data/cloner-tasks.json`, keeps each task's log in `data/cloner-logs/<id>.log`, and reports the last stderr line as progress. The UI polls the task list and re-reads `/cloner-data/<project>/project.json`.

`cloner/scripts/adcloner/gencenter.py` maps each kind onto the engine:

| Kind | Payload | Does |
|---|---|---|
| `new_project` | `{product, source_url \| upload_path, title}` | Fetch the reference, find shots, describe each shot, transcribe, map beats, write the script and fact check. Stops at **Script: needs review** |
| `approve` | `{step: script}` | Approve the script, then plan elements, render location/prop plates and record voice auditions |
| `approve` | `{step: elements \| storyboard \| cut}` | Mark the step approved, which unlocks the next one |
| `pick_voice` | `{voice, speed}` | Lock a take and time every word |
| `frames` | `{shots?, note?}` | Start frames (all, or some shots with a note) |
| `clips` | `{shots?, notes?}` | Animate frames into clips. `notes` = director mode, which pins the shot |
| `retime` | `{instruction?}` | Fit every shot to the words it plays under |
| `music` | `{}` | Tension and sales music beds |
| `cut` | `{}` | Assemble every hook variant, clean and captioned |
| `settings` | `{captions?, music?}` | Change the caption look or music level, then re-render |
| `review` / `fix` | `{}` | Have the AI watch every shot / redo the flagged ones |
| `edit` | `{instruction, shots?, at?}` | A plain-language edit request |
| `nudge` / `restore` / `unpin` | `{shot, by}` / `{shot, version}` / `{shot}` | Move a shot's first word, use an older clip version, release a pinned shot |
| `resolve` | `{decision}` | Mark a pending decision handled |
| `package` | `{}` | Build the editor pack zip (clips, frames, VO, SRTs, FCPXML, EDL) |

The bridge passes the engine's spend gate itself: pressing the button is the approval. The command-line engine (`cloner/scripts/cloner`) still stops at each gate, so a person or agent driving it directly sees the WHAT and COST first.

`decorate()` in the bridge adds the fields the UI reads: product images and facts, cast and location image paths, and package info. It runs after every task.

### Paths

| What | Where |
|---|---|
| Cloner config | `cloner/config/cloner.json`, or `ADCLONER_CONFIG` (relative to the repo root) |
| Projects | `projects_dir` in that config (default `data/cloner/projects`) |
| Products / cast | `library.products` / `library.cast` (default `library/products`, `library/cast`) |
| Uploaded references | `data/uploads/<project>/` |

Config paths are relative to `cloner/`.

## Server routes

| Route | |
|---|---|
| `GET /api/health` | Which keys and tools are present. Free; used by the Status panel and `npm run doctor` |
| `POST /api/kie` | `{path, method, body?, query?}` → kie.ai. Allowed paths: jobs createTask/recordInfo, Veo generate/record-info, credit balance, file-url-upload |
| `POST /api/kie/upload?name=` | Raw file body (≤200 MB) → kie.ai file upload → `{downloadUrl, …}` |
| `GET/PUT/PATCH/DELETE /api/library/{generations,batches,presets}[/:id]` | The library. PATCH with `null` clears a key |
| `GET /api/library/pending` | Generations still running |
| `POST /api/library/media/:id` | `{sourceUrl}` → saved to `data/media/` |
| `GET /media/*` | Saved media, with range requests (video scrubbing) |
| `GET /cloner-data/index.json`, `/cloner-data/products.json`, `/cloner-data/<project>/<file>` | Ad Cloner projects, products and project files |
| `GET/POST /api/cloner/tasks`, `POST /api/cloner/tasks/:id/cancel` | The task queue |
| `POST /api/cloner/upload?project=&name=` | Reference video upload (≤1 GB) → `{upload_path}` |
| anything else | The built app (`dist/`), with an SPA fallback |

## Storage

Library tables are JSON files in `data/library/`. They're held in memory, written atomically shortly after each change, and flushed on shutdown. That's plenty for one person's library (tens of thousands of rows). If you outgrow it, `server/index.mjs`'s `Table` class is the only thing to replace.
