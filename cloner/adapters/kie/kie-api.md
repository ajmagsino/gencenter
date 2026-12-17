# kie.ai API reference (reference implementation for this skill)

**This file is the authority. Do not search the web or kie.ai's docs unless the answer is
genuinely not here** — and if you do find something new, add it here so the next agent doesn't
have to search either.

Everything below is either lifted from a working kie.ai client (validated live against the API)
or **measured** on real production renders. Where a number
is a vendor estimate rather than something we've observed, it says so.

Normally you don't call these endpoints by hand — `kie_image.sh` / `kie_video.sh` do it and enforce
every constraint here. This document is for when you need to know *why* a call was rejected, what a
parameter does, or whether a capability exists at all.

- Base URL: `https://api.kie.ai`
- Upload host: `https://kieai.redpandaai.co`
- Auth: `Authorization: Bearer <key>` on every request. The scripts read it from the `KIE_API_KEY` environment variable.
  Never paste it into a prompt, a file, or a log.

---

## 1. Endpoints

### Submit a job — two different contracts

**Everything except Veo** — `POST /api/v1/jobs/createTask`

```json
{ "model": "<model id>", "input": { ...model-specific params... } }
```

**Veo only** — `POST /api/v1/veo/generate`

```json
{ "prompt": "...", "model": "veo3_fast", "aspect_ratio": "9:16", ... }
```

Veo takes a **flat body with no `input` wrapper**, and `model` carries the *tier*, not `veo3`.
Sending Veo through `/jobs/createTask` fails. This is the single most common shape mistake.

Both return the standard envelope; the task id is `data.taskId`:

```json
{ "code": 200, "msg": "success", "data": { "taskId": "abc123" } }
```

`code` is **200 on success and anything else on failure** — an HTTP 200 with `code: 401` is a
failure. Always check `code` before reading `data`.

### Poll a job

| Contract | Endpoint |
|---|---|
| jobs | `GET /api/v1/jobs/recordInfo?taskId=<id>` |
| veo  | `GET /api/v1/veo/record-info?taskId=<id>` |

Completion is reported **differently by the two contracts**:

- **jobs** — `data.state`: `waiting` / `queuing` / `generating` / `success` / `fail`
- **veo** — no `state` field at all. Read `data.successFlag`: `0` = still running, `1` = success,
  `2` or `3` = failure.

Other fields: `data.creditsConsumed` (the real bill — report this, not your estimate),
`data.failMsg` / `data.errorMessage` on failure.

**Result URLs appear in at least five different shapes** depending on the model. Check all of them:

```
data.resultJson  (a JSON *string* that must be parsed) → .resultUrls | .result_urls
                                                        | .resultUrl (a bare string)
                                                        | .resultObject.<any key>
data.response.resultUrls                               (veo)
```

Treat `success` with **zero** URLs as a failure — it means the render produced no media.

### Check the credit balance

`GET /api/v1/chat/credit` → `{"code":200,"msg":"success","data":78826.2}`

The endpoint is named `chat` but returns the **account-wide balance**, not a chat-specific one.
Discovered 2026-08-16 by probing; `/api/v1/common/credit`, `/api/v1/user/credit`,
`/api/v1/account/credit` and `/api/v1/common/account` all 404. Exposed as `kie_balance` in
`kie_lib.sh`, and it is how the Veo path infers its cost (see §3, Veo).

Diffing this around a render is also the only way to measure any model whose real bill we don't
trust — which is how the 65-credit Veo figure was confirmed.

### Upload a local file

`POST https://kieai.redpandaai.co/api/file-stream-upload` — multipart, fields `file` and
`uploadPath`.

> **Trap:** the usable URL comes back as **`data.downloadUrl`**. The docs promise `fileUrl`, which
> the API does **not** return. Reading `fileUrl` yields an empty string, the reference is silently
> dropped, and the model renders without it — a wrong result with no error. Always read
> `downloadUrl` and fail loudly if it's missing.

Uploaded URLs are on `tempfile.redpandaai.co` and are **short-lived**. Fine inside one run; never
stash one for later. (`POST /api/file-url-upload` with `{fileUrl, fileName, uploadPath}` imports a
remote URL instead.)

---

## 2. Image models

Four approved. All use the `jobs` contract.

### `nano-banana-2` — Nano Banana 2 (Google, Gemini 3.1 Flash Image)

| Param | Type | Values / limit | Default |
|---|---|---|---|
| `prompt` | string | ≤ 20000 chars | required |
| `image_input` | string[] | **up to 14** refs · JPEG/PNG/WebP · 30MB each | — |
| `aspect_ratio` | enum | `auto` `1:1` `4:5` `5:4` `2:3` `3:2` `3:4` `4:3` `9:16` `16:9` `21:9` | `auto` |
| `resolution` | enum | `1K` `2K` `4K` | `1K` |
| `output_format` | enum | `jpg` `png` | `jpg` |

Constraints: `auto` is **1K only**. `1:1` **cannot** do 4K.
**Measured:** 8 credits @1K, 18 @4K. 16:9 @4K → 5504×3072. 3:4 @4K → 3584×4800.

⚠️ **`output_format: png` is not honoured reliably — the extension can lie.** Measured 2026-08-20:
five of six otherwise identical 4K renders returned a `.png` URL and real PNG bytes, but one
returned a `tempfile.aiquickdraw.com/vnp/...jpeg` URL and **JPEG bytes**. `kie_image.sh` names the
output file from the *requested* `--format`, not from what was served, so that render landed as a
JPEG called `.png`. Dimensions were unaffected (3584×4480). If a downstream step cares about the
real container — and any lossless/alpha step does — verify with `file` and re-container, e.g.
`sips -s format png in.png --out fixed.png`. Worth fixing in the script by sniffing the served
content type instead of trusting the request.

### `gpt-image-2-text-to-image` / `gpt-image-2-image-to-image` — GPT Image 2 (OpenAI)

