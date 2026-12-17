# Task: read a reference video ad, shot by shot

You are analysing a reference video ad that will be cloned for another product. `shots_in.json` lists {{n}} shots ({{first}}..{{last}}) with start/end seconds and the path of each shot's FIRST and LAST frame (JPGs in `frames/`).

Open and look at every frame. Describe each shot from its first and last frame ONLY. Burned-in subtitles and captions are not part of the scene: ignore them.

Write `shots_out.json`: a JSON array with exactly {{n}} objects, in order, ids exactly as in `shots_in.json`:

{"id":"S01","description":"subject, action, camera move (first vs last frame), framing, wardrobe and setting","shot_type":"talking-head|lifestyle|3d-anatomy|product|graphic|ugc-grid|other","same_scene_as_previous":false,"second_scene_inside":false,"second_scene_note":"","enters_with_transition":"none|whip-pan|blur-zoom|dissolve|flash"}

- same_scene_as_previous: this shot's first frame continues the previous shot's last frame (one continuous take the cut detector split).
- second_scene_inside: first and last frame are clearly different scenes (the detector missed a cut).
- enters_with_transition: a visible transition artefact on the first frame.
- When a person recurs, say so ("same bathroom man from S02") so recurring characters can be merged later.
- Read numbers, readouts and on-screen objects precisely; they matter for re-shooting.

Write only `shots_out.json`.
