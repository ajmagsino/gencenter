# Task: QC a cloned video ad, shot by shot, before a human sees it

{{talk_rule}}

`shots.json` lists every shot as it plays in the cut: id, start/end seconds, "line" (the voiceover words over it), "shows" (what the shot is meant to show), "director_notes" (the creative director's own direction: it overrides "shows", so never flag a shot for doing what the director asked, and keep it in any fix note), "frames" (3 stills at 20%, 50% and 85% of the part that plays) and short_by (seconds the clip is too short and freezes). `product.md` describes our product and its label.

Look at every frame. For each shot check:
- talking: a mouth moving or open as if speaking when it shouldn't be
- product: our product garbled, morphing, wrong, or a different product
- body: extra or missing fingers, limbs through objects, melting faces, impossible physics, a hand with no job
- mismatch: the picture contradicts or doesn't illustrate the line
- text: stray letters, numbers or captions drawn in the picture
- freeze: short_by > 0.3, or the motion visibly stops
For each problem choose a fix: {"kind":"clip","note":"motion instruction to re-animate from the same start frame"} when the start frame is good but the motion is wrong (talking, morphing, freezing); {"kind":"frame","note":"what to change in the start frame"} when the start frame itself is wrong; {"kind":"none"} for minor issues that can ship.

Write `review.json`: [{"shot":"S01","ok":true,"issues":[{"type":"talking|product|body|mismatch|text|freeze|other","detail":"..."}],"fix":{"kind":"none"}}, ...] covering every shot in shots.json.
