"""ad-cloner CLI.  Run via  scripts/cloner <command> ...   (or  python3 -m adcloner  from scripts/)

Exit codes: 0 done · 1 error/stop · 3 agent task waiting (llm.provider=agent) · 4 spend needs --yes
"""
from __future__ import annotations

import argparse
import json
import sys
import traceback

from . import cut, intake, produce
from .core import AgentTask, NeedsConfirm, Project, Stop, create_project, load_config, step

NEXT = {  # step key + status -> what to run next
    ("reference", "todo"): "analyse",
    ("script", "ready"): "script",
    ("script", "review"): "read script.md + flags, edit if needed, then: approve script",
    ("elements", "ready"): "elements  (then plates --yes after the spend gate)",
    ("elements", "review"): "review cast/locations/props; voices; then approve elements",
    ("voiceover", "review"): "pick-voice \"<voice>\" <speed>",
    ("voiceover", "todo"): "voices",
    ("storyboard", "ready"): "frames  (spend gate)",
    ("storyboard", "review"): "look at every start frame (gen/*.png); frames --shots S07 --note \"...\" to redo; then approve storyboard",
    ("cut", "ready"): "clips (spend gate) -> retime -> music (spend gate) -> cut -> review",
    ("cut", "review"): "review -> fix / edit \"...\" -> show the user exports/*.mp4 -> approve cut",
    ("media", "ready"): "package",
}