Attaching `input_urls` switches you to the `-image-to-image` model id. That's an **edit** — the
reference becomes the thing being transformed, not merely an influence.

| Param | Type | Values / limit | Default |
|---|---|---|---|
| `prompt` | string | ≤ 20000 chars | required |
| `input_urls` | string[] | **up to 16** refs | — |
| `aspect_ratio` | enum | `auto` `1:1` `4:5` `5:4` `2:3` `3:2` `3:4` `4:3` `9:16` `16:9` `1:2` `2:1` `9:21` `21:9` | `auto` |
| `resolution` | enum | `1K` `2K` `4K` | `1K` |

Constraints: `auto` is **1K only**. `1:1` **cannot** do 4K. **`4:5` and `5:4` are 1K only.**
Max 4 variations per concept.
**Measured:** 6 credits @1K, 16 @4K. 4:5 @1K → 1122×1402. 3:4 @4K → 2448×3264.

### `gpt-image-2-5-flare-text-to-image` / `-image-to-image` — GPT Image 2.5 Flare (OpenAI)

Launched on kie.ai **2026-09-09**; contract measured on our key **2026-09-16**. Same reference
parameter and the same two-model text/edit split as GPT Image 2 — attaching `input_urls` switches
you to `-image-to-image`, which is an **edit**, not an influence.

| Param | Type | Values / limit | Default |
|---|---|---|---|
| `prompt` | string | ≤ 20000 chars | required |
| `input_urls` | string[] | up to 16 refs · JPEG/PNG/WebP · 30MB each | — |
| `aspect_ratio` | enum | `auto` `1:1` `3:2` `2:3` `4:3` `3:4` `16:9` `9:16` `21:9` `27:16` `16:27` `9:8` `8:9` | `auto` |
| `resolution` | enum | `1K` `2K` `4K` | `1K` |
| `background` | enum | `transparent` `opaque` `auto` | `auto` |

There is **no `output_format`** on this model; results are served as PNG.

**Measured:** 6 credits @1K, 16 @4K — **identical to GPT Image 2**, so 2.5 is a straight upgrade at
the same price, not a premium tier. 1:1 @4K → 2880×2880. 9:8 @4K → 3024×2688. 3:4 @1K → 1086×1448.

**The two GPT Image 2 constraints are GONE here.** `auto` @4K and `1:1` @4K are both accepted and
return a real 2880×2880 — they do **not** silently downgrade. Do not copy GPT Image 2's guards onto
this model; `kie_image.sh` deliberately omits them.

⚠️ **No `4:5` and no `5:4` — at any resolution.** The API rejects the ratio outright with
`This aspect_ratio is not within the range of allowed options`. 4:5 is a primary social statics
ratio, so this is the model's one real regression against GPT Image 2 (which renders 4:5 natively at
1K). `kie_image.sh --model gpt25 --aspect 4:5` therefore remaps to 3:4 and centre-crops at **every**
resolution, 1K included — not only above 1K as it does for `gpt`. It also has no `1:2`, `2:1` or
`9:21`.

⚠️ **kie.ai's own docs are wrong twice here.** They claim `27:16` / `16:27` / `9:8` / `8:9` are
"1K only" — `9:8` @4K measured 3024×2688 and billed the 4K price. They also document no credit cost
at all. Trust the measured numbers above.

⚠️ **The parameter guards are looser than GPT Image 2's, and that costs money.** GPT Image 2 rejects
a bad aspect/resolution pair *at submit time* for free. 2.5 Flare **accepts and renders** the combos
its docs say are restricted, so a wrong assumption bills a real render instead of returning an
error. Probe with `KIE_DRY_RUN=1`, not with live submissions.

⚠️ **…but not every time (measured 2026-10-29).** Two identical `--background transparent` 1:1 @2K renders (10 credits each): the first came back true RGBA, the second came back **`rgb24` with a checkerboard painted into the pixels**. A long prompt that asked for a framed scene with margins preceded the failure. Always `ffprobe` the pix_fmt; if it isn't `rgba`, run a local matting tool (e.g. rembg) on it (it matted the painted checkerboard cleanly). Also measured: **1:1 @2K = 2048×2048, 10 credits.**

**`background: transparent` is new, and it works** — GPT Image 2 has no equivalent, and this is the
first native alpha on kie.ai (§4 previously said `remove_background` had no replacement). Verified
2026-09-16 on our key: a 1:1 1K pouch render returned **true 8-bit RGBA**, and composited onto
magenta the edge is clean with no halo. It is a genuine cutout, for 6 credits, with no local matting
step.

⚠️ **But the alpha is not a clean 0/255 matte, and a naive bbox trim silently does nothing.**
Measured on that render: the subject tops out at **alpha 253, never 255**, and the background is
**not uniformly 0** — 22.6% of pixels are a true 0 and the rest of the background carries a haze of
alpha 1–9. Invisible to the eye, fatal to arithmetic:

| Trim method | Result |
|---|---|
| `getbbox()` on the raw alpha | `(0, 0, 1254, 1254)` — **the full frame. Trims nothing.** |
| bbox at `alpha > 10` | 847×1186 |
| bbox at `alpha > 32` | 734×1116 |
| bbox at `alpha > 128` | 732×1114 |

Our statics templates trim pack shots to the alpha bbox, so **threshold the alpha before taking the
bbox** — at or above 32, where the answer is stable (734 vs 732 px). An unthresholded trim reports
success and returns the untrimmed frame.

A local matting tool is still the right tool for putting alpha on an image that *already exists*; this only
helps when you are generating the cutout in the first place.

### `seedream/5-lite-text-to-image` — Seedream 5 Lite (ByteDance)

| Param | Type | Values / limit | Default |
|---|---|---|---|
| `prompt` | string | **≤ 2995 chars** — the cap you'll actually hit | required |
| `aspect_ratio` | enum | `1:1` `4:3` `3:4` `2:3` `3:2` `16:9` `9:16` `21:9` | `1:1` |
| `quality` | enum | `basic`→2K, `high`→3K, `ultra`→4K | `basic` |
| `output_format` | enum | `png` `jpeg` (**not** `jpg`) | `png` |

