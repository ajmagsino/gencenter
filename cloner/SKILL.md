---
name: ad-cloner
description: Clone a proven narrated video ad for your own product. The clone keeps the reference's beats, shot order and pacing, re-shot with your facts, your cast and your pack, cut on your voiceover's exact words, with alternate hooks, captions, two music beds and an editor pack (FCPXML, EDL, SRT). Use when someone says "clone this ad", "make our version of this competitor ad", "rip this winner for our product", "same ad, our product", pastes an Ad Library or video link and asks for our version, or wants a swipe file turned into a finished video. Not for a brand-new script (write one first), statics, or a pure restyle of your own winner with the script locked.
---

# Ad Cloner

Takes a proven video ad (yours or a competitor's) and a product, and returns the same ad rebuilt for that product: the reference's structure beat for beat, its shot rhythm mirrored, new words from your product's facts only, your faces and your real pack, cut on your voiceover's words, in several hook variants, plus every file an editor needs to keep going. A Python CLI does the media work; the thinking steps run on whatever LLM you point it at, including the agent reading this.

Read `references/principles.md` once before your first run. It explains why each rule below exists, so you can judge the cases the rules don't cover.

## Before you start: what you need

| Need | Where it comes from |
|---|---|
| **Config** | `config/cloner.json` (copy `config/cloner.example.json`). No config → build it with the user first (README, Setup). |
| **A product folder** | `library/products/<id>/`: `PRODUCT.md` (facts, offer, do-not list), `pack.png`, ideally `SAYABLE.md` and `LABEL.md`. See `adapters/library.md`. **Without `SAYABLE.md` the clone is accurate but flat**: tell the user before you start. |
| **A reference ad** | A video file, a direct video URL or a Facebook Ad Library link (`adapters/intake.md`). It must be **narrated**: the cloner rebuilds a voiceover ad. |
| **An LLM** | `llm.provider`: `agent` (you do the thinking steps yourself), `cli` (a headless agent CLI) or `openai` (any OpenAI-compatible API). Vision is required. `adapters/llm.md`. |
| **Generation + voice** | Command templates for image, video, music; ElevenLabs or a local voice. `adapters/generation.md`, `adapters/voice.md`. |
| **ffmpeg with libass** | For assembly and burned captions. Optional: cast library (`library/cast/`), whisper.cpp, Node + Playwright for Ad Library links. |

Run everything through `scripts/cloner <command> <project>`. `scripts/cloner status <project>` always says what to do next. Work autonomously between gates; stop only at a gate, a spend gate, a decision the project lists, or a hard blocker (no product facts, no narration in the reference, no working vision model).

## Hard rules

1. **Mirror the reference's pacing. Don't reinvent the ad.** Same beats, same shot order, each shot's share of the runtime kept. The reference is proven; your job is fidelity. (Short-shot rules you use for your own ads don't apply to a clone.)
2. **Facts come only from the product folder.** `PRODUCT.md`, `PAGE.md`, and lines ticked `[x]` in `SAYABLE.md`. The reference's numbers, ingredients, customer counts, stock counts and discounts are theirs. The fact check is a separate pass from the writer: never let the writer grade its own claims.
3. **Gates before spend.** Script approved → elements + voice approved → start frames approved → only then clips (about 80% of the cost). Every spending command stops with WHAT / COST / THEN until the user says yes; then re-run with `--yes`. Never pass `--yes` on your own judgment.
4. **Cut on words.** Shots are placed on the chosen voiceover's word timings, by meaning first and reference rhythm second. Use forced alignment when you can (`voice.align: elevenlabs`); transcription timings drift by up to two seconds.
5. **Nobody on screen talks under a narrator.** Unless the reference has an on-screen speaker, mouths stay closed. Remove speech words from prompts rather than appending "nobody talks": video models obey the speech word.
6. **The real product only.** The pack comes from `pack.png` and `LABEL.md`. Never let a model draw text, numbers or logos; describe a mark's geometry instead.
7. **The creative director's edits are permanent.** A shot they direct is pinned: their note rides every regeneration, and automatic fixes never touch it.
8. **The machine watches the cut before a human does.** Run `review` on every assembled cut and fix hard defects (talking, wrong product, broken bodies, drawn text, freezes) before you show it. Soft flaws can ship and get listed.

## Step 1: Set up the project

