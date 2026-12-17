# Task: plan the elements for the clone

Elements are the reusable things every new frame is built from: characters, locations, props, and the product. Read in this folder:
- `shots.json`: every reference shot (id, start, end, description, shot_type, flags).
- `beats.json`: the reference beats and which shots each holds.
- `script.md`: OUR new voiceover, beat by beat (same beat ids). The clone keeps the reference's shots and pacing, re-shot for our product, unless a shot no longer fits our new line.
- `roster.md`: the cast we may use, and the casting rules.
- `product.md`: our product. Every appearance of the reference's product becomes OUR product (its packaging, colour, form and label as described there).

Rules:
1. A person with a visible face in one or more shots is a CHARACTER. Merge recurring appearances of the same reference person into one character. Hands-only shots are not characters: describe the hands in the shot's "hands" field.
2. Cast each character from roster.md, following its rules. Match age band, gender and role as closely as possible. Reuse one cast member for several reference people only when they never share a shot and it won't read as the same person doing contradictory things. Children and background people in group shots are characters too. If casting NEW, write "look": age, ethnicity, build, hair, face, wardrobe, specific enough to render the same person every time.
3. LOCATIONS: each distinct place. Merge shots that share a place. For 3D/graphic shots the "location" is the render style + environment.
4. PROPS: objects that matter to the story or recur, not furniture. Mark at most 3 "render": true (the ones that carry the story and must look the same every time).
5. VISUAL FIT: for each shot, compare what it shows with OUR line over it. A shot DOESN'T FIT if it contradicts or isn't supported by our line (their product's form, their numbers on a screen, a claim we don't make). Propose a replacement that keeps the shot's length, framing and job. Unless the reference has an on-screen speaker, nobody on screen speaks: the voiceover is a narrator.

Write `elements.json`:
{
 "characters":[{"id":"CH01","ref_description":"","ref_shots":["S02"],"cast":"<code from roster.md, or NEW>","needs_lock":false,"why":"","wardrobe":"","look":"(NEW only)"}],
 "locations":[{"id":"LOC01","name":"","description":"detailed enough to generate a reference still: style, light, time of day, key furniture and colours","ref_shots":[]}],
 "props":[{"id":"PR01","name":"","description":"","ref_shots":[],"render":false}],
 "product_shots":[{"shot":"S46","what_changes":"their product -> ours ..."}],
 "visual_fit":[{"beat":"B08","shot":"S27","verdict":"fits|doesnt_fit","why":"","replacement":""}],
 "shot_plan":[{"shot":"S01","characters":["CH01"],"location":"LOC01","props":[],"product":false,"hands":"","change":"keep|recast|replace","note":""}]
}
shot_plan lists every shot once, in order.
