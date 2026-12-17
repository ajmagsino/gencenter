# Adapter: image, video and music generation

Each kind is a command template in `generation.<kind>.command` (`image` start frames, `plate` locations/props, `character` new cast masters, `video` clips, `music` beds). The command must write the file at `{out}` (or `{out stem}_1.ext`, the first of several takes) and may end its stdout with a JSON line `{"credits": N}` for the spend record.

| Placeholder | Filled with |
|---|---|
| `{prompt}` `{out}` `{aspect}` `{width}` `{height}` | every kind |
| `{refs}` | image kinds: expands to `<ref_flag> <file>` per reference (cast master, pack, location plate, ≤2 props; `max_refs`) |
| `{image}` `{duration}` | video: the start frame; whole seconds clamped to `min_seconds`..`max_seconds` |
| `{style}` `{seconds}` `{title}` | music |

What each step needs from a model:
- **Start frames:** multi-reference image model that keeps a person's identity and a pack's label from reference images. 9:16 native.
- **Clips:** image-to-video from a start frame, 3-15 s, audio off (the voiceover and beds are the only audio). A shot shorter than the model's minimum renders at the minimum and is trimmed in the cut; a shot longer than the slot holds its last frame.
- **Music:** instrumental from a style description, 30-360 s.

## Known-good setups (dated)
| Kind | Setup | Cost seen |
|---|---|---|
| image | kie.ai `nano-banana-2` 1K via `adapters/kie/kie_image.sh --model nb2` | ~8 cr/frame |
| plate | kie.ai `gpt-image-2.5` via `--model gpt25` | ~6 cr |
| video | kie.ai Kling v3 turbo 720p via `adapters/kie/kie_video.sh --model kling` | ~6 cr per clip-second; ~9 min queue per clip |
| music | kie.ai Suno via `adapters/kie/kie_music.sh --instrumental` | ~10 cr per bed (2 takes) |
| any | `adapters/local/local_gen.py` | 0 (placeholders for testing only) |

kie.ai scripts read `KIE_API_KEY` from the environment; `adapters/kie/kie-api.md` documents the API's traps. Any other vendor: write a script with the same flags.

## Limits that bite
- Keep parallel jobs low (`generation.parallel` 3, `clip_parallel` 6): vendors rate-limit around 20 concurrent jobs per key.
- Re-encode downloaded images (vendors return WEBP named `.png`); the CLI does this. Clips are decode-checked before they count.
- Set `spend.unit_costs` to your vendor's prices so the gate's estimate means something.