```bash
scripts/cloner init <project-id> --ref <file|url|ad-library-link> --product <product-folder> [--title "..."]
```
Check the product folder first: no `SAYABLE.md` → say the clone will be flatter and offer to draft one for the user to tick (`adapters/library.md`).

## Step 2: Read the reference (`analyse`)

Downloads, finds every cut (ffmpeg scene detection), reads each shot from its own first and last frame, transcribes the voiceover with word times, and maps the beats. With `llm.provider: agent` the command stops at each thinking step (exit code 3) and names a folder: read its `TASK.md`, look at every image it lists, write the named file, re-run the same command. Check by eye: shot count against the video, beats that make sense, `meta.json`'s narrator gender and `on_screen_speaker`.

## Step 3: Write the script (`script`), GATE 1

The copywriter step (optionally as a persona, `copywriter.persona_file`) rewrites every beat to its reference word count ±10% and writes the alternate hooks; a separate pass lists every unsupported claim in `flags.json`. Read `script.md` (in the project folder) against `references/qa-checklist.md` § Script. Fix flagged lines, show the user the script and the flags, and run `approve script` only on their OK. Edits to `script.md` before approval are kept.

## Step 4: Elements and voice (`elements`, `plates`, `voices`), GATE 2

`elements` casts every reference character (from `library/cast/` under its locking rules, or NEW with a full look), merges locations, picks hero props, and marks shots that no longer fit the new script with a replacement. `plates` (spend) renders location and prop plates and masters for new characters. `voices` records every configured voice at each speed. Report the decisions `status` lists (cast locks, one face playing many people). Compare the takes' lengths with the reference: a TTS voice usually reads slower than an ad narrator, so a faster take often matches the pacing best. When the user picks: `pick-voice "<voice>" <speed>`, then `approve elements` (and `approve voiceover` is implied by the pick).

## Step 5: Start frames (`frames`), GATE 3

Prompts are written per shot (cast, location, product refs attached), then drawn. Open every frame in `gen/` against `references/qa-checklist.md` § Frames. Redo a bad one: `frames <p> --shots S07 --note "what to change" --yes`. When the set is right, show the user and `approve storyboard`.

## Step 6: Clips, timing, music, cut

```bash
scripts/cloner clips <p> --yes          # after the user approves the spend
scripts/cloner retime <p>               # every shot gets its first word
scripts/cloner audio <p>                # optional: hear the reference's beds (audio-capable model)
scripts/cloner music <p> --yes          # tension bed -> sales bed at the product reveal
scripts/cloner cut <p>                  # every hook, clean + captioned
```

## Step 7: Review and fix, before anyone sees it

`review` pulls three stills per shot and checks talking, product, bodies, picture-vs-line, drawn text and freezes. Then `fix --yes` applies its fixes (pinned shots excepted), or `edit "<request>" --yes` for anything in plain words, `nudge <p> S07 1` to move a cut by a word, `restore <p> S07 2` to bring back an earlier clip. Re-run `review` after a fix round. Watch every hook yourself at full size against `references/qa-checklist.md` § Cut.

## Step 8: Deliver

Show the user `exports/H*_captioned.mp4` and `_clean.mp4`. Their change requests go through `edit` (it pins what they direct). On approval: `approve cut`, `package` (the editor pack zip), then deliver per `adapters/delivery.md`. Report: hooks made, shots replaced and why, review flags fixed and shipped, fact flags, spend (`status` sums it), anything untested.

## Revisions

A note on one shot → `edit` or `clips --shots S07 --note "..."` (pins it). A script change → edit `script.md`, `approve script` again, then re-run `voices`/`pick-voice` (a new read invalidates the cut) and `retime`, `cut`. Caption or music look → `settings <p> --captions '{"style":"karaoke"}'`. A changed file goes to the destination as a new version of the same asset, never a new name.

## Files in this skill

| File | Use at |
|---|---|
| `references/principles.md` | once, before the first run |
| `references/qa-checklist.md` | Steps 3, 5, 7 |
| `references/lessons.md` | when something goes wrong or isn't covered here |
| `references/field-evidence.md` | when deciding how far to trust a step |
| `references/project-json.md` | when you need to read or repair project state |
| `adapters/llm.md`, `generation.md`, `voice.md`, `intake.md`, `library.md`, `delivery.md` | setup, Steps 1-2, 8 |
| `briefs/*.md` | the prompts for every thinking step (edit to tune) |
| `scripts/cloner` | every step |
| `config/cloner.local-test.json` + `examples/` | a zero-spend run that proves your setup |
