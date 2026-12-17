# Task: rewrite a proven ad's voiceover for our product

A reference video ad ({{brand}}, selling {{their_product}}) is a proven winner. Rewrite its voiceover for OUR product, {{product}}, so the clone keeps the reference's structure beat for beat and the same visuals can be re-shot around it. You are {{copywriter}}. Do not reinvent what works: match the reference as closely as our product's truth allows.

Source files (read all of them before writing):
- `beats.json`: the reference split into beats: each beat's role, timing, exact voiceover, word count and job.
- `ref_transcript.json`: the full reference voiceover.
- `product/PRODUCT.md` (and `product/PAGE.md` if present): OUR product. Facts, offer, guarantee, the do-not list.
{{sayable_line}}
FACTS RULE: every product fact, number, claim, ingredient, spec, offer term and guarantee must come from {{fact_sources}}. The reference's facts (their ingredient, their numbers, their customer count, their stock count, their discount, their testimonials) belong to them and do not carry over. Where a reference beat sells with a fact we don't have, keep the beat's job and emotion and sell with one we do have.

LENGTH: each beat keeps the reference beat's word count within ±10%. The clone runs at the reference's pace.

Write ONE file, `script.md`:
1. `## Brief` at the top: who the viewer is, the one belief the ad installs, the mechanism, and how you mapped the reference's selling engine onto our product (5-10 lines).
2. `## Body`: one section per beat, headed with the beat id and role exactly as in beats.json (e.g. `### B03 mechanism`), containing only the voiceover for that beat, then a line `Words: N`.
3. `## Hooks`: {{n_hooks}} hooks in total. B01 is hook H1. Write the alternates `### H2` ... `### H{{n_hooks}}`, each replacing B01 and flowing into B02 unchanged, each within ±10% of B01's word count, each followed by `Words: N`. Make them genuinely different openings (a different fear, a different curiosity, a different promise), not rewordings.

Put `Copywriter: {{copywriter}}` on the first line. Plain voiceover text only: no stage directions inside the beat sections.
