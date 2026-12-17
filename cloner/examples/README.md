# Worked example: Brightline Beam (fictional) clones a "Lumo" ad (synthetic)

Everything here is invented. The reference is a synthetic 23-second narrated ad (6 coloured scenes, a macOS `say` voiceover) built by `brightline/make_reference.sh`, so the run needs no third-party footage and no spend. Generation uses the local stand-ins (`adapters/local/local_gen.py`): frames are colour cards with the pack inset and clips are push-ins, so **the output proves the plumbing and the method, not the look**.

## Run it

```bash
examples/brightline/make_reference.sh                     # -> output/brightline-ref/reference.mp4, pack.png, cast masters
export ADCLONER_CONFIG=config/cloner.local-test.json        # llm.provider agent: you do the thinking steps
scripts/cloner init lumo-test --ref output/brightline-ref/reference.mp4 --product brightline-beam
scripts/cloner analyse lumo-test                            # exit 3 = an agent task; do it, re-run
scripts/cloner script lumo-test                             # then read script.md + flags.json
scripts/cloner approve lumo-test script
scripts/cloner elements lumo-test
scripts/cloner plates lumo-test --yes                       # local stand-ins: 0 credits
scripts/cloner voices lumo-test
scripts/cloner pick-voice lumo-test Daniel 1.0
scripts/cloner approve lumo-test elements
scripts/cloner frames lumo-test --yes
scripts/cloner approve lumo-test storyboard
scripts/cloner clips lumo-test --yes
scripts/cloner retime lumo-test
scripts/cloner music lumo-test --yes
scripts/cloner cut lumo-test
scripts/cloner review lumo-test
scripts/cloner package lumo-test
```
Needs macOS `say` (or espeak-ng) and whisper.cpp with a ggml model at `~/models/ggml-base.en.bin` (or edit `voice.whisper`). To let a headless CLI do the thinking steps, copy the config and set `llm.provider: cli` (`adapters/llm.md`).

## What the reference run did (headless CLI as the LLM)

- **analyse:** 5 shots from 6 scenes: the detector missed the navy → dark-red cut (two dark flat colours). The describe step flagged it (`second_scene_inside`), which is its job. 62 words at 161 WPM, 5 beats (hook, mechanism, ease, social proof, offer).
- **script:** every competitor fact dropped (6 hours, 2 seconds, 12,000 riders, 40% off, the 20-minute claim); replaced with Brightline facts (800 lumens, 3 hours) and a ticked SAYABLE line ("drivers notice the daytime flash") for the social-proof beat, because the do-not list forbids customer counts. Each beat within ±10% of its reference word count. Fact check: 0 flags. Two alternate hooks: a promise ("charge once, forget it till the weekend") and a calm-outcome opening.
- **elements:** visual fit marked the crowd shot (their customer count) and the offer card (their discount) as not fitting, with replacements. No faces in the reference, so no cast.
- **spend gate:** `plates` without `--yes` stopped with WHAT / COST / THEN (exit 4).
- **voice:** `Daniel` at 1.0 read 21 s against the reference's 23 s. Word timings were approximate (whisper path).
- **retime:** all 5 shots kept, music switch on "Brightline Beam" (the product reveal).
- **cut:** H1 21.0 s, H2 22.5 s, H3 21.3 s, clean + captioned.
- **review:** flagged all 5 shots as not showing what the line says. Correct: the stand-ins are colour cards. On real generations this is where talking mouths, wrong packs and drawn text get caught.
- **edit** "karaoke captions with a cyan highlight, start the offer shot one word later" → captions changed, one cut moved, re-assembled. **fix / nudge / restore / director note** all exercised; the directed shot was pinned with its note.
- **package:** 31 MB zip with every folder listed in `adapters/delivery.md`.
