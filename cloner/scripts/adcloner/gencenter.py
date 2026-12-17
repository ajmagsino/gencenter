"""GenCenter bridge: runs ONE Ad Cloner task for the GenCenter web UI.

    python3 -m adcloner.gencenter <project_id> <kind> <payload.json>

The GenCenter server (server/index.mjs) queues tasks when you press buttons in the UI and runs
each one through this module, one task per project at a time. Progress goes to stderr (the
server shows the last line in the UI); the result is the last line of stdout, as JSON.

Pressing a button in the UI IS the approval, so spend gates are passed automatically here.
The UI shows the rough cost next to every spending button.

Task kinds (payload in braces):
  new_project {product, source_url | upload_path, title?}   analyse the reference, write the script
  approve     {step}            script -> plans elements, renders plates, records voices
                                elements | storyboard | cut -> marks the gate passed
  pick_voice  {voice, speed}    lock a voiceover take (exact word timings)
  frames      {shots?, note?}   start frames
  clips       {shots?, notes?}  animate start frames (notes = director notes, pin the shot)
  retime      {instruction?}    match every shot to our words
  music       {}                two music beds
  cut         {hooks?}          assemble every hook
  settings    {captions?, music?}  caption / music settings, then re-assemble
  review      {}                the LLM watches the main cut
  fix         {shots?}          apply the review's fixes
  edit        {instruction, shots?, at?}   free-text change request
  nudge       {shot, by}        move a shot's first word
  restore     {shot, version}   put an earlier clip version back
  unpin       {shot}            release a director-pinned shot
  resolve     {decision}        mark a decision handled
  package     {}                editor pack zip
"""
from __future__ import annotations

import json
import pathlib
import re
import shutil
import sys
import traceback

from . import cut, intake, produce
from .core import Project, Stop, create_project, load_config, log, now_iso, rpath, step

IMG_EXT = (".png", ".jpg", ".jpeg", ".webp")


# ------------------------------------------------------------------ UI fields

def decorate(proj: Project) -> None:
    """Fill the fields the GenCenter UI reads that the engine doesn't keep: the product's
    pictures and summary, and an image path for every cast member, location and prop.
    Library pictures are copied into the project so the server can serve them."""
    d = proj.dir
    p = proj.load()
    pd = proj.product_dir(p)

    images = []
    (d / "product").mkdir(exist_ok=True)
    for f in sorted(pd.iterdir()) if pd.exists() else []:
        if f.suffix.lower() in IMG_EXT:
            dst = d / "product" / f.name
            if not dst.exists():
                shutil.copy(f, dst)
            images.append(f"product/{f.name}")
    images.sort(key=lambda x: (not x.endswith("/pack.png"), x))
    meta = json.loads((pd / "product.json").read_text()) if (pd / "product.json").exists() else {}
    facts = meta.get("summary") or ""
    if not facts and (pd / "PRODUCT.md").exists():
        paras = [x.strip() for x in (pd / "PRODUCT.md").read_text().split("\n\n")]
        facts = next((x for x in paras if x and not x.startswith("#")), "")
    facts = re.sub(r"\s+", " ", facts)[:220]

    cast_img = {}
    for c in p.get("cast") or []:
        code = c["code"]
        src = proj.cast_master(code)
        rel = ""
        if src:
            dst = d / "cast" / code / "master.png"
            if src.resolve() != dst.resolve():
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy(src, dst)
            rel = f"cast/{code}/master.png"
        cast_img[code] = rel

    def fn(p):
        p["product"].update(code=p["product"].get("folder", ""), images=images, facts=facts)
        for c in p.get("cast") or []:
            c["image"] = cast_img.get(c["code"], "")
        for l in p.get("locations") or []:
            f = d / "src" / "locations" / f"{l['id']}.png"
            l["image"] = f"src/locations/{l['id']}.png" if f.exists() else ""
        for x in p.get("props") or []:
            f = d / "src" / "props" / f"{x['id']}.png"
            x["image"] = f"src/props/{x['id']}.png" if f.exists() else None
        pk = p.get("package")
        if pk:
            pk.setdefault("srt", {h: f"exports/{h}.srt" for h in pk.get("hooks", []) if (d / "exports" / f"{h}.srt").exists()})
            pk.setdefault("cuts_made", max([r.get("made", "") for r in (p.get("renders") or {}).values()] or [""]))
    proj.update(fn)


def stage(proj: Project, key: str, state: str, note: str = "") -> None:
    intake.stage_set(proj, key, state, note)


# ------------------------------------------------------------------ tasks

