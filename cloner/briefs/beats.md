# Task: map the structure of a reference video ad

The ad will be cloned for another product. Inputs in this folder:
- `ref_transcript.json`: the voiceover as timed segments (seconds), and `ref_words.json` (every word with its time).
- `shots.json`: every shot with start/end seconds and a description of what is on screen.

1. Split the ad into BEATS: consecutive sections that each do one persuasive job (hook, symptom/pain, agitation, mechanism, timeline step, proof, social proof, product, offer, scarcity, CTA ...). Follow the voiceover's own turns; a beat is usually 5-15 seconds. The first beat is the HOOK: the opening line(s) up to the point the viewer is committed.

Write `beats.json`: a JSON array, in order, each
{"id":"B01","role":"hook","start":0.0,"end":0.0,"shots":["S01"],"ref_vo":"exact voiceover text of this beat","words":0,"job":"one sentence: what this beat makes the viewer think or feel","visual_pattern":"one sentence: what the shots in this beat show, as a pattern"}

Rules: ids B01, B02 ... in order; beats are contiguous and cover 0 to the last shot's end; every shot belongs to exactly one beat (the beat in which it starts), and listing the beats' shots in order gives every shot id once, in order; words = word count of ref_vo.

2. Write `meta.json`:
{"brand":"the advertiser's brand as said or shown (or 'Reference')","product":"what they sell, a few words","narrator_gender":"male|female","narrator_age":"20s|30s|40s|50s|60s+","on_screen_speaker":false,"title":"short name for this ad, e.g. '4-week timeline'"}
narrator_gender/age describe the VOICEOVER voice. on_screen_speaker is true only when a person on camera speaks the voiceover in sync (a talking head), not when an off-screen narrator talks over footage.

Write only `beats.json` and `meta.json`.
