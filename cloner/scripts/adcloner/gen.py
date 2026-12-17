"""Generation adapters: images, clips, music. Each is a command template in the config.

A template is a list of arguments with placeholders. The command must write the file named
by {out} and may print a JSON line ending its stdout with {"credits": N} (used for the spend
record). Placeholders:

  {prompt} {out} {aspect} {width} {height}   all kinds
  {image} {duration}                         video (start frame, whole seconds)
  {style} {seconds} {title}                  music
  {refs}                                     image: expands to  <ref_flag> <file>  per reference

Ship-ready templates for kie.ai and zero-cost local test adapters are in config/cloner.example.json
and adapters/generation.md. Any vendor works if a script can turn these arguments into a file.
"""
from __future__ import annotations

import json
import pathlib
import time

from .core import Stop, log, rpath, run


def _expand(tmpl: list, vals: dict, refs: list | None, ref_flag: str) -> list:
    out = []
    for a in tmpl:
        a = str(a)
        if a == "{refs}":
            for r in refs or []:
                out += [ref_flag, str(r)] if ref_flag else [str(r)]
            continue
        for k, v in vals.items():
            a = a.replace("{" + k + "}", str(v))
        if a.startswith(("adapters/", "scripts/")):
            a = str(rpath(a))
        out.append(a)
    return out


def _credits(stdout: str) -> float:
    for line in reversed(stdout.strip().splitlines()):
        try:
            d = json.loads(line)
            if isinstance(d, dict):
                return float(d.get("credits") or 0)
        except (ValueError, TypeError):
            continue
    return 0.0


def generate(cfg: dict, kind: str, out: pathlib.Path, *, prompt: str, refs: list | None = None, image: pathlib.Path | None = None,
             duration: int | None = None, style: str = "", seconds: int = 0, title: str = "", tries: int = 2,
             timeout: int = 1800) -> float:
    """Run the configured command for kind = image | plate | character | video | music. Returns credits."""
    g = cfg["generation"].get(kind) or (cfg["generation"].get("image") if kind in ("plate", "character") else None)
    if not g or not g.get("command"):
        raise Stop(f"No generation.{kind}.command in the config (see adapters/generation.md)")
    f = cfg["format"]
    vals = {"prompt": prompt, "out": out, "aspect": f["aspect"], "width": f["width"], "height": f["height"],
            "image": image or "", "duration": duration or "", "style": style, "seconds": seconds, "title": title}
    refs = (refs or [])[: int(g.get("max_refs", 8))]
    cmd = _expand(g["command"], vals, refs, g.get("ref_flag", "--ref"))
    out.parent.mkdir(parents=True, exist_ok=True)
    last: Exception | None = None
    for attempt in range(tries):
        try:
            stdout = run(cmd, timeout=int(g.get("timeout", timeout)))
            if not out.exists():  # some vendors return several takes as name_1.ext, name_2.ext: keep the first
                takes = sorted(out.parent.glob(f"{out.stem}_[0-9]*{out.suffix}"))
                if takes:
                    takes[0].rename(out)
            if not out.exists() or out.stat().st_size < 1000:
                raise RuntimeError(f"{kind} command exited 0 but wrote no usable file at {out}")
            return _credits(stdout)
        except Exception as e:
            last = e
            log(f"{kind} {out.name}: attempt {attempt + 1} failed: {str(e)[:200]}")
            time.sleep(10 * (attempt + 1))
    raise RuntimeError(f"{out.name}: {last}")


def limits(cfg: dict, kind: str = "video") -> tuple:
    g = cfg["generation"].get(kind) or {}
    return int(g.get("min_seconds", 3)), int(g.get("max_seconds", 15))
