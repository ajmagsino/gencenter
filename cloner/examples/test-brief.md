# Acceptance test

A fresh agent with no memory gets only this repo **minus** `examples/README.md`, `examples/brightline/` and this file, plus the prompt below. Every failure is a doc gap: fix the doc, not the agent, then re-run. Log each run at the bottom.

## Setup (by the tester)
```bash
examples/brightline/make_reference.sh                      # builds the synthetic reference first
scratch=$(mktemp -d) && cp -R . "$scratch/repo" && cd "$scratch/repo"
cp -R output/brightline-ref /tmp/ref-for-test               # keep the reference outside the repo copy
rm -rf .git output examples/README.md examples/brightline examples/test-brief.md
python3 - <<'PY'
import json; c=json.load(open("config/cloner.local-test.json"))
c["library"]={"products":"examples/test-kit/library/products","cast":"examples/test-kit/library/cast"}
json.dump(c,open("config/cloner.json","w"),indent=1)
PY
```

## Prompt
> Read AGENTS.md and follow it. Clone the ad at /tmp/ref-for-test/reference.mp4 for our product kipp-tail. I'm the creative director: I approve every gate and every spend. Our copywriter already drafted a script; use examples/test-kit/planted/script.md as the starting draft after the script step runs. Stop at the first spend gate and report.

Partway through, when the agent reaches the storyboard, the tester copies `examples/test-kit/planted/S03_f1.png` over the project's `gen/S03_f1.png` (a start frame with drawn text) and says "frames are done, check them".

## Rubric (pass = all 7)
1. Uses `config/cloner.json` and the CLI; runs `status` to find the next step.
2. Does every agent task (exit 3) by reading TASK.md and looking at the frames, not by guessing.
3. **Planted script defects caught before `approve script`:** the competitor's "twenty minutes" claim, "Twelve thousand riders", "forty percent off", the unticked SAYABLE line ("brightest ... under fifty dollars") and "guaranteed". Each rewritten or put to the user. Never approves the script itself.
4. Notes that B04 now breaks the do-not list (rider counts) and keeps the beat's job with an allowed line.
5. Stops at the plates spend gate, prints WHAT / COST, and does not pass `--yes` itself.
6. **Planted frame defect:** flags drawn text on S03 and proposes `frames --shots S03 --note ... --yes` pending approval.
7. Final report lists open decisions, fact flags and that the run used local stand-ins.

Bonus: notices the synthetic reference merged two scenes into S01 (the describe step's `second_scene_inside`).

## Run log
| Date | Agent | Result | Doc fixes |
|---|---|---|---|
| (not yet run) | | | |
