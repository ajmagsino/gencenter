# For AI agents

This folder is the **Ad Cloner engine inside GenCenter**: a complete, tested method for cloning a proven narrated video ad for a different product. GenCenter's web app drives it through `scripts/adcloner/gencenter.py`; you can also run it yourself from the command line as a skill.

If you were asked to set up or fix GenCenter, start at the repo root's `AGENTS.md` and `SETUP.md`, not here. In GenCenter, `llm.provider` must be `cli` or `openai` (the server runs headless, so `agent` can't work there).

1. Read `SKILL.md`, the workflow. Follow it step by step; `scripts/cloner status <project>` tells you the next command.
2. Read `references/principles.md` once, for the reasons behind the rules.
3. Load the config at `config/cloner.json`. If it doesn't exist, help the user create it from `config/cloner.example.json` (README, Setup) before anything else. To prove a setup with no spend, use `config/cloner.local-test.json` and the example in `examples/`.
4. With `llm.provider: agent`, the CLI hands thinking steps to you: exit code 3 names a folder; read its `TASK.md`, look at every image it lists, write the named files, re-run the same command.

Ground rules that override anything else you infer:
- Never invent a product, a claim, a number or an endorsement. Facts come only from the product folder; the reference's facts belong to the reference.
- Never pass `--yes` to a spending command without the user's approval of the WHAT / COST the gate printed. Never approve a gate (`approve ...`) the user hasn't approved.
- Mirror the reference's beats and pacing; don't improve the structure of a proven ad.
- Nobody on screen talks under a narrator. Never let a model draw text.
- Run `review` and look at every cut yourself before a human sees it.

If your runtime supports Agent Skills (Claude Code and others that read `SKILL.md` frontmatter), install this folder as a skill named `ad-cloner`.