**Text-to-image only — it takes no references at all, and it has no 4:5.** It cannot produce
statics. Bulk ideation only. **Measured:** 5.5 credits at `basic`.

---

## 3. Video models

### `minimax-h3/*` — Minimax H3 (MiniMax)

**Three model ids behind one model.** The id must agree with the payload — post to
`image-to-video` with no frame and the API answers *"aspect_ratio is required for text-to-video"*,
which points at entirely the wrong field.

| Mode | Model id |
|---|---|
| text | `minimax-h3/text-to-video` |
| image | `minimax-h3/image-to-video` |
| reference | `minimax-h3/reference-to-video` |

Shared: `prompt` (≤ **7000** chars), `resolution` `768P`|`2K` (default `768P`),
`duration` **4–15** integer seconds (default 6).

| Mode | Mode-specific params |
|---|---|
| **image** | `first_frame_url` **(required, single string not an array)**, `last_frame_url` (single string, optional) |
| **reference** | `reference_image_urls` (≤6), `reference_audio_urls` (≤3, MP3/WAV 15MB, **drives speech and singing**), `reference_video_urls` (≤3, MP4/MOV 50MB, transfers camera movement), `aspect_ratio` |
| **text** | `aspect_ratio` |

`aspect_ratio`: `adaptive` `9:16` `16:9` `1:1` `4:3` `3:4` `21:9` (default `9:16`).

Three traps:
- **image mode must NOT send `aspect_ratio`** — the frame decides it, and sending one is rejected.
- **text mode cannot use `adaptive`** — there's no reference to adapt to.
- The frame URLs are **single strings**; an array is rejected outright.

**H3 image mode takes `last_frame_url`, so it does start→end transformations at up to 2K** — the
only high-res transformation path we have (Seedance also does start+end but caps at 720p).

References are addressable in the prompt as **"Image 1", "Image 2"…** — this is where the
`@Image1` convention comes from.

**Measured credits — image mode bills a flat 16/sec at `768P`, NOT the 22.5/sec below.**
2026-08-11, five renders: 10s = **160** (×2), 15s = **240** (×3). Perfectly linear at 16/sec.
The older figures (`768P` 22.5/sec, `2K` 36.5/sec — 4s/768P = 90, 8s/768P = 180, 4s/2K = 146,
2K being 1.62× per second) came from short reference-mode clips and **over-quote image mode by 40%**.
Quote image mode at 16/sec and report what the script returns.
⚠️ kie.ai's own defaults (15s / 2K) are the expensive corner — always set duration and resolution
explicitly. H3 also sits on `waiting` with no progress for 3–4 minutes on a 4s clip; that's normal.

### H3 measured 2026-10-27 (a product hook, 768P)

- **Credits are now 8/sec at `768P` in BOTH image and reference mode**: reference 5s = **40**, reference 4s = **32**, image 4s = **32** (all `credits_source: reported`). Half the 16/sec measured in August. Quote 8/sec and report what the script returns.
- **`reference_audio_urls` must be 2,000–15,000 ms.** A 1.54s line is rejected (`audio duration 1541 ms, expected [2000, 15000] ms (2013)`, billed 0). Pad short lines with silence (`ffmpeg -af apad=whole_dur=4`).
- **Reference mode RE-TIMES the speech.** The clip's audio track is the reference voice, but the words move: "I hate it." (0.09→0.49s in the source) came back as I 0.74 / hate 2.32 / it 2.66; "four hundred years" slid ~1s later. The mouth follows the CLIP's audio, so cut talking shots on the clip's own audio track, never by laying the master VO under them. Verify with a word-level transcript of clip vs source (whisper-cli), not by eye.
- **Cut the audio window on a word boundary.** A window that starts mid-word gets the fragment re-voiced as a different word: a window opening inside "heart." came back as "Their heart", another opening on the tail of a two-word phrase came back as a different phrase. The clip's speech is regenerated, not passed through. Start each window in the silence before a word and use only the lines you need from the clip.
- **The fix for the re-timing (verified same day): set `duration` to the audio length, not longer, and don't pad short lines with silence.** A 4.0s line at `duration 4` came back within 0.15s of the source on every word; at `duration 5` it had drifted ~1s. The model spreads the speech across whatever empty time you give it. A line under 2s rides inside a longer clip with its neighbour line, and the edit cuts the gap on a cutaway.

### ⚠️ H3 rejects "instruction-wall" prompts — `task-control (1033)`

`system error, MiniMax-H3 task-control (1033)` is **not** a duration, concurrency or length problem,
and the message points nowhere useful. Measured 2026-08-11: an otherwise valid 4,188-char image-mode
prompt failed **5/5 times** at 15s, 12s *and* 10s — 10s being a duration that had already rendered
successfully three times that day. The same beats, rewritten as flowing prose, rendered first try at 15s.

What triggers it is prompt *style*, not content: dense blocks of emphatic directives — SHOUTED
capitals (`NOT like a polished commercial`, `the ENTIRE clip`), stacked negative lists, and long
comma-chained "avoid" walls. Keep prompts as prose with timed beats and **one** short avoid line, the
shape in the working H3 examples.

**Failed H3 jobs bill 0 credits** (confirmed via `creditsConsumed` on `recordInfo` for 5 failed tasks),
so bisecting a rejected prompt is free. Probe rather than guess — but re-check `creditsConsumed`
rather than assuming it stays free.

**Image mode returns native dialogue audio** (h264 + AAC 32kHz stereo, 24fps) from dialogue written
into the prompt — no `reference_audio_urls` and no ElevenLabs pass needed for two-speaker scripted
UGC. Measured on 9:16 → 768×1344. **Peaks land at 0.0 dBFS**, so normalise before delivery.

