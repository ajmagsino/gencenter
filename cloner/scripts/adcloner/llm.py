"""The one LLM contract: a FILE TASK.

Every thinking step (read the shots, map the beats, write the script, plan elements, write
prompts, match shots to words, watch the cut, plan an edit) is the same shape:

    a work folder with input files  +  a brief (briefs/<name>.md)  ->  named output file(s)

That shape runs on any model, three ways (config llm.provider):

  agent   The agent running this skill does the task itself. The CLI writes TASK.md into the
          work folder, exits with code 3 and says which files to write. The agent writes them
          and re-runs the same command, which picks up where it stopped. No API key needed.
  cli     Any headless agent CLI that can read and write files in its working folder
          (llm.cli.command, a list with {prompt}, {prompt_file} and {workdir} placeholders).
  openai  Any OpenAI-compatible chat endpoint (OpenAI, Gemini, OpenRouter, Anthropic's
          compatibility endpoint, a local server ...). Text inputs and images are sent inline;
          the model answers with file blocks that are written for it.

Vision steps need a provider that can actually see images: check with one test image first
(some proxies accept the request and fail on any image block).
"""
from __future__ import annotations

import base64
import json
import os
import pathlib
import re
import time
import urllib.error
import urllib.request

from .core import BRIEFS, AgentTask, Stop, log, rpath, run

FILE_RE = re.compile(r"=== FILE: (.+?) ===\n(.*?)\n=== END FILE ===", re.S)


def render_brief(name: str, vars: dict) -> str:
    text = (BRIEFS / f"{name}.md").read_text()
    for k, v in vars.items():
        text = text.replace("{{" + k + "}}", str(v))
    left = re.findall(r"\{\{(\w+)\}\}", text)
    if left:
        raise RuntimeError(f"brief {name}: unfilled {left}")
    return text


def persona_block(cfg: dict) -> str:
    pf = cfg["copywriter"].get("persona_file")
    if not pf:
        return ""
    f = rpath(pf)
    if not f.exists():
        raise Stop(f"copywriter.persona_file not found: {f}")
    return (f"\n\n## Who you are writing as\n\nWrite as {cfg['copywriter'].get('name', 'this copywriter')}. "
            f"Their method and voice:\n\n{f.read_text()}\n")


def task(cfg: dict, work: pathlib.Path, brief: str, outputs: list, vars: dict | None = None, *,
         inputs: list | None = None, images: list | None = None, audio: pathlib.Path | None = None,
         persona: bool = False, retries: int = 2) -> None:
    """Run one file task. Returns when every output exists (resumable: existing outputs skip it).

    inputs: text files (relative to work) the openai provider inlines. cli/agent read them themselves.
    images: image files (relative to work) for vision steps.
    """
    work.mkdir(parents=True, exist_ok=True)
    if all((work / o).exists() for o in outputs):
        return
    prompt = render_brief(brief, vars or {}) + (persona_block(cfg) if persona else "")
    (work / "TASK.md").write_text(prompt + f"\n\n---\nWrite these files in this folder: {', '.join(outputs)}\n")
    prov = cfg["llm"].get("provider", "agent")
    if prov == "agent":
        raise AgentTask(f"AGENT TASK ({brief})\n  folder: {work}\n  read:   {work / 'TASK.md'} (it lists the input files)\n"
                        f"  write:  {', '.join(outputs)}\n  then:   re-run the same command. It resumes here.")
    last = ""
    for attempt in range(retries + 1):
        try:
            if prov == "cli":
                last = _cli(cfg, work, prompt)
            elif prov == "openai":
                last = _openai(cfg, work, prompt, outputs, inputs or [], images or [], audio)
            else:
                raise Stop(f"llm.provider must be agent, cli or openai (got {prov})")
        except Stop:
            raise
        except Exception as e:  # transient: retry with backoff
            last = str(e)
            log(f"{brief}: attempt {attempt + 1} failed: {last[:200]}")
        if all((work / o).exists() for o in outputs):
            return
        time.sleep(5 * (attempt + 1))
    missing = [o for o in outputs if not (work / o).exists()]
    raise RuntimeError(f"LLM step '{brief}' did not write {', '.join(missing)}. Last output: {last[-400:]}")


