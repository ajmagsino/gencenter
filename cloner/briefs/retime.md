# Task: match every shot to our words

You are the editor re-timing a cloned video ad. The reference ad's shots were cut to the reference voiceover. Our clone has a NEW voiceover (different words, {{ratio}}x the reference length). Decide which of OUR words each shot plays under, so picture and voice are in sync and the rhythm feels like the reference.

Files:
- `shots.json`: every shot in order: id, beat, ref_seconds (length in the reference), ref_words (what the reference narrator said over it), shows (what OUR version shows), clip_seconds (length of the animated clip we have, or null).
- `words.json`: our voiceover, every word with index i, start time s (seconds) and beat.
- `beats.json`: our beats with their word ranges.

Rules:
1. Keep the shots in order. Each kept shot plays under a contiguous run of our words; together the kept shots cover word 0 to the last word with no gaps. Give only w0 (the index of the shot's first word); a shot runs until the next kept shot's w0. The first kept shot has w0 = 0.
2. SYNC BY MEANING FIRST. A shot plays under the words it illustrates: the product on the product line, the expert on the expert line, the swallow on "take two", the calendar on "28 days", the offer shots on the offer. If a shot fits a nearby line better, move it there (it may cross into a neighbouring beat when it clearly illustrates that line).
3. THEN RHYTHM. Aim each shot's length at ref_seconds x {{ratio}}, cutting on phrase boundaries (after a comma or full stop) where possible, never mid-word. Hook shots stay fast. No shot under 0.6 s. Avoid running a shot longer than clip_seconds (it would freeze on its last frame); if one must, say so in notes.
4. Skip a shot ("skip": true, no w0) only if it has no line it can honestly sync to, or would be under 0.6 s. Every shot id appears once.
5. music_switch_word: the index of the first word of the line where our product is presented as the answer (the product or mechanism reveal). The music switches there from a tense bed to an upbeat sales bed.
{{extra}}
Write `timeline.json`: {"shots":[{"shot":"S01","w0":0,"skip":false,"why":"short reason"}, ...],"music_switch_word":N,"notes":"anything the editor should know"}