### `bytedance/seedance-2-fast` — Seedance 2.0 Fast (ByteDance)

| Param | Type | Values / limit | Default |
|---|---|---|---|
| `prompt` | string | ≤ 20000 chars | required |
| `first_frame_url` | string | single string, the **opening frame** | — |
| `last_frame_url` | string | single string, enables a transformation | — |
| `reference_image_urls` | string[] | ≤ 9 — style/consistency, **not** frame one | — |
| `reference_audio_urls` | string[] | ≤ 3 · WAV/MP3 · 2–15s each | — |
| `aspect_ratio` | enum | `16:9` `9:16` `1:1` `4:3` `3:4` `21:9` `adaptive` | `9:16` |
| `resolution` | enum | `480p` `720p` — **720p is the ceiling** | `720p` |
| `duration` | number | 4–15 s | 5 |
| `generate_audio` | bool | native dialogue | `true` |

> **The costly confusion:** `first_frame_url` and `reference_image_urls` do different jobs. Putting
> a product shot in `first_frame_url` makes the video *open* on that shot. For UGC, the product
> belongs in `reference_image_urls`. This is silently wrong rather than an error.

> **There is no 4:5 on Seedance, and `adaptive` will not get you one.** 4:5 is not in the enum, so
> the script rejects it outright. Measured 2026-09-11: `aspect_ratio: adaptive` with a **4:5
> first frame (1122×1402)** returned **834×1112 — 3:4**, not 4:5, on all five renders. `adaptive`
> snaps to the nearest enum value rather than matching the frame. For a 4:5 house ratio,
> render adaptive (or `3:4`) and centre-crop locally: from 834×1112 take 834×1042, then scale to
> 720×900. Budget the crop, and check where the subject sits before centring it — on one of the
> five the camera drifted upward over 4s and a centred crop clipped the presenter's head; a
> top-aligned crop fixed it for free.

**Measured: 272.8 credits** for 11s @ 720p 16:9, text-to-video with native dialogue
(2026-08-24, `credits_source: reported`) — **≈24.8 credits/sec**. The vendor's ~90 estimate
**under-quotes by ~3×**; it is not a per-clip flat rate. At 24.8/sec Seedance is the *expensive*
short-form option, not the cheap one: an 8s Veo Fast 1080p shot bills 65. Reach for `seedance`
when you actually need what only it does — 4-15s arbitrary duration, first+last frame, multi-shot
with native dialogue — not to save credits. Rate measured at 720p only; 480p is unmeasured.

### `kling/v3-turbo-image-to-video` — Kling V3 Turbo

| Param | Type | Values / limit | Default |
|---|---|---|---|
| `prompt` | string | **≤ 2500 chars** | required |
| `image_urls` | string[] | **exactly 1**, required · JPEG/PNG · 10MB | required |
| `resolution` | enum | `720p` `1080p` | `1080p` |
| `duration` | **string** | `"3"`–`"15"` — note: a *string*, not a number | `"5"` |

**Image→video only. There is no end frame and no text-to-video.** Any transformation goes to
`seedance` or H3 image mode.
**Measured: 112.5 credits** for 5s @1080p — the vendor's ~70 estimate is well short.

**Measured 2026-10-30 (a 7-clip hook):** 3s @1080p = **67.5** each (`reported`) — so Kling bills a
flat **22.5/sec at 1080p**. A **4:5 start frame (1080×1350) returns 1288×1608 at 24fps** — the frame
sets the ratio; scale down to 1080×1350 in the cut. Three traps:
- **7 jobs in parallel ran past `kie_video.sh`'s ~10 min poll window** for 2 of them. The tasks kept
  running and finished — fetch by taskId with `kie_poll jobs <id>` + `kie_fetch` (source `kie_lib.sh`
  under **bash**; under zsh `seq`/word-splitting break it). Never re-submit a timed-out task: it bills twice.
- **Kling turns a blank display ON.** A kitchen scale with a dark, blank LCD in the start frame came
  back showing digits ("188") from 1s in, despite "display stays dark and blank" in the prompt. On a
  static camera, fix in post with an ffmpeg `drawbox` fill over the whole display window.
- A camera truck along a row of objects reshuffles their order late in the clip — use the first ~2s.

### `veo3` — Veo 3.1 (Google) — separate endpoint

Tiers, passed as `model`: `veo3_fast` (the workhorse), `veo3` (quality), `veo3_lite`.

| Param | Type | Values / limit | Default |
|---|---|---|---|
| `prompt` | string | ≤ 5000 chars | required |
| `imageUrls` | string[] | ≤ 2 — one = start frame, two = first and last | — |
| `aspect_ratio` | enum | `16:9` `9:16` `Auto` (capital A) | `9:16` |
| `resolution` | enum | `720p` `1080p` `4k` | `1080p` |
| `duration` | number | **only 4, 6 or 8** | 8 |
| `enableTranslation` | bool | auto-translate prompt to English | `false` |

Note the camelCase `imageUrls` and `enableTranslation` — Veo's contract is inconsistent with the
snake_case everything else uses. Native synchronised audio and the strongest physical realism.

**Measured: `veo3_fast` bills 65 credits for 8s @1080p 16:9** (2026-08-16, two image-to-video renders,
65 each). The vendor's ~150 estimate **over-quotes by more than 2×** — Veo Fast is far cheaper than
its reputation and undercuts Kling V3 Turbo (112.5 at *5s*/1080p) on both price and duration. Stop
treating Veo as the expensive last resort for short 16:9 work; for an 8s 1080p shot it is the cheap
option. `veo3` (quality) and `veo3_lite` remain unmeasured.

**`veo3_lite` verified working 2026-09-30** (6s 9:16 720p image-to-video, native lip-synced dialogue,
room-tone audio as prompted). Cost still unmeasured — the download failed before the script printed
its balance-delta line. Twice it failed with `Image fetch failed. Check access settings` on a fresh
2 MB PNG upload; the same frame as a 370 KB JPG went through first time. Send Veo JPG start frames.