def status(proj: Project) -> dict:
    p = proj.load()
    nxt = None
    for s in p["steps"]:
        if s["status"] != "done":
            nxt = NEXT.get((s["key"], s["status"]))
            if s["key"] == "elements" and s["status"] == "review" and not p.get("vo"):
                nxt = "voices, then review cast/locations/props and approve elements"
            if nxt:
                break
    it = p.get("intake") or {}
    return {"project": proj.id, "folder": str(proj.dir), "title": p["title"], "product": p["product"]["name"],
            "steps": [f"{s['label']:<11} {s['status']:<7} {s['note']}" for s in p["steps"]],
            "intake": {k: v["state"] + (f" ({v['note']})" if v.get("note") else "") for k, v in (it.get("stages") or {}).items()},
            "decisions": [d["q"] for d in p.get("decisions", [])], "fact_flags": len(p.get("flags") or []),
            "spend": round(sum(x["amount"] for x in p.get("spend", [])), 1), "next": nxt or "done"}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="cloner", description="Clone a proven video ad for your own product.")
    ap.add_argument("--config", help="config file (default config/cloner.json or $ADCLONER_CONFIG)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    def cmd(name, help_, *args, yes=False):
        sp = sub.add_parser(name, help=help_)
        if name != "init":
            sp.add_argument("project", help="project id (under projects_dir) or folder")
        for a in args:
            sp.add_argument(*a[0][0], **a[1])
        if yes:
            sp.add_argument("--yes", action="store_true", help="approve the spend shown by the gate")
        return sp

    cmd("init", "create a project", ((["project"],), {"help": "new project id, e.g. 2026-01-15_lamp_ref1"}),
        ((["--ref"],), {"required": True, "help": "reference ad: video file, direct URL, Ad Library link"}),
        ((["--product"],), {"required": True, "help": "product folder name under library/products"}),
        ((["--title"],), {}))
    cmd("status", "where the project stands and what to run next")
    cmd("analyse", "download, cut detection, shot reading, transcript, beats")
    cmd("script", "copywriter rewrite + fact check")
    cmd("approve", "pass a gate", ((["step"],), {"choices": ["script", "elements", "voiceover", "storyboard", "cut"]}))
    cmd("elements", "plan cast, locations, props, visual fit")
    cmd("plates", "render location/prop plates + new character masters", yes=True)
    cmd("voices", "record voice auditions")
    cmd("pick-voice", "lock a take, exact word timings", ((["voice"],), {}), ((["speed"],), {}))
    cmd("frames", "start frames", ((["--shots"],), {"nargs": "*"}), ((["--note"],), {}), yes=True)
    cmd("clips", "animate start frames", ((["--shots"],), {"nargs": "*"}), ((["--note"],), {"help": "director note: pins the shot(s)"}), yes=True)
    cmd("retime", "match every shot to our words", ((["--instruction"],), {}))
    cmd("audio", "optional: listen to the reference's music")
    cmd("music", "two music beds", yes=True)
    cmd("cut", "assemble every hook", ((["--hooks"],), {"nargs": "*"}))
    cmd("settings", "caption/music settings, then re-assemble", ((["--captions"],), {"help": "JSON"}), ((["--music"],), {"help": "JSON"}))
    cmd("review", "the LLM watches the main cut shot by shot")
    cmd("fix", "apply the review's fixes", ((["--shots"],), {"nargs": "*"}), yes=True)
    cmd("edit", "a free-text change request", ((["instruction"],), {}), ((["--shots"],), {"nargs": "*"}), ((["--at"],), {"type": float}), yes=True)
    cmd("nudge", "move a shot's first word", ((["shot"],), {}), ((["by"],), {"type": int}))
    cmd("restore", "put an earlier clip version back", ((["shot"],), {}), ((["version"],), {"type": int}))
    cmd("unpin", "release a director-pinned shot", ((["shot"],), {}))
    cmd("decide", "mark a decision handled", ((["decision"],), {}))
    cmd("package", "editor pack zip")
    a = ap.parse_args(argv)

    try:
        cfg = load_config(a.config)
        if a.cmd == "init":
            proj = create_project(cfg, a.project, a.product, a.ref, a.title)
            res = {"created": str(proj.dir), "next": f"analyse {a.project}"}
        else:
            proj = Project(cfg, a.project)
            c = a.cmd
            if c == "status":
                res = status(proj)
            elif c == "analyse":
                res = intake.analyse(proj)
            elif c == "script":
                res = intake.script(proj)
            elif c == "approve":
                if a.step == "script":
                    res = intake.approve_script(proj)
                else:
                    if a.step == "elements":
                        pp = proj.load()
                        if not pp.get("vo"):
                            raise Stop("Record the voice auditions first (`voices`): elements and voice are approved together")
                    proj.update(lambda p: step(p, a.step).update(status="done", note="approved"))
                    res = {"approved": a.step}
            elif c == "elements":
                res = intake.elements(proj)
            elif c == "plates":
                res = intake.plates(proj, a.yes)
            elif c == "voices":
                res = intake.voices(proj)
            elif c == "pick-voice":
                res = produce.pick_voice(proj, a.voice, a.speed)
            elif c == "frames":
                res = produce.frames(proj, a.yes, a.shots, a.note)
            elif c == "clips":
                notes = {s: a.note for s in (a.shots or [])} if a.note else None
                res = produce.clips(proj, a.yes, a.shots, notes=notes, director=bool(a.note))
            elif c == "retime":
                res = produce.retime(proj, a.instruction)
            elif c == "audio":
                res = produce.audio(proj)
            elif c == "music":
                res = produce.music(proj, a.yes)
            elif c == "cut":
                res = cut.cut(proj, a.hooks)
            elif c == "settings":
                res = cut.settings(proj, json.loads(a.captions) if a.captions else None, json.loads(a.music) if a.music else None)
            elif c == "review":
                res = cut.review(proj)
            elif c == "fix":
                res = cut.fix(proj, a.yes, a.shots)
            elif c == "edit":
                res = cut.edit(proj, a.instruction, a.yes, a.shots, a.at)
            elif c == "nudge":
                res = cut.nudge(proj, a.shot, a.by)
            elif c == "restore":
                res = cut.restore(proj, a.shot, a.version)
            elif c == "unpin":
                res = cut.unpin(proj, a.shot)
            elif c == "decide":
                proj.update(lambda p: p.update(decisions=[x for x in p.get("decisions", []) if x["id"] != a.decision]))
                res = {"resolved": a.decision}
            elif c == "package":
                res = cut.package(proj)
            else:
                raise Stop(f"unknown command {c}")
        print(json.dumps(res, indent=1))
        return 0
    except (AgentTask, NeedsConfirm, Stop) as e:
        print(str(e), file=sys.stderr)
        return e.code
    except Exception as e:
        traceback.print_exc()
        print(f"\nFAILED: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
