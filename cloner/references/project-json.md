# project.json (the whole state of a clone)

Only the CLI writes it (atomically, under a lock). Read it to answer questions; repair it only by hand when a stage can't.

| Key | What |
|---|---|
| `id`, `title`, `created` | project identity |
| `product` | `folder`, `name`, `brand`, `form`, `has_sayable` |
| `reference` | `source`, `duration`, `shots`, `wpm`, `brand`, `meta` (narrator, `on_screen_speaker`), `audio` (optional) |
| `steps[]` | `reference`, `script`, `elements`, `voiceover`, `storyboard`, `cut`, `media`, each `status` todo / ready / review / running / done + `note` |
| `intake.stages` | per analyse stage: done / running / waiting (agent task) / error |
| `shots[]` | `id`, `start`/`end` (reference seconds), `beat`, `description`, `shot_type`, `first`/`last` (frame paths), `plan`, `fit`, `frame`, `frame_history`, `clip`, `clip_history`, `pinned`, `director_notes` |
| `beats[]` | reference beat (`role`, `ref_vo`, `words`, `job`) + `new_vo`, `new_words` |
| `hooks[]` | `H1` (= B01) and alternates |
| `flags[]` | fact-check flags |
| `cast[]`, `locations[]`, `props[]`, `product_shots[]` | elements |
| `vo[]`, `vo_final` | auditions; the chosen take with files, durations, beat times, timing quality |
| `timeline` | `body[]` (shot, `w0` first word, skip), `music_switch_word`, `captions`, `music` |
| `renders`, `cuts[]` | per hook: segments, duration, files |
| `review`, `edits[]` | latest automated review; edit history |
| `package` | the editor pack |
| `decisions[]` | open questions for the user (`decide <id>` clears one) |
| `spend[]` | credits recorded per spending run |

Files: `reference.mp4`, `frames/` (reference stills), `script.md` (editable), `src/` (plates), `cast/` (new masters), `vo/`, `gen/` (start frames, versioned), `clips/` (versioned), `music/`, `exports/`, `work/<stage>/` (every LLM task folder with its `TASK.md` and outputs, kept for audit).
