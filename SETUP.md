# Set up your own GenCenter

This guide takes a Mac from nothing to a running GenCenter, including the Ad Cloner. It is written so that a person or an AI agent can follow it top to bottom. Each step ends with a **Check**; don't move on until it passes.

Time: about 20 minutes, plus however long your product folder takes to write.

| You need | For | Where |
|---|---|---|
| A Mac on macOS 13 or newer (Apple silicon or Intel) | everything | |
| A kie.ai account with credits | Image, Video, Ad Cloner frames/clips/music | https://kie.ai |
| An ElevenLabs account | Ad Cloner voiceover and word timings | https://elevenlabs.io |
| A Claude subscription (Pro or Max) with Claude Code | Ad Cloner thinking steps | https://claude.com/claude-code |

Only want Image and Video? You need only the kie.ai key: do steps 1–5 and 9, and run setup with `--no-cloner`.

---

## 1. Get the code

Fork this repository on GitHub, then clone your fork:

```bash
cd ~
git clone https://github.com/<you>/gencenter.git
cd gencenter
```

**Check:** `ls` shows `README.md`, `SETUP.md`, `src`, `server`, `cloner`, `scripts`.

## 2. Run setup

```bash
bash scripts/setup.sh          # asks before each install
# bash scripts/setup.sh --yes  # agents: no questions
```

The script only adds what's missing and never overwrites your settings. It handles:

1. **Homebrew**, then **Node 20+**.
2. For the Ad Cloner: **Python 3.9+**, **ffmpeg** (with libass, which burns in captions), **yt-dlp** (downloads TikTok, Instagram and YouTube links), optional **playwright** (reads Meta Ad Library links) and **Claude Code**.
3. `npm install`.
4. Creates `.env` and `cloner/config/cloner.json` from their templates.
5. Creates `library/products/` with a fictional example product, and `library/cast/`.
6. Downloads the four caption fonts into `fonts/`.
7. Builds the app into `dist/`.

**Check:** it ends with `Done.` and the next steps.

> If Homebrew asks for your password, that's Homebrew's own installer. On Apple silicon, open a new terminal afterwards (or run `eval "$(/opt/homebrew/bin/brew shellenv)"`) so `brew` is on your PATH.

## 3. Sign in to Claude Code (Ad Cloner only)

The Ad Cloner runs `claude -p` in the background to read shots, write the script and review the cut. It needs to be signed in once:

```bash
claude          # follow the sign-in prompt, then type /exit
```

**Check:** `claude -p "say ok"` prints `ok`.

Prefer another model? Set `llm.provider` to `"openai"` in `cloner/config/cloner.json`, fill in `llm.openai.base_url` and `model` (it must accept images), and put `OPENAI_API_KEY` in `.env`. See `cloner/adapters/llm.md`.

## 4. Add your API keys

Open `.env` (`open -e .env`) and fill in:

```ini
KIE_API_KEY=...          # https://kie.ai/api-key
ELEVENLABS_API_KEY=...   # https://elevenlabs.io/app/settings/api-keys (Ad Cloner only)
```

`.env` is git-ignored. Never commit it or paste it anywhere. The keys stay on the server, and the browser never sees them.

**Check:** `npm run doctor` shows `✓ KIE_API_KEY set`.

## 5. Start it

```bash
npm start
```

Open **http://localhost:5180**. Click **Status** (top right): every line you need should be green.

**Check:** the header shows your kie.ai credit balance. Then make one image: Image → Nano Banana 2 → type a prompt → Generate (about 8 credits). It appears in the grid, and a copy is saved in `data/media/`.

Leave it running in this terminal for now. Step 9 makes it run in the background.

## 6. Try the Ad Cloner with no spend (optional but recommended)

Setup made a synthetic test ad at `data/example-reference/reference.mp4`, with six coloured scenes and a robot voiceover. Use it to prove the pipeline before you spend on a real one:

1. Ad Cloner → **+ New clone** → drop `data/example-reference/reference.mp4` → product **Brightline Beam** → Start.
2. In 5–15 minutes it reaches **Script: needs review**. Read the two columns: their words on the left, yours on the right, each beat within ±10% of the word count.

That much uses only Claude Code (no kie.ai credits). The next button, **Approve script**, renders location plates on kie.ai. Stop here if you only wanted the check.

## 7. Add your product

Each product is a folder in `library/products/`. The folder name is the product's id. Delete the `brightline-beam` example once you have your own.

```
library/products/my-product/
  PRODUCT.md     required: the facts the script may use
  pack.png       required for product shots: one clean photo of the real pack/product
  SAYABLE.md     strongly advised: outcome lines you stand behind
  LABEL.md       advised: what the label looks like, described as shapes and colours
  product.json   optional: {"name": "My Product", "brand": "My Brand", "form": "a 60-count amber bottle"}
  PAGE.md        optional: your product page copy, as a second fact source
```

**`PRODUCT.md`** is the only source of facts. The copywriter can't use anything that isn't in it, and the fact check flags anything that slips through. Write:
- what it is, its size and form, what's in it, and how it's used
- the mechanism: why it works, in plain words
- the offer rule (for example "never state a price or discount") and the guarantee
- a **Do not** list: claims, words and comparisons that must never appear

**`SAYABLE.md`** holds outcome lines, one per line, each tagged and ticked by you:

```
- [x] [PDP] Most people notice the difference in the first week
- [x] [LIVE] "I stopped dreading my evening walk" (customer review)
- [ ] [NEW] Sleeps better within days        ← unticked lines are ignored
```

Without it the script is accurate but flat. The writer can only restate label facts.

**`pack.png`**: a well-lit photo of the real pack on a plain background, at least 1000 px. Every frame that shows your product uses it as the reference, so a bad photo means a wrong pack in every shot.

**`LABEL.md`**: describe the label as geometry ("white cap, dark green label band across the middle third, a round gold seal top left"). Never write the words that are printed on the pack: image models garble text.

Full spec: `cloner/adapters/library.md`. Example: `cloner/examples/brightline/library/products/brightline-beam/`.

**Check:** New clone → the product dropdown lists it, with no warnings under it.

### Optional: a cast library

Without one, the cloner invents each person in the reference and generates their portrait the first time. To reuse the same faces across clones, add `library/cast/roster.json`:

```json
[{"code": "C01", "name": "Dana", "casting_call": "50s woman, warm, reading glasses", "gender": "female",
  "age_band": "50s", "set": "core", "product_lock": "My Product"}]
```

Add a portrait at `library/cast/C01/master.png`. By default a face belongs to one product: it isn't offered for another, so your ads don't share spokespeople. Characters in the `novelty` set are exempt.

## 8. Configure voices and the cloner

Open `cloner/config/cloner.json`. Setup made it from `cloner.gencenter.example.json`, so most of it is ready. Change these:

**Voices (required).** In ElevenLabs, open Voices, pick or add voices you like, and copy each Voice ID. Then:

```json
"voices": {
  "male":   [{"name": "Adam",  "id": "pNInz6obpgDQGcFmaJgB"}, {"name": "Second male", "id": "..."}],
  "female": [{"name": "Rachel","id": "21m00Tcm4TlvQkRUoySd"}]
}
```

The cloner records every voice of the narrator's gender reading your script, and you pick the best one in the Voiceover tab. Two per gender is plenty. Each audition costs ElevenLabs characters.

**Other settings you might change:**