def _cli(cfg: dict, work: pathlib.Path, prompt: str) -> str:
    c = cfg["llm"]["cli"]
    tmpl = c.get("command") or []
    if not tmpl:
        raise Stop("llm.cli.command is empty (see adapters/llm.md for working command lines)")
    pf = work / "TASK.md"
    cmd = [str(x).replace("{prompt}", prompt).replace("{prompt_file}", str(pf)).replace("{workdir}", str(work)) for x in tmpl]
    env = dict(os.environ)
    for k, v in (c.get("env") or {}).items():
        env[k] = os.path.expandvars(str(v))
    out = run(cmd, timeout=int(c.get("timeout", 2400)), env=env, cwd=work)
    (work / "llm_run.log").write_text(out[-20000:])
    return out


def _openai(cfg: dict, work: pathlib.Path, prompt: str, outputs: list, inputs: list, images: list,
            audio: pathlib.Path | None) -> str:
    o = cfg["llm"]["openai"]
    key = os.environ.get(o.get("api_key_env", "OPENAI_API_KEY"), "")
    if not key:
        raise Stop(f"Set {o.get('api_key_env', 'OPENAI_API_KEY')} for llm.provider=openai")
    content: list = [{"type": "text", "text": prompt + "\n\n# Input files\n"}]
    for name in inputs:
        f = work / name
        if f.exists():
            content.append({"type": "text", "text": f"\n--- {name} ---\n{f.read_text()[:400000]}"})
    max_img = int(o.get("max_images", 60))
    for name in images[:max_img]:
        f = work / name
        mime = "image/png" if f.suffix.lower() == ".png" else "image/jpeg"
        content.append({"type": "text", "text": f"\nImage file: {name}"})
        content.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64," + base64.b64encode(f.read_bytes()).decode()}})
    if len(images) > max_img:
        raise Stop(f"{len(images)} images exceed llm.openai.max_images ({max_img}); lower llm.vision_batch")
    if audio:
        content.append({"type": "input_audio", "input_audio": {"data": base64.b64encode(audio.read_bytes()).decode(), "format": "mp3"}})
    content.append({"type": "text", "text": (
        "\n\n# How to answer\nYou cannot write files yourself. Return every output file as a block, exactly:\n"
        "=== FILE: <name> ===\n<full file content>\n=== END FILE ===\n"
        f"The files to return: {', '.join(outputs)}. No markdown fences inside a block.")})
    body = {"model": o["model"], "messages": [{"role": "user", "content": content}]}
    body.update(o.get("extra_body") or {})
    url = o.get("base_url", "https://api.openai.com/v1").rstrip("/") + "/chat/completions"
    raw = ""
    for attempt in range(5):  # 5xx and 429 are routine on busy endpoints: back off
        try:
            req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                         headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=int(o.get("timeout", 900))) as r:
                raw = r.read().decode()
            break
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < 4:
                time.sleep(4 * 2 ** attempt)
                continue
            raise RuntimeError(f"HTTP {e.code}: {e.read().decode()[:400]}")
    msg = json.loads(raw)["choices"][0]["message"]["content"]
    if isinstance(msg, list):
        msg = "".join(x.get("text", "") for x in msg)
    (work / "llm_reply.txt").write_text(msg)
    for name, text in FILE_RE.findall(msg):
        name = pathlib.Path(name.strip()).name
        text = re.sub(r"^```\w*\n|\n```\s*$", "", text.strip())
        (work / name).write_text(text + "\n")
    if len(outputs) == 1 and not (work / outputs[0]).exists():  # a bare answer for a single-file task
        text = re.sub(r"^```\w*\n|\n```\s*$", "", msg.strip())
        if text:
            (work / outputs[0]).write_text(text + "\n")
    return msg


def read_json(path: pathlib.Path):
    """Model-written JSON, tolerant of a stray fence or preamble."""
    t = path.read_text().strip()
    t = re.sub(r"^```\w*\n|\n```\s*$", "", t)
    try:
        return json.loads(t)
    except json.JSONDecodeError:
        m = re.search(r"(\{.*\}|\[.*\])", t, re.S)
        if not m:
            raise
        return json.loads(m.group(1))
