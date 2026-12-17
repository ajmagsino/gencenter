"""Shared plumbing: config, paths, subprocess, project.json state, steps, spend gate.

Standard library only (Python 3.9+). Everything the cloner knows about a clone lives in
<project>/project.json; only this package writes it, under a lock, atomically.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import threading

ROOT = pathlib.Path(__file__).resolve().parents[2]          # the repo / skill folder
BRIEFS = ROOT / "briefs"
_plock = threading.Lock()

STEPS = [("reference", "Reference"), ("script", "Script"), ("elements", "Elements"), ("voiceover", "Voiceover"),
         ("storyboard", "Storyboard"), ("cut", "Cut"), ("media", "Media")]


class Stop(Exception):
    """A clean stop the CLI reports without a traceback (missing input, gate not passed)."""
    code = 1


class NeedsConfirm(Stop):
    """A spending step ran without --yes. Carries the estimate."""
    code = 4


class AgentTask(Stop):
    """llm.provider = agent: the running agent must do this task itself, then re-run the command."""
    code = 3


def log(*a: object) -> None:
    print(dt.datetime.now().strftime("%H:%M:%S"), *a, file=sys.stderr, flush=True)


def now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


# ------------------------------------------------------------------ config

DEFAULTS: dict = {
    "projects_dir": "output/projects",
    "library": {"products": "library/products", "cast": "library/cast"},
    "format": {"width": 720, "height": 1280, "fps": 30, "aspect": "9:16"},
    "ffmpeg": "ffmpeg",
    "ffprobe": "ffprobe",
    "hooks": 4,
    "llm": {"provider": "agent", "cli": {"command": [], "timeout": 2400}, "openai": {}, "vision_batch": 0},
    "copywriter": {"name": "the copywriter", "persona_file": None},
    "cast": {"one_product_per_face": True},
    "generation": {"parallel": 3, "clip_parallel": 6},
    "voice": {"tts": "elevenlabs", "align": "elevenlabs", "stt": "elevenlabs", "speeds": ["1.0", "1.2"], "voices": {}},
    "music": {"volume": 0.15,
              "tension_style": "cinematic underscore, pulsing low strings, deep drums, building tension and urgency, dark, no vocals, instrumental",
              "sales_style": "upbeat modern e-commerce ad music, bright, confident, light claps and plucked synths, positive, no vocals, instrumental"},
    "captions": {"on": True, "style": "bold", "font": "Montserrat", "bold": True, "italic": False, "size": 58,
                 "height": 0.72, "highlight": "#FFD400", "words_per": 3, "fonts_dir": None},
    "spend": {"require_confirm": True, "currency": "credits",
              "unit_costs": {"image": 8, "plate": 6, "character": 8, "clip_per_second": 6, "music_bed": 10}},
}


def _merge(a: dict, b: dict) -> dict:
    out = dict(a)
    for k, v in b.items():
        out[k] = _merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def load_config(path: str | None = None) -> dict:
    p = pathlib.Path(path or os.environ.get("ADCLONER_CONFIG") or ROOT / "config" / "cloner.json")
    if not p.exists():
        raise Stop(f"No config at {p}. Copy config/cloner.example.json to config/cloner.json and fill it in "
                   "(see README.md, Setup).")
    user = json.loads(p.read_text())
    user.pop("_comment", None)
    cfg = _merge(DEFAULTS, user)
    cfg["_path"] = str(p)
    return cfg


def rpath(p: str | os.PathLike | None) -> pathlib.Path | None:
    """A config path: ~ expanded, relative paths taken from the skill folder."""
    if p is None:
        return None
    q = pathlib.Path(os.path.expanduser(str(p)))
    return q if q.is_absolute() else ROOT / q


# ------------------------------------------------------------------ subprocess + media helpers

def run(cmd: list, timeout: int = 1800, env: dict | None = None, cwd: str | os.PathLike | None = None) -> str:
    r = subprocess.run([str(c) for c in cmd], capture_output=True, text=True, timeout=timeout, env=env,
                       cwd=None if cwd is None else str(cwd))
    if r.returncode != 0:
        raise RuntimeError(f"{pathlib.Path(str(cmd[0])).name} failed: {(r.stderr or r.stdout).strip()[-800:]}")
    return r.stdout


class Media:
    def __init__(self, cfg: dict):
        self.ff = cfg["ffmpeg"]
        self.fp = cfg["ffprobe"]
        f = cfg["format"]
        self.W, self.H, self.FPS = int(f["width"]), int(f["height"]), int(f["fps"])

    def ffmpeg(self, *args, timeout: int = 900) -> str:
        return run([self.ff, "-loglevel", "error", "-y", *args], timeout=timeout)

    def probe(self, path: pathlib.Path) -> float:
        return float(run([self.fp, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path]).strip())

    def has_video(self, path: pathlib.Path) -> bool:
        out = run([self.fp, "-v", "error", "-select_streams", "v", "-show_entries", "stream=codec_type", "-of", "csv=p=0", path])
        return "video" in out

    def thumb(self, src: pathlib.Path, dst: pathlib.Path, w: int = 480) -> None:
        dst.parent.mkdir(parents=True, exist_ok=True)
        self.ffmpeg("-i", src, "-vf", f"scale={w}:-2", "-q:v", "3", dst)

    def check_filters(self, *names: str) -> None:
        out = run([self.ff, "-hide_banner", "-filters"])
        missing = [n for n in names if not re.search(rf"\s{n}\s", out)]
        if missing:
            raise Stop(f"Your ffmpeg ({self.ff}) lacks filter(s) {', '.join(missing)}. Captions need libass "
                       "(the 'subtitles' filter); point config 'ffmpeg' at a build that has it.")


# ------------------------------------------------------------------ projects

class Project:
    def __init__(self, cfg: dict, pid_or_path: str):
        p = pathlib.Path(pid_or_path)
        if not (p / "project.json").exists():
            p = rpath(cfg["projects_dir"]) / pid_or_path
        if not (p / "project.json").exists():
            raise Stop(f"No project at {pid_or_path}")
        self.cfg, self.dir, self.id = cfg, p.resolve(), p.resolve().name

    # state ---------------------------------------------------------------
    def load(self) -> dict:
        return json.loads((self.dir / "project.json").read_text())

    def update(self, fn) -> dict:
        with _plock:
            p = self.load()
            fn(p)
            recompute_steps(p)
            f = self.dir / "project.json"
            tmp = f.with_suffix(".tmp")
            tmp.write_text(json.dumps(p, indent=1))
            os.replace(tmp, f)
            return p

    def rel(self, path: pathlib.Path) -> str:
        return str(pathlib.Path(path).resolve().relative_to(self.dir))

    def path(self, rel: str) -> pathlib.Path:
        return self.dir / rel.split("?")[0]

    def work(self, *parts: str) -> pathlib.Path:
        d = self.dir.joinpath("work", *parts)
        d.mkdir(parents=True, exist_ok=True)
        return d

    # libraries -------------------------------------------------------------
    def product_dir(self, p: dict | None = None) -> pathlib.Path:
        p = p or self.load()
        return rpath(self.cfg["library"]["products"]) / p["product"]["folder"]

    def cast_dir(self) -> pathlib.Path:
        return rpath(self.cfg["library"]["cast"])

    def cast_master(self, code: str) -> pathlib.Path | None:
        for f in [self.dir / "cast" / code / "master.png", self.cast_dir() / code / "master.png"]:
            if f.exists():
                return f
        return None


def create_project(cfg: dict, pid: str, product_folder: str, source: str, title: str | None) -> Project:
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,80}", pid):
        raise Stop("Project id: lowercase letters, digits, . _ - (3-80 chars)")
    prod = rpath(cfg["library"]["products"]) / product_folder
    if not (prod / "PRODUCT.md").exists():
        raise Stop(f"No product at {prod} (needs PRODUCT.md; see adapters/library.md)")
    meta = json.loads((prod / "product.json").read_text()) if (prod / "product.json").exists() else {}
    d = rpath(cfg["projects_dir"]) / pid
    if (d / "project.json").exists():
        raise Stop(f"Project {pid} already exists at {d}")
    d.mkdir(parents=True, exist_ok=True)
    stub = {"id": pid, "title": title or "New clone", "created": dt.date.today().isoformat(),
            "product": {"folder": product_folder, "name": meta.get("name", product_folder), "brand": meta.get("brand", ""),
                        "form": meta.get("form", ""), "has_sayable": (prod / "SAYABLE.md").exists()},
            "reference": {"video": "reference.mp4", "duration": 0, "source": source, "brand": "", "shots": 0, "wpm": 0},
            "steps": [{"key": k, "label": l, "status": "todo", "note": ""} for k, l in STEPS],
            "intake": {"stages": {}, "current": None, "done": False},
            "beats": [], "hooks": [], "brief": "", "flags": [], "shots": [], "cast": [], "locations": [], "props": [],
            "product_shots": [], "vo": [], "decisions": [], "spend": []}
    (d / "project.json").write_text(json.dumps(stub, indent=1))
    return Project(cfg, str(d))


def step(p: dict, key: str) -> dict:
    return next(s for s in p["steps"] if s["key"] == key)


def recompute_steps(p: dict) -> None:
    el, vo, sbd, cut, media = (step(p, k) for k in ["elements", "voiceover", "storyboard", "cut", "media"])
    shots = p["shots"]
    n_frames = sum(1 for s in shots if s.get("frame"))
    n_clips = sum(1 for s in shots if s.get("clip"))
    if vo.get("status") != "done" and p.get("vo_final"):
        vo["status"] = "done"
        vf = p["vo_final"]
        vo["note"] = f"{vf['voice']} at x{vf['speed']} · {vf['duration']:.0f}s · word timings {vf.get('timing', '')}"
    if sbd.get("status") not in ("done", "running"):
        if n_frames:
            sbd["status"] = "review"
            sbd["note"] = f"{n_frames}/{len(shots)} start frames made. Redo any that are off, then approve storyboard."
        elif el["status"] == "done":
            sbd["status"] = "ready"
            sbd["note"] = "Ready: run `frames` (a start frame for every shot)."
        else:
            sbd["status"] = "todo"
            sbd["note"] = "Approve elements first: frames are built from the cast, locations and product."
    if cut.get("status") != "running":
        if p.get("cuts"):
            cut["status"] = "review" if cut.get("status") != "done" else "done"
            cut["note"] = f"{len(p['cuts'])} cuts assembled · {n_clips}/{len(shots)} shots animated"
        elif sbd["status"] == "done" and vo["status"] == "done":
            cut["status"] = "ready"
            cut["note"] = f"Run `clips` ({n_clips}/{len(shots)} animated), then `retime` and `cut`."
        else:
            cut["status"] = "todo"
            cut["note"] = "Needs the voiceover picked and the storyboard approved."
    media["status"] = "done" if p.get("package") else ("ready" if p.get("cuts") else "todo")
    media["note"] = "Editor pack built" if p.get("package") else ("Run `package` for the editor pack" if p.get("cuts") else "")


def require(p: dict, key: str, why: str) -> None:
    if step(p, key)["status"] != "done":
        raise Stop(f"Gate not passed: approve '{key}' first ({why}). See `status`.")


# ------------------------------------------------------------------ spend

def spend_gate(proj: Project, what: str, estimate: float, yes: bool) -> None:
    """Spending steps print WHAT / COST / THEN and need --yes, unless the config turns the gate off."""
    cfg = proj.cfg["spend"]
    if not cfg.get("require_confirm", True) or yes:
        return
    raise NeedsConfirm(f"SPEND GATE\n  WHAT: {what}\n  COST: about {estimate:.0f} {cfg.get('currency', 'credits')} "
                       f"(unit costs from config 'spend.unit_costs'; your vendor's real prices may differ)\n"
                       f"  THEN: re-run the same command with --yes once the user approves.")


def record_spend(proj: Project, kind: str, amount: float, note: str = "") -> None:
    if not amount:
        return
    proj.update(lambda p: p.setdefault("spend", []).append({"at": now_iso(), "kind": kind, "amount": round(amount, 2), "note": note}))


def copy_into(src: pathlib.Path, dst_dir: pathlib.Path) -> None:
    """Headless agents may only read inside their working folder: copy, never symlink."""
    if src.is_dir():
        shutil.copytree(src, dst_dir, dirs_exist_ok=True)
    else:
        dst_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy(src, dst_dir / src.name)
