# Field evidence (anonymised)

Tiers: PROVEN (repeated, measured) · PROMISING (worked once, measured) · PRIOR (craft knowledge, untested here) · WEAK · REJECTED (tried, failed) · NO DATA.
No product names, ad ids, spend or ROAS.

| Claim | Tier | Evidence |
|---|---|---|
| Per-shot first+last frames, batched, id-validated, give correct shot descriptions | PROMISING | 51/51 shots correct on a 115 s ad; every spot check correct on a 94-shot stylised 3D ad; zero retries |
| Whole-video analysis places content in the right shots | REJECTED | off by up to 2 shots |
| One call describing ~50 shots keeps ids straight | REJECTED | duplicated an id, drifted after it |
| A headless coding agent reading frame files describes shots as well as an API vision model | PROMISING | same 51/51 ids; richer descriptions incl. cross-shot character identity; better on transitions (4 cases), worse on two merge/split calls on animated grids |
| Forced alignment vs transcriber word times | PROVEN (measured) | transcriber median error 0.51 s, p90 1.11 s, max 1.90 s against forced alignment |
| Placing shots by beat duration × reference proportion | REJECTED | creative director: "a poorly edited video" |
| Shots matched to words by meaning, then rhythm, plus automated review | PROMISING | automated review flagged 15/50 shots incl. the talking-under-narrator shot; flags fell 15 → 12 → 10 across fix rounds |
| Facts-only script keeps the reference's selling power | WEAK | accurate but flatter; felt outcomes gone |
| `SAYABLE.md` outcome list restores it | PROMISING | felt beats returned; fact check down to 1 minor flag |
| Clip cost dominates a clone | PROVEN (measured) | clips ≈ 80% of credits on full runs (~1 min of queue per second of clip on the measured vendor) |
| Clones perform in market | NO DATA | first clones shipped to test; no read yet |
| Zero-spend pipeline run (local stand-ins, headless CLI as LLM) | PROVEN | every stage incl. review, edit, fix, nudge, restore, pin and the editor pack, on the example in `examples/` |
| FCPXML opens in Resolve with every clip in place | NO DATA | generated, not yet import-tested from this repo |
| `llm.provider: openai` | NO DATA | implemented; not yet run end to end |
