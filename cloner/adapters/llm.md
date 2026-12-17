# Adapter: the LLM

Every thinking step is a **file task**: a folder of input files + a brief (`briefs/<name>.md`) → named output files. Steps: describe (vision), beats, script, check, elements, prompts, retime, review (vision), edit, audio (optional, audio). Choose how they run with `llm.provider`.

## `agent` (default, no key)
The agent running the skill is the LLM. The CLI writes `TASK.md` into the task folder and exits with code 3:
```
AGENT TASK (describe)
  folder: .../work/intake/describe/batch_01
  read:   .../TASK.md
  write:  shots_out.json
  then:   re-run the same command. It resumes here.
```
Read the brief, open every listed file (look at every image: the descriptions downstream depend on it), write the output, re-run. Works with any agent that can read images and write files.

## `cli` (a headless agent CLI)
`llm.cli.command` is the argument list; `{prompt}` (full brief text), `{prompt_file}` (path to TASK.md) and `{workdir}` are filled in, and it runs with the task folder as its working directory. The CLI must be able to read images and write files there.
Known-good (dated):

| Tool | Command (as config list) | Notes |
|---|---|---|
| Claude Code (tested end to end) | `["claude","-p","{prompt}","--model","<model>","--tools","Read,Write","--permission-mode","acceptEdits","--strict-mcp-config","--setting-sources","","--no-session-persistence","--output-format","json"]` | For unattended machines authenticate with a long-lived token in the environment (`claude setup-token`), not an interactive keychain login: that fails over ssh and from schedulers. |
| Other agent CLIs | the CLI's non-interactive mode with file read/write allowed, cwd = task folder | Untested here: run `examples/` first |

`llm.cli.env` adds environment variables (values may reference `$VARS`).

## `openai` (any OpenAI-compatible chat endpoint)
`llm.openai`: `base_url`, `model`, `api_key_env`, `max_images`, `timeout`, `extra_body`. Text inputs are inlined, images sent as data URLs, audio as `input_audio`; the model answers with `=== FILE: name === ... === END FILE ===` blocks that are written for it. Set `llm.vision_batch: 10`: one answer covering dozens of shots drifts ids. Works with any provider exposing the OpenAI chat format (OpenAI, Google's OpenAI-compatible endpoint, OpenRouter, Anthropic's compatibility endpoint, local servers). **Implemented but not yet run end to end in this repo:** prove it on `examples/` first.

## Choosing
- Vision is required (describe, review). Test one image first: some proxies accept image requests and fail on every image block.
- Script quality depends on the model more than any other step; use your best writer there. You can run with `agent` for writing and still automate the rest by switching config between stages (the project state doesn't care which provider wrote a file).
- A persona (`copywriter.persona_file`, a markdown file describing a copywriter's method and voice) is appended to the script brief.