> ⚠️ **When `tempfile.aiquickdraw.com` crawls or truncates (2026-09-30: 720 KB in 10 min, stalling at
> the same byte every retry), do NOT keep resuming.** `POST https://api.kie.ai/api/v1/common/download-url`
> with `{"url": "<the tempfile url>"}` returns a signed Cloudflare R2 URL (valid 20 min) that pulled the
> same 2.7 MB mp4 in ~2s. A file that is truncated on the tempfile host itself cannot be rescued by
> `file-url-upload` either (it fails `R2 upload failed`).

**Also measured 2026-09-18: `veo3_fast` bills 65 credits for a 6s 9:16 1080p render too** — the same
65 as the 8s job, so on this tier **duration appears not to move the price**. Take the shorter clip
only when you want the shorter clip, not to save money.

> ⚠️ **Veo does not obey "slow", "subtle" or "barely perceptible" camera language.** A product beauty
> plate prompted for an "extremely slow, barely perceptible push in" came back with a hard push that
> cropped the product out of frame by 5.9s and destroyed the negative space the end card needed for
> type — and it added fairy-light bokeh nobody asked for. The prompt that works is geometric, not
> adverbial: **"ABSOLUTELY LOCKED TRIPOD … the framing at the last frame is identical to the framing
> at the first frame,"** plus an explicit ban on bokeh/orbs/flare/particles. Even then expect mild
> drift, so judge any type-safe area against the LAST frame, never the first. Re-rolling this cost
> 65 credits.

> ⚠️ **Never read a `balance-delta` credit figure from a Veo job that ran concurrently with another
> render.** The script infers Veo's cost by diffing the account balance, so a parallel job lands in
> the same delta. Run Veo alone when the number matters, or report the figure as unverified.

