# For AI agents

You have been asked to build, run, fix or extend GenCenter on the user's Mac. GenCenter is a local web app with three modes: Image and Video generation on kie.ai, and an Ad Cloner. It is built for one person and has no accounts and no cloud database.

## Building it for the user

Follow `SETUP.md` step by step and run each **Check**. Don't skip ahead. Specifically:

1. `bash scripts/setup.sh --yes`. If Homebrew isn't installed, its installer needs the user's password: ask them to run `bash scripts/setup.sh` themselves in a terminal, then continue.
2. **Ask the user for their keys** (kie.ai, ElevenLabs) and write them into `.env` yourself, or have them paste the keys in. Never print a key back, log it, commit it or put it in any other file.
3. `claude` sign-in is interactive. Ask the user to run `claude` once in their own terminal.
4. Ask the user for their ElevenLabs voice IDs, or help them pick some, and write them into `voice.voices` in `cloner/config/cloner.json`.
5. Help the user write their first product folder (`SETUP.md`, step 7). Facts must come from the user or their product page. **Never invent a claim, number, ingredient or review.** When you draft `SAYABLE.md`, leave every box `[ ]` for the user to tick.
6. `npm start`, then `npm run doctor`. Don't report success until the doctor passes and the page loads.
7. Offer step 9 (`scripts/service.sh install`) so it survives a reboot.

## Spending rules

kie.ai credits and ElevenLabs characters are the user's money.
- Don't press Generate, approve a cloner step or call a generation adapter to "test" something without the user's go-ahead. Say what will render and roughly what it costs.
- For a free end-to-end test, use the zero-spend config: `ADCLONER_CONFIG=config/cloner.local-test.json` (local stand-ins for every generation, macOS `say` for voice). See `cloner/examples/README.md`.
- `GET /api/health` and the credit balance call are free.

## Working on the code

| Task | Where |
|---|---|
| Add or change an image/video model | `src/lib/registry.ts` only. Each model declares its kie.ai model id, its fields and how they map to the request. The form, validation and cost estimate follow from it. Tests: `src/lib/registry*.test.ts` |
| Change how kie.ai is called | `src/lib/kie.ts` (browser side) and `/api/kie` in `server/index.mjs` (adds the key; only allow-listed paths pass) |
| Library, media, persistence | `server/index.mjs` (`Table`, `/api/library`, `/media`) and `src/lib/storage/server.ts` |
| Ad Cloner UI | `src/components/cloner/*` and `src/lib/cloner/*` |
| Ad Cloner task → engine | `cloner/scripts/adcloner/gencenter.py` (one function per task kind) and the queue in `server/index.mjs` |
| The cloner method itself | `cloner/` (`SKILL.md`, `briefs/`, `references/`, `scripts/adcloner/*.py`). Read `cloner/CLAUDE.md` first |

Before you finish any change:

```bash
npx tsc -b && npm test && npm run lint && npm run build
```

For a change to the server or the cloner, also run the zero-spend clone end to end. Point `ADCLONER_CONFIG` at a copy of `cloner/config/cloner.local-test.json` with `llm.provider` set to `cli`, start the server, and drive the steps from the UI or `POST /api/cloner/tasks`. `ARCHITECTURE.md` describes every route and task kind.

## Ground rules

- Keep it local and single-user. Don't add accounts, a cloud database or telemetry unless the user asks.
- Keys stay server-side, in `.env`. The browser never gets them.
- Never commit `.env`, `cloner/config/cloner.json`, `data/`, `library/`, real reference ads or real product photos.
- Never let an image or video model draw text. Describe marks as shapes and colours, and add on-screen text in the edit.
