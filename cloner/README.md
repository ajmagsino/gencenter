# ad-cloner

> **Inside GenCenter:** this folder is the Ad Cloner's engine. GenCenter's server runs it for you
> (`scripts/adcloner/gencenter.py` is the bridge; each button in the Ad Cloner tab is one task), using
> `config/cloner.json` made from `config/cloner.gencenter.example.json`. Set GenCenter up with `SETUP.md`
> at the repo root. Everything below also works on its own from the command line.

Clone a proven video ad for your own product: same structure, pacing and shot rhythm; your words, faces and pack.

Give it a winning narrated ad (a competitor's from the Ad Library, or one of your own) and a product folder. It returns the same ad rebuilt for that product in several hook variants, captioned and clean, with two music beds and an editor pack (clips, frames, voiceover, SRTs, FCPXML for Resolve/Final Cut, EDL for Premiere). An agent following this skill beats an agent improvising because the hard parts are already solved in code and in the rules: shots are read from their own frames, cuts land on exact words, facts can't leak from the reference, nothing expensive renders before a human approves the cheap step before it, and a machine reviews the cut before a person does.

Built from a production workflow at a direct-response brand, then stripped of everything company-specific. The method, rules, QA and lessons are intact; your products, cast, models and vendors plug in through one config file and the adapters.

## What you get

- `SKILL.md`: the workflow an agent follows (Agent Skills format; any agent can read it via `AGENTS.md`)
- `scripts/cloner`: the CLI (Python 3.9+ standard library + ffmpeg); every stage resumable, project state in one `project.json`
- `briefs/`: the ten prompts for the thinking steps, model-neutral and editable
- `references/`: principles, QA checklist, lessons learned, anonymised field evidence, the project schema
- `adapters/`: how to plug in an LLM, generation vendors, voice, reference intake, your product and cast library, delivery
- `adapters/kie/`: ready-made image / video / music scripts for kie.ai; `adapters/local/`: zero-cost stand-ins for testing
- `examples/`: a fictional brand, a synthetic reference ad and the acceptance test

## Setup (about 10 minutes)

1. Install `ffmpeg` with libass (`ffmpeg -filters | grep subtitles`). Optional: `whisper-cli` + a ggml model, `yt-dlp`, Node (`cd scripts && npm i playwright && npx playwright install chromium` for Ad Library links).
2. `cp config/cloner.example.json config/cloner.json`, then choose:
   - **LLM** (`llm.provider`): `agent` needs nothing (the agent running the skill does the thinking); `cli` runs a headless agent such as `claude -p` or another CLI; `openai` takes any OpenAI-compatible endpoint. See `adapters/llm.md`.
   - **Generation**: keep the kie.ai templates and `export KIE_API_KEY=...`, or swap in your vendor's scripts (`adapters/generation.md`).
   - **Voice**: `export ELEVENLABS_API_KEY=...` and put your voice ids in `voice.voices`, or use the local command + whisper (`adapters/voice.md`).
3. Add a product: `library/products/<id>/PRODUCT.md`, `pack.png`, and ideally `SAYABLE.md` + `LABEL.md` (`adapters/library.md`). A cast library is optional.
4. Prove the setup with no spend: `examples/brightline/make_reference.sh`, then follow `examples/README.md` with `ADCLONER_CONFIG=config/cloner.local-test.json`.
5. Point your agent at this folder:
   - **Claude Code:** symlink the folder into `~/.claude/skills/ad-cloner/`, then "clone this ad for <product>: <link>".
   - **Any other agent:** "Read AGENTS.md in this repo and follow it."

## The core idea in one paragraph

A proven ad is a solved problem: its beats, order and rhythm already persuade. So the clone changes only what must change (the words to your product's truth, the faces to your cast, their pack to yours) and protects everything else. That takes precision in three places people usually guess: what each shot actually shows (read from its own frames, not from the video as a whole), when each word lands (forced alignment, not transcription), and which facts are yours (a separate check against your product folder, not the writer's judgment). Spend follows approval: script, then elements and voice, then still frames, and only then the clips that cost most of the money.

## Status

Part of GenCenter (MIT). Tested end to end with the local stand-ins and a headless CLI as the LLM (see `references/field-evidence.md` for what has and hasn't been proven).