def new_project(cfg: dict, pid: str, pl: dict) -> dict:
    product = pl.get("product") or ""
    source = pl.get("upload_path") or pl.get("source_url") or ""
    if not product or not source:
        raise Stop("A new clone needs a product and a reference (a link or an uploaded file)")
    d = rpath(cfg["projects_dir"]) / pid
    proj = Project(cfg, str(d)) if (d / "project.json").exists() else create_project(cfg, pid, product, source, pl.get("title"))
    proj.update(lambda p: p["intake"].update(payload=pl, error=None, done=False))
    decorate(proj)
    try:
        log("reading the reference")
        res = intake.analyse(proj)
        proj.update(lambda p: p["intake"].update(done=False))  # keep the setup view up until the script exists
        if step(proj.load(), "script")["status"] != "review":
            stage(proj, "script", "running")
            log("writing the script")
            intake.script(proj)
        stage(proj, "script", "done")
        stage(proj, "check", "done", f"{len(proj.load().get('flags') or [])} flags")
    except Exception as e:
        proj.update(lambda p: p["intake"].update(error=str(e)[:500]))
        raise
    proj.update(lambda p: p["intake"].update(done=True, error=None))
    decorate(proj)
    return {**res, "next": "Read the script, then press Approve script"}


def approve(cfg: dict, proj: Project, pl: dict) -> dict:
    which = pl.get("step")
    if which == "script":
        r = intake.approve_script(proj)
        log("planning cast, locations and props")
        intake.elements(proj)
        decorate(proj)
        log("rendering location plates and new characters")
        pr = intake.plates(proj, True)
        decorate(proj)
        log("recording voice auditions")
        intake.voices(proj)
        return {**r, "plates": pr.get("made"), "credits": pr.get("credits")}
    if which == "elements":
        if not proj.load().get("vo"):
            log("recording voice auditions")
            intake.voices(proj)
    if which not in ("elements", "storyboard", "cut"):
        raise Stop(f"Unknown step to approve: {which}")
    proj.update(lambda p: step(p, which).update(status="done", note="approved"))
    return {"approved": which}


def settings(proj: Project, pl: dict) -> dict:
    cap = dict(pl.get("captions") or {})
    if cap.get("font"):
        f = str(cap["font"])
        cap["italic"] = f.endswith(" Italic")
        cap["font"] = f.replace(" Italic", "")
    return cut.settings(proj, cap or None, pl.get("music") or None)


def package(proj: Project) -> dict:
    r = cut.package(proj)

    def fn(p):
        d = proj.dir
        pk = p["package"]
        pk["srt"] = {h: f"exports/{h}.srt" for h in pk.get("hooks", []) if (d / "exports" / f"{h}.srt").exists()}
        pk["cuts_made"] = max([x.get("made", "") for x in (p.get("renders") or {}).values()] or [""])
    proj.update(fn)
    return r


def run_task(cfg: dict, pid: str, kind: str, pl: dict) -> dict:
    if kind == "new_project":
        return new_project(cfg, pid, pl)
    proj = Project(cfg, pid)
    shots = pl.get("shots") or None
    if kind == "approve":
        res = approve(cfg, proj, pl)
    elif kind == "pick_voice":
        res = produce.pick_voice(proj, str(pl["voice"]), str(pl["speed"]))
    elif kind == "frames":
        res = produce.frames(proj, True, shots, pl.get("note"))
    elif kind == "clips":
        notes = pl.get("notes") or None
        res = produce.clips(proj, True, shots, notes=notes, director=bool(notes))
    elif kind == "retime":
        res = produce.retime(proj, pl.get("instruction"))
    elif kind == "music":
        res = produce.music(proj, True)
    elif kind == "cut":
        res = cut.cut(proj, pl.get("hooks") or None)
    elif kind == "settings":
        res = settings(proj, pl)
    elif kind == "review":
        res = cut.review(proj)
    elif kind == "fix":
        res = cut.fix(proj, True, shots)
    elif kind == "edit":
        res = cut.edit(proj, str(pl.get("instruction") or ""), True, shots, pl.get("at"))
    elif kind == "nudge":
        res = cut.nudge(proj, str(pl["shot"]), int(pl["by"]))
    elif kind == "restore":
        res = cut.restore(proj, str(pl["shot"]), int(pl["version"]))
    elif kind == "unpin":
        res = cut.unpin(proj, str(pl["shot"]))
    elif kind == "resolve":
        dec = pl.get("decision")
        proj.update(lambda p: p.update(decisions=[x for x in p.get("decisions", []) if x["id"] != dec]))
        res = {"resolved": dec}
    elif kind == "package":
        res = package(proj)
    else:
        raise Stop(f"Unknown task kind: {kind}")
    decorate(proj)
    return res


def main(argv: list | None = None) -> int:
    argv = argv if argv is not None else sys.argv[1:]
    if len(argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    pid, kind, pf = argv
    payload = json.loads(pathlib.Path(pf).read_text()) if pf != "-" else {}
    try:
        cfg = load_config()
        cfg["spend"]["require_confirm"] = False  # the button press in the UI is the approval
        if cfg["llm"].get("provider") == "agent":
            raise Stop("GenCenter runs the Ad Cloner unattended, so llm.provider can't be 'agent'. "
                       "Set it to 'cli' (Claude Code or another headless agent) or 'openai' in cloner/config/cloner.json.")
        res = run_task(cfg, pid, kind, payload)
        print(json.dumps({"ok": True, "result": res, "at": now_iso()}, default=str))
        return 0
    except Stop as e:
        print(str(e), file=sys.stderr)
        print(json.dumps({"ok": False, "error": str(e)}))
        return 1
    except Exception as e:
        traceback.print_exc()
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
