# Task: write start-frame and motion prompts for each shot

You are writing image-generation prompts for the START FRAME of each shot of a video ad being cloned, plus a short motion prompt to animate it. Files:
- `shots.json`: the shots. Each has the reference description, its plan (characters, location, props, product, hands, change, note), a "replacement" to use INSTEAD of the reference content when the shot no longer fits our script, "director_notes" that must be honoured, and "seconds" (how long it runs).
- `characters.json`: character id -> cast code, name, wardrobe (and "look" for new characters). `cast/<CODE>.md`, when present, is that person's locked identity sheet.
- `locations.json`, `props.json`: what each looks like.
- `product.md`: our product and its label spec.
- `beats.json`: our voiceover per beat, so the frame matches what is being said.

For EVERY shot write:
- image_prompt (60-140 words): the first frame. Vertical {{aspect}}. Match the reference's look and framing: live action = a realistic phone-camera photo, natural light, slightly imperfect framing, the same camera distance as the reference; 3D/graphic = the render style described. Name who is in frame by first name and wardrobe, and say they match the attached reference photo of that person. If our product is in the shot, say "the product from the attached product reference, label exactly as in the reference" and keep it large enough to read. NEVER ask for text, captions, numbers, logos or interface words to be drawn: describe the geometry of a mark instead (the label comes from the reference image only). No people in 3D/graphic shots. Give every hand a job.
- motion_prompt (15-40 words): what moves during the shot, camera and action, for an image-to-video model. Small, natural, believable motion that can happen in the shot's seconds. {{talk_rule}}
- refs: {"cast":[codes in frame],"location":"LOC01 or null","props":[at most 2 prop ids],"product":true|false}

Write `prompts.json` as {"S01": {"image_prompt":"","motion_prompt":"","refs":{}}, ...} covering every shot id in shots.json.
