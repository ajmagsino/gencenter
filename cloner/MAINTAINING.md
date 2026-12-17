# Maintaining the Ad Cloner engine

## Adding a lesson

When a run teaches you a rule that would hold for any brand:
- Leave out product names, ad ids, people and exact spend.
- Keep the *incident* in one line (it's what makes the rule stick) and add it to `references/lessons.md`.
- If it's performance evidence, update `references/field-evidence.md`.

## Before every push

```bash
cp .privacy-terms.example .privacy-terms   # once per machine, then list your real names in it
scripts/privacy_check.sh                    # must end with PASS
```

It greps for your private terms (from the git-ignored `.privacy-terms`), for emails and home-directory paths (add your ticket-id format to `.privacy-terms`), and runs `gitleaks` over the working tree and every commit.

## Before every change to the code

Run the zero-spend example end to end (`examples/README.md`). It exercises every stage in minutes; a change that breaks it doesn't ship.

## Never commit

Real reference ads, real product photos, cast photos, API keys or `config/cloner.json`. The example reference is synthetic on purpose. If one slips into a commit, deleting it in a new commit leaves it in history: rewrite history (`git filter-repo`) before pushing.

## Acceptance test (run after meaningful changes)

Give a fresh agent with no memory only this repo, **without the worked example and without `examples/test-brief.md`**, set up as that file describes. Grade it on the file's rubric and add a line to its run log. Every failure points at a doc gap: fix the doc, not the agent.
