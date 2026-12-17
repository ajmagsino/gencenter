# Lessons (each one paid for once)

Format: what happened, anonymised → the rule now in the method or the code.

## Reading the reference
- Whole-video analysis described the right content in the wrong shots (off by up to 2 shots), which would have briefed every frame against the wrong shot → read each shot from its own first + last frame.
- One answer covering ~50 shots assigned one id twice and drifted by one from there on → batch (`llm.vision_batch`, 10 for API models) and reject any batch whose ids don't match exactly.
- Scene detection at threshold 10 missed real cuts; at 5 it slightly over-splits camera moves → threshold 5, and the describe step flags `same_scene_as_previous` / `second_scene_inside`. No threshold catches dissolves: the describe step names transitions.
- A file copy to the worker silently copied zero frames, and the model (correctly) refused to invent descriptions → count the frames before calling the model.
- A hosted transcription model answered "service is busy" six times out of six → have a second transcription path (whisper.cpp locally).
- Ads ship burned-in captions → the describe brief says to ignore them.
- The ad library blocks plain HTTP downloaders (403) → a headless browser reads the video URL from the page. Those URLs are signed and expire: download at once, never store the link. If the bot check tightens, fail loudly and ask for the file.

## Writing
- Facts-only rewrite: accurate, flatter than the reference, because the reference sold felt outcomes the spec sheet didn't contain → `SAYABLE.md` with human-ticked outcome lines; only `[x]` lines count.
- The writer never flags its own claims → a separate fact-check pass writes `flags.json`.
- The reference showed their product in a different form (pouch vs bottle) → the elements step's visual-fit pass replaces every shot that shows their form, their numbers or their claims.

## Voice and timing
- Reference narrators read ~180+ WPM; TTS voices at house settings read ~140-160, and a speed setting barely moved one model → audition each voice at a pitch-safe atempo (×1.2) as well; pick by length against the reference.
- First full run, judged "a poorly edited video": shots placed by beat time × reference proportion, transcriber word times off by a median 0.5 s, and a character talking to camera under the narrator → forced alignment, shots matched to WORDS by meaning first, nobody talks, and an automated review before the human sees it.
- Captions from a transcript misspelled the product name → caption words are the script's words, laid onto the measured times.

## Generating
- A prompt inherited "speaking to camera" from the reference description; the video model obeyed it over "nobody talks" → strip speech sentences from frame AND motion prompts.
- Vendors returned WEBP files named `.png` → re-encode every image after download.
- ~20 parallel jobs on one key hit the vendor's rate limit → 3 parallel images, 6 parallel clips; retry a failed submit, never re-bill.
- A vendor's temporary download host truncated files under load → decode-check every clip before marking it done.
- Image models letter props and bake logos into shoes and gear → "plain, no logo", and describe a mark's geometry, never its words.
- Music models open with silence or a slow intro that can't be prompted away → trim leading silence; the sales bed starts at the product reveal.
- Some LLM proxies accept a request with images and fail on every image block (HTTP 500) → test one image before trusting a provider for vision.

## Editing
- Two identical "fix" jobs ran at once and paid twice → one job per project at a time (the CLI is sequential; don't run two commands on one project in parallel).
- A fix round built from a review taken before the director's edit re-animated the directed shot twice → directed shots are pinned with their note; review fixes are ignored when the clip changed since that review; every clip version is restorable.
- A variable font's default instance was Thin, so captions rendered faked-bold → point `captions.fonts_dir` at static font files, and check captions by eye.
- A CDN cached old media under the same name → every regeneration gets a new versioned file name (`S07_c3.mp4`).
- Headless agents can only read inside their working folder → inputs are copied into each task folder, never symlinked.
- Headless agent logins tied to a desktop keychain fail over ssh and from schedulers → use the CLI's long-lived token mechanism in the environment, not an interactive login.
