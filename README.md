# GenCenter

Your own AI creative studio, running on your Mac. One local web app for three jobs:

- **Image**: generate stills on [kie.ai](https://kie.ai) with GPT Image 2 / 2.5, Nano Banana 2 and Seedream 5 Lite. Prompt, reference images, aspect ratio, resolution, variations.
- **Video**: generate clips on kie.ai with Kling V3 Turbo and Kling 4.0, Seedance 2.0 Fast, Minimax H3, Wan 3.0 and Veo 3.1. Start and end frames, image, video and audio references, duration.
- **Ad Cloner**: drop in a proven video ad (a link or a file) and get your product's version of it, shot for shot and at the same pace. GenCenter reads every shot, transcribes the voiceover, maps the beats and writes your script with a fact check against your product folder. It then plans the cast and locations, records ElevenLabs voices, renders start frames and clips on kie.ai, and cuts every hook variant with captions and music. At the end it builds an editor pack (clips, SRTs, FCPXML/EDL).

Everything you make is saved to a library on your Mac. Results are copied out of kie.ai before their links expire. There are no accounts and no cloud database. GenCenter is a single Node server on `localhost` and keeps its data in `data/`.

> **macOS only for now.** Built for one person on one Mac, such as a Mac mini that stays on. There is no login, so keep it on `127.0.0.1` (the default), or only open it to a network you trust.

## Quick start

```bash
git clone <your fork's URL> gencenter && cd gencenter
bash scripts/setup.sh        # installs what's missing, creates .env and the cloner config, builds the app
open -e .env                 # paste your kie.ai key (and ElevenLabs key for the Ad Cloner)
npm start                    # → http://localhost:5180
npm run doctor               # checks everything; says exactly what to fix
```

**[SETUP.md](SETUP.md)** walks through every step: keys, voices, your product library, keeping it running in the background, and opening it to other devices. If an AI agent is building it for you, point it at **[AGENTS.md](AGENTS.md)**.

## What it costs

GenCenter itself is free (MIT). Generation is billed by kie.ai in credits. Image and Video show an estimate before you press Generate, the Ad Cloner's spending steps say what they will render, and the header shows your live balance. Voices are billed by ElevenLabs. The Ad Cloner's thinking steps (reading shots, writing the script, reviewing the cut) run on your Claude Code subscription through the `claude` CLI, or on any OpenAI-compatible API you configure.

## Repo map

| Path | What |
|---|---|
| `src/` | The web app (React 19 + TypeScript + Tailwind v4 + Vite) |
| `src/lib/registry.ts` | Every image and video model and its settings: **the one file to edit to add a model** |
| `server/index.mjs` | The local server (Node 20+, no dependencies): kie.ai proxy, library, media, Ad Cloner task queue |
| `cloner/` | The Ad Cloner engine (Python 3.9+, ffmpeg): method, prompts, adapters, QA rules. Has its own [README](cloner/README.md) |
| `scripts/` | `setup.sh`, `doctor.sh`, `service.sh` (run at login), `dev.mjs` |
| `data/` | Created at runtime, git-ignored: your library, media files, clone projects, logs |
| `library/` | Created by setup, git-ignored: your products (and optional cast) for the Ad Cloner |

How the pieces fit: [ARCHITECTURE.md](ARCHITECTURE.md).

## Licence

MIT, see [LICENSE](LICENSE). The caption fonts (Montserrat, Rubik, Poppins) are under the SIL Open Font License; see `public/fonts/licenses/`. Only clone ads you have the right to adapt, and only make claims your product can back up.
