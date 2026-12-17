# Task: listen to the reference ad's soundtrack

`ref.mp3` is the reference ad's audio. If you cannot listen to audio, write `audio.json` as {"unavailable": true} and stop: do not guess from the transcript.

Otherwise describe what it sounds like, ignoring the words themselves:
{"summary":"one line","music":[{"start":0.0,"end":0.0,"description":"instrumentation and mood","genre":"","tempo":"slow|mid|fast","energy":"low|mid|high"}],"music_changes":[{"at":0.0,"what":""}],"sfx":[{"at":0.0,"what":""}],"voice":{"gender":"","age":"","delivery":"pace, tone, energy"},"mix":"how loud the music sits under the voice"}

Write `audio.json`.