> ⚠️ **Veo's `record-info` carries no credit field whatsoever.** Verified 2026-08-16 by dumping a
> completed 4k job's entire response: it returns `taskId`, `paramJson`, `response.*`, `successFlag`,
> `fallbackFlag`, `completeTime`, `createTime`, `errorCode`, `errorMessage` — and **no
> `creditsConsumed`**. The jobs contract returns it; the veo contract does not. This is not a
> parsing bug, and there is no alternate field name to reach for.
>
> **Patched 2026-08-16.** `kie_video.sh` now snapshots the account balance before submitting a Veo
> job and diffs it after, and every result line carries a `credits_source`:
> `reported` (the API's own `creditsConsumed` — jobs contract, trustworthy), `balance-delta`
> (inferred — veo), or `unavailable` (**do not read as zero**). A zero, negative or unparseable
> delta is rejected rather than reported as a number.
>
> ⚠️ **The delta is account-wide, not per-job.** A concurrent render on the same key lands inside
> the same window and inflates the figure; a top-up mid-render makes it negative. Trust
> `balance-delta` only when a Veo job ran alone.

**Veo cannot take a logo, product or style reference.** `imageUrls` is frames only — one start, or
two for start+end. There is no reference-image slot, so the only visual information Veo has is what
is baked into the start frame. Measured 2026-08-16: across three 8s renders it **regularised a
hand-drawn irregular asterisk logo into a clean symmetrical sunburst every pass**, even with explicit
prose locks. Prompt locks fixed the *colour* (a wrong red became the correct terracotta) and fixed
object permanence (see below), but never restored the mark's irregular geometry. **For an exact
brand mark in a Veo shot, plan on compositing it in post** — do not promise logo fidelity from the
prompt.

**Veo invents duplicate objects when a hand picks something up.** Asking for a hand to grab one of
several identical-format objects produced a *seventh* object in the hand while the original stayed
put. The fix that worked on the next pass: state that the hand **enters empty and carries nothing
in**, that it lifts **that same physical object**, that the count on the table therefore **drops by
one** and the spot it left is **visibly empty**, and that the remaining objects **never move,
duplicate or vanish**. Framing locks are weaker — "locked-off tripod, never reframes" still drifted
and cropped one object out of frame.

---

## 3b. Music — Suno (`/api/v1/generate`, its own contract)

Verified live on our key **2026-08-17**. Suno is a **third contract**, alongside `jobs` and `veo`:
its own paths, its own poll endpoint, its own status enum. No `input` wrapper. **`kie_music.sh` now
implements it** (`--mode generate|timings|stems`) — verified end to end 2026-08-18.

| Call | Path | Notes |
|---|---|---|
| generate | `POST /api/v1/generate` | returns **2 tracks** per call, ~60–75s |
| poll | `GET /api/v1/generate/record-info?taskId=` | `status`, not `state` |
| word timings | `POST /api/v1/generate/get-timestamped-lyrics` | `{taskId, audioId}` |
| stems | `POST /api/v1/vocal-removal/generate` | poll `/api/v1/vocal-removal/record-info` |
| extend | `POST /api/v1/generate/extend` | untested |
| WAV | `POST /api/v1/wav/generate` | untested |
| lyrics | `POST /api/v1/lyrics` | 2–3 variants, untested |
| music video | `POST /api/v1/mp4/generate` | **not for ads** — static cover + visualizer, and its
`author`/`domainName` params burn a watermark across the bottom. Animatic use only. |

**Measured credits** (balance-diff; `record-info` has **no `creditsConsumed` field** — confirmed
ABSENT, same trap as Veo): generation **12.0** for both tracks (~6/usable track — the price of one
`gpt` 1K still). Timestamped lyrics ~0.5. Vocal removal ~10.

Models: `V4`, `V4_5`, `V4_5PLUS`, `V4_5ALL`, `V5`, `V5_5`. V5_5 reports back as `chirp-fenix`.

| Param | Notes |
|---|---|
| `prompt` | the lyrics in custom mode. 3000 chars (V4) / 5000 (V4_5+) |
| `customMode` | bool. `true` → `style` + `title` required |
| `instrumental` | bool |
| `style` | 200 chars (V4) / 1000 (V4_5+) |
| `title` | ≤ 80 chars |
| `duration` | **10–360s, `V5_5` custom mode ONLY**, default 20 |
| `callBackUrl` | **REQUIRED — `422 Please enter callBackUrl` without it, even if you poll** |
| `vocalGender` | `m` / `f` |
| `negativeTags`, `styleWeight`, `weirdnessConstraint`, `audioWeight` | 0–1, 2dp |
| `personaId` / `personaModel` | reusable voice; `style_persona`/`voice_persona` (V5/V5_5) |

Gotchas beyond the required callback:

- **🚫 `style` cannot name an artist.** Verified 2026-08-25: `Your tags contain artist name coldplay
  - we don't reference specific artists`, HTTP 200 task that fails at generation, no credits charged.
  The first attempt returned the generic `Audio generation failed, please try again later` for the
  same payload, so a style that fails twice is a moderation hit, not a flake. Describe
  instrumentation/register/tempo instead.
- **`get-timestamped-lyrics` 422s for a few minutes after generation.** `please music index or audio
  id, param error` on a payload that is correct — the aligner isn't ready yet. `musicIndex` is not a
  substitute (422 at every value tried); `{taskId, audioId}` is the only shape that works. Retry.
- **The aligner's leading-token `startS` DID track the true vocal onset on the 2026-08-25 run** —
  ±0.4s against ASR on 6/6 takes, while `vocal_gate.py` under-read 3 of them by 8–17s. Treat the
  intro as *unmeasured until two of {gate, aligner, ASR} agree*.

- **`duration` is honoured to ~0.4s** — asked 30 → 29.68/28.76; asked 105 → 105.3; asked 140 →
  139.7–140.4. On any model other than V5_5 there is no length control at all, so V5_5 is the only
  ad-usable version.
- **⚠️ `duration` TRUNCATES the lyric — it does not compress it to fit.** Verified 2026-08-17: a
  172-word lyric at `duration: 105` produced six tracks that simply *stopped singing* mid-lyric,
  each at a different point (one never reached verse 3; the best got 161/172 words and lost the
  final hook line). The same lyric at `duration: 140` returned 172/172 words on all six. Suno gives
  no error and no warning — the MP3 is full-length and sounds finished, so **a truncated song is
  silent-failure territory. Always verify.**
- **`hootCer` is a usable fit-check.** It tracked truncation almost perfectly: 0.46–0.52 on the
  tracks that dropped a verse, 0.15–0.21 on the same lyrics once they fit. Pull
  `get-timestamped-lyrics` after generating and compare the aligned word count against the lyric
  you submitted — it costs ~0.5 credits and is the only way to catch this without listening.
- **Budget ~1.2s per lyric word**, plus tail. 172 words needed >105s and was comfortable at 140s.
- **🔒 INTRO GATE — no intro at all is the target; 6s is the hard ceiling.** production rule
  (2026-08): a long instrumental intro on a music-video ad means the viewer scrolls before
  hearing the song, so the hook never fires. Left unmanaged, Suno is terrible at this: **all six
  tracks of one run came back 13.8s–26.7s.**
- **⚠️ `get-timestamped-lyrics` CANNOT measure the intro. Do not try.** Two separate attempts got it
  wrong; A human listen caught both.
  - `alignedWords[0].startS` is anchored at ~0.00 regardless of when singing starts.
  - The first token's `endS` isn't safe either: it read 0.2s on three tracks whose vocals actually
    began at 13–14s.
  - **Root cause:** the aligner **stretches the last word of a phrase across each instrumental gap**
    rather than emitting a gap, and the leading `"[Verse 1]\nThey "` token absorbs the whole intro.
  - **There IS a free reliable method — measured 2026-08-18.** A lead vocal is mixed centre and the
    band is spread, so gating `mid = (L+R)/2` against `side = (L-R)/2` over 300-3400 Hz finds the
    singing directly. A centre-channel vocal gate does it: it reproduced the
    selected master's known 0.78s onset and its 23.0s instrumental tail exactly, on a file whose
    aligner output was useless. Two limits found on rejected takes, so **confirm the first sung word**
    when the number decides a pick: a vocal ad-lib over the intro reads as an early onset (the script
    warns when the first window is short and isolated), and on a track with no early vocal a centred
    lead instrument can hold the gate open. Transcribing the first 30s settles both, also free.
    Otherwise: listen, or buy the vocal stem (~10 credits/track).
- **Body-of-song timings ARE usable for captions** — 14/171 tokens implausible on one track, 21/171
  on another, and every offender is a held final word at a phrase boundary. Monotonic, no overlaps,
  chorus onset accurate. Build captions from them, but **cut each caption early rather than honouring
  a held word's duration**, and spot-check against the audio before burning in.
- **Cold-open prompting does not work on V5_5.** Across 12 tracks and three different prompt
  strategies (explicit `COLD OPEN`, pinned bpm, a cappella-pickup instruction) plus 8 anti-intro
  `negativeTags`, **every single track built a ~13–14s intro with a vocal "yeah" ad-lib at ~0:06.**
  Stop trying to prompt it away — generate for arrangement, then trim.
- **✂️ The reliable fix is to TRIM, not to regenerate.** Intro length can't be specified, so chasing
  a native cold open burns credits on a coin flip. `ffmpeg -ss <onset> -i in.mp3 -af
  "afade=t=in:st=0:d=0.03" out.mp3` removes it for free and deterministically. **Note `afade`'s `st`
  is relative to the trimmed output — set it to 0, not to the seek point, or you fade the song into
  silence.** Verify with `volumedetect` over the first 1.5s (expect ~−18dB, not −60dB).
- **Generate for arrangement, trim for intro.** Since no prompt reliably suppresses the intro, judge
  candidates on arrangement/vocal alone and treat the ~13s intro as a fixed post step.
- **Killing the intro buys the outro.** With `duration` fixed, a 0.0s intro moved the freed time to
  the end: 11–24s of instrumental tail, which is enough to drop a spoken CTA under without touching
  stems. Two problems, one fix.
- **There is no reliable instrumental tail *by default*.** An `[Outro]` tag bought 0.3–4.0s across six tracks,
  and on two the vocal alignment ran *past* the file end. If a spoken CTA has to sit under music at
  the end, build that tail in the edit from the `vocal-removal` instrumental stem — do not expect
  the generation to leave room for it.
- **Audio URLs are temporary** (`tempfile.aiquickdraw.com`; the mp4 URL is documented as 14 days).
  **Download on success** or lose the asset. Output is 192kbps 48kHz stereo MP3 + a cover JPEG.
- **`get-timestamped-lyrics` leaks section markers** — the first aligned word came back as
  `[Verse]\nAlarm`. Strip `[...]` before building captions. Returns `alignedWords`
  (`word`/`startS`/`endS`/`success`), `waveformData`, and `hootCer`.
- **`vocal-removal` returns `instrumentalUrl` + `vocalUrl`.** The response also carries
  `drumsUrl`/`bassUrl`/`guitarUrl`/`pianoUrl`/`stringsUrl`/`percussionUrl` fields, all null on the
  2-stem call — an 8-stem mode probably exists but was not found.
- **Commercial licensing is UNVERIFIED.** kie.ai's marketing pages 403 to WebFetch. Do not assume
  resold API access carries a commercial licence for paid media. Get it in writing before spend.

---

## 3c. Rendering a real product label (the pack rule)

Verified the hard way 2026-08-18 on a product pouch. **Attaching the real product photo as `--ref` is
NOT enough — the model redraws the label every time.** Three distinct failure modes seen:

1. **Garbled copy** — right layout, wrong words: *"Cligically Effective"*, *"Naturel Enegry"*,
   *"Haart Healthy"*, misspelled flavour names.
2. **A convincing wrong pack** — clean legible text of a label that doesn't exist: claim block
   restructured, all three on-pack claim lines dropped, a flavour line invented. **This is
   the dangerous one** — it survives a glance.
3. **Instruction rendered literally** — asking for fine print as "soft abstract marks" produced the
   words *"Salves smiling attract mark"* printed on the pack. Another variant printed lorem ipsum.

**What actually works:** enumerate every text element you want, verbatim and spelled out, then
**explicitly forbid all other text**: *"ABSOLUTELY NO OTHER TEXT ANYWHERE ON THE PACK — no small
print, no legal line, no lorem ipsum, no placeholder lettering. Leave those areas clean and empty."*
That produced a fully correct label on the first attempt, with zero invented claims.

**Never** describe unwanted text by what it should look like ("abstract marks", "illegible squiggle")
— the model reads that as content to render. Say **no text**, and say where.

Corollary for regulated products: dropping the fine print is usually the *safer* outcome — fewer
claims on screen, and the approved claim lives in the VO or the caption where it can be reviewed.
Always eyeball the rendered label at 100%; small-print garbage is invisible at thumbnail size and
obvious in the deliverable.

---

## 4. Capabilities that DO NOT exist on kie.ai

Other vendors have these; kie.ai does not. Don't go looking, and don't promise them:

| Gone | What to do instead |
|---|---|
| `upscale_image` / `upscale_video` | Nothing. **Resolution must be right at generation time.** |
| `remove_background` | A local matting tool (e.g. rembg). To *generate* a cutout rather than mat an existing image, `gpt25 --background transparent` returns true RGBA — see §2 for the bbox trap. |
| `reframe` / `outpaint_image` | Crop locally with `sips`, or re-render at the target ratio |
| a `seed` parameter | No model exposes one. `--n 4` submits the same payload 4× and relies on server-side variation. |

---

## 5. Quick answers

**"What's the cheapest image?"** `seedream` at 5.5. Then `gpt` **and `gpt25` both at 6**, then `nb2`
at 8. `gpt` is cheaper *and* bigger at 4:5 than `nb2` — the opposite of what people assume.

**"gpt or gpt25?"** They cost the same, so it comes down to the ratio. **Anything 4:5 → `gpt`**
(native at 1K; `gpt25` has no 4:5 at all and must crop from 3:4, losing pixels). **Anything square,
landscape or 4K → `gpt25`**, which is the newer engine and takes `1:1` and `auto` at 4K where `gpt`
refuses. **Need a cutout → `gpt25 --background transparent`** (unverified — check the alpha).

**"How do I get a big 4:5?"** You can't natively — `gpt` caps at 1122×1402, `nb2` *silently
ignores* 4K at 4:5 (returns 928×1152 and bills the 1K price), and `gpt25` has no 4:5 at any
resolution. `kie_image.sh --aspect 4:5 --resolution 4K` renders 3:4 at 4K and crops: `gpt` →
2448×3060, `nb2` → 3584×4480. On `gpt25` the crop runs at every resolution, 1K included.

**"Which model for a before→after?"** `seedance` (720p) or H3 image mode (up to 2K). **Never**
`kling` — it has no end frame.

**"Which model lip-syncs to a VO?"** Only H3 reference mode, via `reference_audio_urls`. Moving
lips are not proof of sync — verify by cross-correlating the output audio against the source VO.

**"A job was rejected and I don't know why."** Run the script with `KIE_DRY_RUN=1` to print the
exact body and endpoint without submitting or spending credits, and compare it field-by-field
against the tables above.

**"gpt-image-2 failed with `nsfw` on an ordinary body shot."** Measured 2026-09-09: the filter trips on
the *wording*, not the scene. "skin completely bare", "bare feet", and "sitting on the floor of his
running shower" each failed on a fully clothed hands/feet plate; the same plates passed once reworded
to "plain and unmarked", "no socks", and "sitting on the edge of his bathtub in shorts". It is
non-deterministic — one of two `--n 2` siblings can fail while the other renders — so a partial
batch exits non-zero with the successful file already on disk. Reword and resubmit; don't add refs.

> ⚠️ **Veo's public-figure filter blocks photoreal generated people (2026-11-10).** `veo3_fast` image-to-video rejected a cast member's master image, an original nb2 character: `Request blocked: The input content was flagged for containing a prominent public figure.` This is a false positive. For talking clips of cast members, use `seedance` (8s 9:16 720p with native dialogue = **198.4 credits**, reported; word-perfect lip-synced read on the first try).

### `bytedance/seedance-2-5` — Seedance 2.5 (alias `seedance25`)

The input contract matches 2.0 Fast (`first_frame_url`, `last_frame_url`, `reference_image_urls`/`_video_urls`/`_audio_urls`, `generate_audio`), and it adds `1080p`, a duration of **4–30s** (`-1` = auto), `return_last_frame`, `draft` (480p only) and `web_search`.
- ⚠️ **A first-frame (or first+last) job only accepts `aspect_ratio: adaptive`.** 9:16 is rejected: `Seedance 2.5 first-frame and first-last-frame tasks only support adaptive aspect ratio`. With a 9:16 master, adaptive returned 478×856 at 480p.
- **Measured: 224.0 credits for 8s @480p** image-to-video with native dialogue (28/s, `reported`). The catalogue lists 63/s at 720p with no video input, so 8s @720p ≈ 504.
- Used for cast voice samples where 2.0 Fast didn't land an accent (a cast member with an Indian accent).
- **`--video` → `reference_video_urls` (≤3) wired into `kie_video.sh` for seedance25 on 2026-11-26**. Payload verified by `KIE_DRY_RUN`; **TESTED 2026-11-26: kie REJECTS first frame + reference video together** ("The reference video and the first and last frames are mutually exclusive, and only one scene can be selected"; 0cr). `--video` on seedance25 works only WITHOUT `--image`/`--last-frame`. Also: h3 reference mode rejects reference videos under 2.0s (`video duration 1900 ms, expected [2000, 15000]`).

### H3 image mode 2K is aspect-dependent (measured 2026-11-12)
First+last frame, 4s: a **9:16** 2160×3840 frame pair rendered at `2K`, but the **16:9** 3840×2160 pair was rejected `resolution must be one of ["768P"]` (billed 0). Landscape start+end on H3 = 768P only; plan for it or route landscape transformations elsewhere.

### Three-model bake-off, same 6s shot (measured 2026-11-16)
1:1 1024² start frame (plus the end frame where the model takes one), with an identical prose prompt:
- `h3 --mode image --resolution 768P --last-frame`: **48 cr** (8/s confirmed) and returned **768×768**, 6.58s. Labels on the stationary packs went visibly mushy (warped letters, wrong digits), so at 768P any legible pack needs a label lock.
- `kling --resolution 1080p --duration 6`: **151.2 cr** (25.2/s) and returned **1440×1440** for a square input, 6.04s. Pack labels held best. With no end frame, the final pose was the model's own (pouch tilted, label angled).
- `seedance25 --resolution 720p --aspect adaptive --last-frame`: **378 cr** (63/s, the list price is accurate) and returned **960×960** for a square input, 6.04s. Landed exactly on the end frame.

### Seedance 2.5: reference images and first/last frames are mutually exclusive (measured 2026-11-16)
`first_frame_url`/`last_frame_url` together with `reference_image_urls` is rejected at submit: *"The reference image and the first and last frames are mutually exclusive, and only one scene can be selected"*. Nothing was billed (no task created). A job is either frame-driven (start/end frames, packs come only from those frames) or reference-driven (≤9 refs, no frame control). **Seedance 2.0 Fast enforces the same rule** (verified 2026-11-23: `first_frame_url` + `reference_image_urls` rejected, billed 0). For cast identity in a frame-driven job, put the people IN the start frame.

## Sound effects — Suno "Sounds" (`ai-music-api/sounds`), added 2026-11-17
- Unified jobs contract: `POST /api/v1/jobs/createTask` `{"model":"ai-music-api/sounds","callBackUrl":…,"input":{"prompt"(≤500),"model":"V6|V6_MINI|V6_WILD|V5_5|V5","sound_loop":bool,"sound_tempo":1-300,"sound_key":"Any|Cm|…"}}`.
- **2.5 cr per request (measured), returns 2 clips.** Clips are under `data.response.data[].audio_url` in recordInfo. kie_lib's kie_poll does NOT parse that, so use `scripts/kie_sfx.sh`.
- Measured: one-shots (thud, swish) come back as 2.0s clips with the hit in the first 0.1-0.7s. Ambiences come back as 11-12s and heartbeat as 5-8s. "pouch crinkle" gave repeated crinkles every ~1.2s, so cut the one you need. Starting the prompt with "sound effect only, no music:" kept them all free of music.

## Chat / vision models (synchronous), measured 2026-12-01
- **Gemini 3.1 Pro**: `POST /gemini-3.1-pro/v1/chat/completions` (OpenAI shape, `stream:false`). Every media type, video included, goes in as `{"type":"image_url","image_url":{"url":…}}`, and base64 `data:` URLs work for images. Video-only analysis **mis-times shots by up to 2**; send per-shot first+last frames, ≤10 shots per call, and validate the ids. ~0.15 cr per 1k tokens (a 51-shot ad = ~23 cr). ~90s per 10-shot batch.
- **Claude (opus/sonnet/haiku-5-5)**: `POST /claude/v1/messages` (Anthropic shape; `thinkingFlag`, `max_tokens` default 4096; the response carries `credits_consumed`). **Text works; ANY image block (base64 or url) returns HTTP 500/502, every retry.** Don't use it for vision. ~12s floor per call; transient 502s on text too, so retry 5× with backoff.
- **Nemotron 3.5 Transcribe** (`nvidia/nemotron-3-5-transcribe`, jobs API, `timestamps:true` for word times) failed "The service is busy" 6/6 on 2026-12-01. Use local whisper.cpp instead.