| Key | Default | What |
|---|---|---|
| `hooks` | 4 | How many hook variants each clone gets |
| `format` | 720×1280, 9:16 | Output size |
| `generation.video` | Kling, 720p | Which kie.ai model animates the clips. The kie adapters are in `cloner/adapters/kie/` |
| `spend.unit_costs` | kie credit estimates | Used for the "about N credits" figures |
| `voice.elevenlabs.model_id` / `settings.speed` | eleven_v3, 1.1 | Voice model and pace |
| `captions` | Montserrat, bold, yellow highlight | Default caption look (each clone can change it in the Cut tab) |
| `copywriter.persona_file` | none | Path to a markdown file describing your house copy voice |

Save, then restart GenCenter (Ctrl-C, `npm start`). The config is read on each task, but restarting clears any old error.

**Check:** `npm run doctor` passes with no ✕.

## 9. Keep it running

To run GenCenter in the background, start it at login and restart it if it stops:

```bash
bash scripts/service.sh install     # status | restart | logs | uninstall
```

This installs a LaunchAgent (`~/Library/LaunchAgents/com.gencenter.server.plist`), which logs to `data/logs/server.log`. It copies your terminal's PATH, so if you install a tool later, run `install` again.

On a Mac mini that stays on: System Settings → Energy → turn on **Prevent automatic sleeping when the display is off**. Without that, a clone pauses when the Mac sleeps.

**Check:** close the terminal, open http://localhost:5180, and it loads.

## 10. Open it to your other devices (optional)

By default only the Mac itself can reach GenCenter. To use it from a laptop on the same network:

1. In `.env` set `HOST=0.0.0.0`, then `bash scripts/service.sh restart`.
2. On the other device open `http://<mac-name>.local:5180`. The Mac's name is in System Settings → General → Sharing.

There is no login. Anyone who can reach that address can spend your credits, so do this only on a network you trust. For access from outside your home, put it behind something that adds a login (Tailscale, Cloudflare Tunnel + Access) rather than opening a port on your router.

---

## Using the Ad Cloner well

- **Pick a narrated reference.** The method clones voiceover-led ads: a narrator over shots, or someone talking to camera. Music-only ads and ads with only on-screen text have no beats to map.
- **Approve in order.** Script → Elements → Voiceover → Storyboard → Cut. Each step is cheap compared with the next, and nothing expensive renders until you approve the cheaper step before it. Frames cost about 8 credits each. Clips cost about 6 credits per second and make up most of the spend.
- **To change the script**, edit `data/cloner/projects/<id>/script.md` (keep the headings), then press Approve script.
- **Review before you trust a cut.** In the Cut tab, "Have the AI watch every shot" flags talking mouths, wrong packs and drawn text. "Fix flagged shots" redoes those shots.
- **The method's rules** (why the pacing is mirrored, why nobody talks under a narrator, why a model never draws text): `cloner/references/principles.md`.

## Updating

```bash
git pull
npm install && npm run build
bash scripts/service.sh restart     # or restart npm start
```

Your data, keys, config and library are git-ignored, so a pull never touches them.

## Backing up

Everything that's yours is in three places: `data/` (library, media, clone projects), `library/` (products and cast) and `.env` + `cloner/config/cloner.json` (settings). Copy those folders and files.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Can't reach the GenCenter server" | It isn't running: `npm start` or `bash scripts/service.sh status` |
| Credits show `– cr` | The kie key is missing or wrong: Status panel, then `.env` |
| A generation fails with "call frequency too high" | kie.ai rate limit: run fewer at once |
| New clone fails at "fetch" | The link couldn't be downloaded. Download the video yourself and upload the file. For Meta Ad Library links, install playwright (re-run setup) |
| Clone fails at "describe" or "script" | Claude Code isn't signed in (`claude`), or the `claude -p` call timed out. The task's log is in `data/cloner-logs/` |
| Captions render in a fallback font | `fonts/` is empty: re-run `scripts/setup.sh` |
| "Captions can't be burned in" | ffmpeg was built without libass: `brew reinstall ffmpeg` |
| Anything else | `npm run doctor`, then the task's log in `data/cloner-logs/<task id>.log` and the server log |
