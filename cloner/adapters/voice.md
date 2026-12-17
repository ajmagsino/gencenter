# Adapter: voice

| Job | Options (config) | Notes |
|---|---|---|
| Text-to-speech | `voice.tts: elevenlabs` (key in `ELEVENLABS_API_KEY`, `voice.elevenlabs.model_id` + `settings`) or `command` (`voice.command.command` with `{text}` `{voice}` `{out}`) | `voice.voices.{male,female}`: `[{"name","id"}]`, picked by the narrator gender the beats step detected |
| Exact word times of our read | `voice.align: elevenlabs` (forced alignment, exact) or `whisper` (approximate: transcribe, then lay the script's words on the times) | Cuts and captions sit on these times. Transcriber times drift up to 2 s: prefer forced alignment |
| Transcript of the reference | `voice.stt: elevenlabs` (word-timed speech-to-text) or `whisper` | whisper needs `voice.whisper.bin` + `model` (a ggml file) |

`voice.speeds` (e.g. `["1.0","1.2"]`) adds pitch-safe atempo versions of every take. Ad narrators often read 180+ words per minute; most TTS voices read 140-160, so the faster take is often the one that matches the reference's length.

Check a voice id works before a run: dead or disabled voices in a shared pool are common.
