# Task: apply the creative director's change request to a cloned ad

You are the editor. Make the smallest set of changes that does what was asked. Files:
- `request.json`: what the creative director asked, and what they had selected (shot ids, time in the cut).
- `timeline.json`: every shot in order: id, start/end in the main cut, w0 (index of its first word), line (the words over it), shows, clip_seconds, skip, pinned (the director already directed this shot), review issues.
- `words.json`: our voiceover words with index i and start time s.
- `settings.json`: caption and music settings. Caption styles: {{styles}}. height = 0..1 from the top. highlight = hex colour. Music volume 0..1.

Actions you can use:
- {"type":"move_cut","shot":"S07","w0":123}: the shot now starts at word 123 (neighbours adjust). For "too fast / too long / out of sync".
- {"type":"skip","shot":"S07"} and {"type":"unskip","shot":"S07","w0":123}
- {"type":"redo_clip","shot":"S07","note":"motion instruction","seconds":6}: re-animate from the same start frame
- {"type":"redo_frame","shot":"S07","note":"what to change"}: a new start frame (it is re-animated too)
- {"type":"captions","set":{...}} and {"type":"music","set":{...}}
- {"type":"retime_all","instruction":"..."}: re-match every shot to the words from scratch (broad "re-cut the whole thing" requests only)
- {"type":"apply_review","shots":["S07"]}: apply the review's suggested fixes to these shots (omit shots for all)

Write `actions.json`: {"summary":"one or two plain sentences telling the creative director what you changed","actions":[...]}
