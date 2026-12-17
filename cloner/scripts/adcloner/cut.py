"""Stages 7-9: assemble every hook on the voiceover, watch it, fix it, pack it.

cut      per hook: shots cut on word boundaries, two music beds, clean + captioned MP4
review   the LLM watches 3 stills per shot of the main cut BEFORE a human does, and flags
         talking under a narrator, a wrong product, broken bodies, picture/line mismatch,
         drawn text and freezes, each with a fix
fix      apply the review's fixes (never on a shot the creative director pinned)
edit     a free-text change request -> the LLM turns it into actions -> applied
nudge / restore / unpin   small manual controls
package  the editor pack zip: cuts, clips, frames, VO, beds, SRTs, FCPXML + EDL + shot lists
"""
from __future__ import annotations

import datetime as dt
import json
import pathlib
import re
import shutil
import sys
import zipfile

from . import llm
from .core import ROOT, Media, Project, Stop, now_iso, require, rpath, run, step
from .produce import align_data, beat_word_ranges, clips, frames, normalize_timeline, retime, shows_of

CAPTION_STYLES = ["bold", "typewriter", "karaoke", "one_word", "plain"]


def captions_cfg(proj: Project, p: dict) -> dict:
    return {**proj.cfg["captions"], **((p.get("timeline") or {}).get("captions") or {})}


# ------------------------------------------------------------------ segments

def body_segments(p: dict, al: dict) -> list:
    words = al["vo"]["body"]
    total = p["vo_final"]["durations"]["body"]
    kept = [e for e in p["timeline"]["body"] if not e["skip"]]
    segs = []
    for k, e in enumerate(kept):
        st = 0.0 if k == 0 else max(0.0, words[e["w0"]]["s"] - 0.04)
        en = total if k + 1 == len(kept) else max(0.0, words[kept[k + 1]["w0"]]["s"] - 0.04)
        segs.append({"shot": e["shot"], "start": round(st, 3), "end": round(en, 3), "w0": e["w0"],
                     "w1": (kept[k + 1]["w0"] - 1) if k + 1 < len(kept) else len(words) - 1})
    return segs


def b02_start(p: dict, al: dict) -> float:
    return al["vo"]["body"][beat_word_ranges(p)[1][1]]["s"] - 0.04


def hook_segments(p: dict, al: dict, hook: str) -> tuple:
    """(segments, shift, hook_duration). The opening beat's shots are re-spread over the
    alternate hook's own words in the same proportions; everything after it is the body, shifted."""
    body = body_segments(p, al)
    b02s = b02_start(p, al)
    hd = p["vo_final"]["durations"][hook]
    shift = hd - b02s
    head = [g for g in body if g["start"] < b02s - 0.05]
    tail = [g for g in body if g["start"] >= b02s - 0.05]
    hw = al["vo"].get(hook) or []
    segs, acc = [], 0.0
    span = sum(min(g["end"], b02s) - g["start"] for g in head) or 1
    for i, g in enumerate(head):
        st = acc
        acc += (min(g["end"], b02s) - g["start"]) / span * hd
        en = hd if i + 1 == len(head) else acc
        if i + 1 < len(head) and hw:  # snap to the nearest hook word start
            en = min((w["s"] - 0.04 for w in hw), key=lambda x: abs(x - en))
            en = max(en, st + 0.6)
            acc = en
        segs.append({"shot": g["shot"], "start": round(st, 3), "end": round(min(en, hd), 3), "w0": None, "w1": None, "hook": True})
    for g in tail:
        segs.append({**g, "start": round(g["start"] + shift, 3), "end": round(g["end"] + shift, 3)})
    if segs:
        segs[0]["start"] = 0.0
    for i in range(len(segs) - 1):
        segs[i]["end"] = segs[i + 1]["start"]
    return segs, shift, hd


def hook_words(p: dict, al: dict, hook: str, shift: float) -> list:
    words = al["vo"]["body"]
    if hook == "H1":
        return words
    b02 = beat_word_ranges(p)[1][1]
    return (al["vo"].get(hook) or []) + [{"w": w["w"], "s": w["s"] + shift, "e": w["e"] + shift} for w in words[b02:]]


# ------------------------------------------------------------------ captions

def caption_chunks(words: list, per: int, total: float) -> list:
    lines, cur = [], []
    for w in words:
        cur.append(w)
        if len(cur) >= per or re.search(r"[.,?!:;]$", w["w"]):
            lines.append(cur)
            cur = []
    if cur:
        lines.append(cur)
    out = []
    for i, c in enumerate(lines):
        st = c[0]["s"]
        nxt = lines[i + 1][0]["s"] if i + 1 < len(lines) else min(total, c[-1]["e"] + 0.5)
        en = min(nxt, c[-1]["e"] + 0.6)  # don't hold a line through a long pause
        out.append({"s": round(st, 3), "e": round(max(en, st + 0.25), 3),
                    "words": [{"w": x["w"], "s": round(x["s"], 3), "e": round(x["e"], 3)} for x in c]})
    return out


def ass_color(hexc: str) -> str:
    h = hexc.lstrip("#")
    return f"&H00{h[4:6]}{h[2:4]}{h[0:2]}".upper()


def ass_time(s: float) -> str:
    s = max(0.0, s)
    return f"{int(s // 3600)}:{int(s % 3600 // 60):02d}:{s % 60:05.2f}"


def esc(x: str) -> str:
    return x.replace("{", "").replace("}", "").replace("\\", "")


def write_ass(chunks: list, cfg: dict, W: int, H: int, path: pathlib.Path) -> None:
    """Use STATIC font files (e.g. Montserrat-Bold.ttf). A variable font's default instance is
    usually Thin or Light, and libass fakes the bold, which looks wrong and fails silently."""
    style = cfg.get("style", "bold")
    if style not in CAPTION_STYLES:
        raise Stop(f"caption style must be one of {CAPTION_STYLES}")
    size = int(cfg.get("size", 58)) + (22 if style == "one_word" else 0)
    hl = ass_color(cfg.get("highlight", "#FFD400"))
    mv = int((1 - float(cfg.get("height", 0.72))) * H)
    plain = style == "plain"
    bold, italic = ("-1" if cfg.get("bold", True) else "0"), ("-1" if cfg.get("italic") else "0")
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,{cfg.get('font', 'Montserrat')},{size},&H00FFFFFF,&H00FFFFFF,{'&H99000000' if plain else '&H00000000'},{'&H99000000' if plain else '&H00000000'},{bold},{italic},0,0,100,100,0,0,{'3' if plain else '1'},{'14' if plain else '5'},0,2,50,50,{mv},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev = []
    for c in chunks:
        ws = c["words"]
        if style in ("bold", "plain"):
            ev.append((c["s"], c["e"], " ".join(esc(w["w"]) for w in ws)))
        elif style == "one_word":
            for i, w in enumerate(ws):
                ev.append((w["s"], ws[i + 1]["s"] if i + 1 < len(ws) else c["e"], esc(w["w"]).upper()))
        else:  # karaoke: whole line, active word coloured; typewriter: words appear as spoken
            for i, w in enumerate(ws):
                en = ws[i + 1]["s"] if i + 1 < len(ws) else c["e"]
                parts = []
                for j, x in enumerate(ws):
                    if style == "typewriter" and j > i:
                        break
                    parts.append(f"{{\\c{hl}}}{esc(x['w'])}{{\\c&H00FFFFFF&}}" if j == i else esc(x["w"]))
                ev.append((w["s"], en, " ".join(parts)))
    path.write_text(head + "\n".join(f"Dialogue: 0,{ass_time(a)},{ass_time(max(b, a + 0.05))},Cap,,0,0,0,,{t}" for a, b, t in ev) + "\n")


# ------------------------------------------------------------------ render

def segment(proj: Project, m: Media, s: dict, frames_n: int, out: pathlib.Path) -> dict:
    secs = frames_n / m.FPS
    vf = (f"scale={m.W}:{m.H}:force_original_aspect_ratio=increase,crop={m.W}:{m.H},fps={m.FPS},setsar=1,"
          f"tpad=stop_mode=clone:stop_duration={secs + 1:.2f}")
    short_by = 0.0
    if s.get("clip"):
        src, kind = ["-i", proj.path(s["clip"]["video"])], "clip"
        short_by = max(0.0, secs - m.probe(proj.path(s["clip"]["video"])))
    elif s.get("frame"):
        src, kind = ["-loop", "1", "-i", proj.path(s["frame"]["full"])], "frame"
    else:  # nothing made yet: the reference frame holds the slot so the cut still plays
        src, kind = ["-loop", "1", "-i", proj.path(s["first"])], "reference"
    m.ffmpeg(*src, "-frames:v", str(frames_n), "-vf", vf, "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
             "-pix_fmt", "yuv420p", "-r", str(m.FPS), out, timeout=600)
    return {"source": kind, "short_by": round(short_by, 2)}


def music_filter(sw: float, total: float, vol: float) -> str:
    """Inputs: 1 = voiceover, 2 = tension bed, 3 = sales bed. Tension up to the product reveal,
    a short crossfade, then the sales bed to the end."""
    tail = max(1.0, total - sw)
    ms = int(sw * 1000)
    return (f"[2:a]atrim=0:{sw + 1:.3f},asetpts=PTS-STARTPTS,afade=t=out:st={max(0.0, sw - 0.2):.3f}:d=1.2,volume={vol}[t];"
            f"[3:a]atrim=0:{tail + 1:.3f},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.8,"
            f"afade=t=out:st={max(0.0, tail - 1.5):.3f}:d=1.5,adelay={ms}|{ms},volume={vol}[s];"
            f"[1:a][t][s]amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.89:level=disabled[a]")


def render_hook(proj: Project, p: dict, al: dict, hook: str, vw: pathlib.Path) -> dict:
    m = Media(proj.cfg)
    vf = p["vo_final"]
    if hook == "H1":
        segs, shift, total = body_segments(p, al), 0.0, vf["durations"]["body"]
        audio_in = ["-i", proj.path(vf["files"]["body"])]
    else:
        segs, shift, hd = hook_segments(p, al, hook)
        b02s = b02_start(p, al)
        total = hd + vf["durations"]["body"] - b02s
        vo = vw / "vo.wav"
        m.ffmpeg("-i", proj.path(vf["files"][hook]), "-ss", f"{b02s:.3f}", "-i", proj.path(vf["files"]["body"]),
                 "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[a]", "-map", "[a]", vo)
        audio_in = ["-i", vo]
    segs[-1]["end"] = round(total, 3)
    shots = {s["id"]: s for s in p["shots"]}
    lst = []
    for i, g in enumerate(segs):
        n = max(1, round(g["end"] * m.FPS) - round(g["start"] * m.FPS))
        seg = vw / f"{i:03d}_{g['shot']}.mp4"
        g.update(segment(proj, m, shots[g["shot"]], n, seg))
        lst.append(f"file '{seg.name}'")
    (vw / "list.txt").write_text("\n".join(lst) + "\n")
    video = vw / "video.mp4"
    m.ffmpeg("-f", "concat", "-safe", "0", "-i", vw / "list.txt", "-c", "copy", video, timeout=600)
    tl = p["timeline"]
    mus = tl.get("music") or {}
    ex = proj.dir / "exports"
    clean = ex / f"{hook}_clean.mp4"
    sw = None
    if mus.get("on", True) and mus.get("tension") and mus.get("sales"):
        swi = tl.get("music_switch_word")
        words = al["vo"]["body"]
        sw = (words[swi]["s"] + shift) if isinstance(swi, int) and swi < len(words) else total * 0.55
        m.ffmpeg("-i", video, *audio_in, "-stream_loop", "-1", "-i", proj.path(mus["tension"]), "-stream_loop", "-1",
                 "-i", proj.path(mus["sales"]), "-filter_complex", music_filter(sw, total, float(mus.get("volume", 0.15))),
                 "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", f"{total:.3f}", clean, timeout=600)
    else:
        m.ffmpeg("-i", video, *audio_in, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                 "-t", f"{total:.3f}", clean, timeout=600)
    cfg = captions_cfg(proj, p)
    chunks = caption_chunks(hook_words(p, al, hook, shift), int(cfg.get("words_per", 3)), total)
    capt = ex / f"{hook}_captioned.mp4"
    if cfg.get("on", True):
        ass = vw / "captions.ass"
        write_ass(chunks, cfg, m.W, m.H, ass)
        fd = rpath(cfg.get("fonts_dir"))
        sub = f"subtitles={ass}" + (f":fontsdir={fd}" if fd else "")
        m.ffmpeg("-i", clean, "-vf", sub, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "copy", capt)
    else:
        shutil.copy(clean, capt)
    poster = ex / f"{hook}.jpg"
    m.ffmpeg("-ss", "1", "-i", capt, "-frames:v", "1", "-vf", "scale=360:-2", poster)
    return {"hook": hook, "segments": segs, "duration": round(total, 3), "music_switch": sw, "clean": proj.rel(clean),
            "captioned": proj.rel(capt), "poster": proj.rel(poster), "captions": chunks, "made": now_iso()}


def render_all(proj: Project, hooks: list | None = None) -> dict:
    p = proj.load()
    if not p.get("vo_final"):
        raise Stop("Pick the voiceover first (`pick-voice`)")
    if not (p.get("timeline") or {}).get("body"):
        raise Stop("No timeline yet: run `retime` first")
    if captions_cfg(proj, p).get("on", True):
        Media(proj.cfg).check_filters("subtitles")
    al = align_data(proj)
    (proj.dir / "exports").mkdir(exist_ok=True)
    hooks = hooks or [h["id"] for h in p["hooks"] if h["id"] in p["vo_final"]["files"] or h["id"] == "H1"]
    out = {}
    for h in hooks:
        vw = proj.work("cut", h)
        shutil.rmtree(vw)
        vw.mkdir(parents=True)
        out[h] = render_hook(proj, p, al, h, vw)

    def put(p):
        p.setdefault("renders", {}).update(out)
        r = p["renders"]
        p["cuts"] = [{"hook": h, "clean": r[h]["clean"], "captioned": r[h]["captioned"], "duration": r[h]["duration"]}
                     for h in sorted(r, key=lambda x: int(x[1:]))]
        src = [g["source"] for g in r["H1"]["segments"]] if "H1" in r else []
        p["cut_sources"] = {k: src.count(k) for k in ("clip", "frame", "reference")}
        p.pop("package", None)  # out of date now
    proj.update(put)
    return {h: out[h]["duration"] for h in out}


def cut(proj: Project, hooks: list | None = None) -> dict:
    p = proj.load()
    if not (p.get("timeline") or {}).get("body"):
        retime(proj)
    return render_all(proj, hooks)


def settings(proj: Project, captions: dict | None, music: dict | None) -> dict:
    def put(p):
        t = p.setdefault("timeline", {})
        if captions:
            t["captions"] = {**(t.get("captions") or {}), **captions}
        if music:
            t["music"] = {**(t.get("music") or {}), **music}
    proj.update(put)
    return render_all(proj)


# ------------------------------------------------------------------ review

def review(proj: Project) -> dict:
    m = Media(proj.cfg)
    p = proj.load()
    r = (p.get("renders") or {}).get("H1")
    if not r:
        raise Stop("Assemble the cut first (`cut`)")
    al = align_data(proj)
    words = al["vo"]["body"]
    shots = {s["id"]: s for s in p["shots"]}
    work = proj.work("review", now_iso().replace(":", "").replace("+", "_"))
    (work / "frames").mkdir(exist_ok=True)
    pd = proj.product_dir()
    (work / "product.md").write_text("\n\n".join((pd / f).read_text() for f in ["PRODUCT.md", "LABEL.md"] if (pd / f).exists()))
    items, imgs = [], []
    for g in r["segments"]:
        s = shots[g["shot"]]
        dur = g["end"] - g["start"]
        line = " ".join(w["w"] for w in words[g["w0"]:(g["w1"] or g["w0"]) + 1]) if g.get("w0") is not None else ""
        fr = []
        for k, f in enumerate((0.2, 0.5, 0.85), 1):
            out = work / "frames" / f"{g['shot']}_{k}.jpg"
            if s.get("clip"):
                tt = min(f * dur, max(0.0, m.probe(proj.path(s["clip"]["video"])) - 0.05))
                m.ffmpeg("-ss", f"{tt:.2f}", "-i", proj.path(s["clip"]["video"]), "-frames:v", "1", "-vf", "scale=300:-2", out)
            else:
                m.ffmpeg("-i", proj.path(s["frame"]["full"] if s.get("frame") else s["first"]), "-frames:v", "1", "-vf", "scale=300:-2", out)
            fr.append(f"frames/{out.name}")
        imgs += fr
        items.append({"id": g["shot"], "start": g["start"], "end": g["end"], "line": line, "shows": shows_of(s),
                      "director_notes": s.get("director_notes") or [], "frames": fr, "short_by": g.get("short_by", 0)})
    (work / "shots.json").write_text(json.dumps(items, indent=1))
    talk = ("The voiceover is an off-screen NARRATOR, so nobody on screen may talk." if not (p["reference"].get("meta") or {}).get("on_screen_speaker")
            else "The reference has an on-screen speaker: only that character's mouth may move, in time with the line.")
    cfg = proj.cfg
    size = int(cfg["llm"].get("vision_batch") or 0) or len(items)
    rv: list = []
    for bi in range(0, len(items), size):
        bw = work if size >= len(items) else work / f"batch_{bi // size + 1:02d}"
        if bw is not work:
            bw.mkdir(exist_ok=True)
            (bw / "shots.json").write_text(json.dumps(items[bi:bi + size], indent=1))
            shutil.copytree(work / "frames", bw / "frames", dirs_exist_ok=True)
            shutil.copy(work / "product.md", bw / "product.md")
        bimgs = [f for x in items[bi:bi + size] for f in x["frames"]]
        llm.task(cfg, bw, "review", ["review.json"], {"talk_rule": talk}, inputs=["shots.json", "product.md"], images=bimgs)
        rv += llm.read_json(bw / "review.json")
    for x in rv:
        x["clip_version"] = ((shots.get(x.get("shot")) or {}).get("clip") or {}).get("version")
    proj.update(lambda p: p.update(review={"made": now_iso(), "items": rv}))
    bad = [x for x in rv if not x.get("ok")]
    return {"checked": len(rv), "problems": len(bad), "flagged": [f"{x['shot']}: " + "; ".join(i.get("detail", "") for i in x.get("issues", []))[:160] for x in bad]}


# ------------------------------------------------------------------ edits

def timeline_view(p: dict, al: dict) -> list:
    words = al["vo"]["body"]
    segs = {g["shot"]: g for g in ((p.get("renders") or {}).get("H1") or {}).get("segments", [])}
    rv = {x["shot"]: x for x in ((p.get("review") or {}).get("items") or [])}
    out = []
    for e in p["timeline"]["body"]:
        s = next(x for x in p["shots"] if x["id"] == e["shot"])
        g = segs.get(e["shot"]) or {}
        line = " ".join(w["w"] for w in words[g["w0"]:(g.get("w1") or g["w0"]) + 1]) if g.get("w0") is not None else ""
        out.append({"id": e["shot"], "skip": e["skip"], "w0": e["w0"], "start": g.get("start"), "end": g.get("end"), "line": line,
                    "shows": shows_of(s), "clip_seconds": (s.get("clip") or {}).get("seconds"), "pinned": bool(s.get("pinned")),
                    "review": (rv.get(e["shot"]) or {}).get("issues", [])})
    return out


def apply_actions(proj: Project, actions: list, yes: bool, director_instruction: str | None = None, explicit: list | None = None) -> dict:
    """director_instruction set = a request from the creative director: shots it redoes get
    pinned and carry the note into every later regeneration and review."""
    p = proj.load()
    al = align_data(proj)
    n_words = len(al["vo"]["body"])
    frame_notes, clip_notes, clip_secs = {}, {}, {}
    re_all = None
    review_items = {x["shot"]: x for x in ((p.get("review") or {}).get("items") or [])}
    body = {e["shot"]: e for e in p["timeline"]["body"]}
    cap, mus, pins = {}, {}, {}
    explicit = set(explicit or [])
    now = {x["id"]: x for x in p["shots"]}
    for a in actions:
        k, sid = a.get("type"), a.get("shot")
        if director_instruction is not None and k in ("redo_clip", "redo_frame") and sid:
            pins[sid] = director_instruction.strip()
        if k == "move_cut" and sid in body and isinstance(a.get("w0"), int):
            body[sid].update(w0=a["w0"], skip=False)
        elif k == "skip" and sid in body:
            body[sid].update(skip=True, w0=None)
        elif k == "unskip" and sid in body and isinstance(a.get("w0"), int):
            body[sid].update(skip=False, w0=a["w0"])
        elif k == "redo_clip" and sid:
            clip_notes[sid] = a.get("note") or ""
            if a.get("seconds"):
                clip_secs[sid] = float(a["seconds"])
        elif k == "redo_frame" and sid:
            frame_notes[sid] = a.get("note") or ""
        elif k == "captions":
            cap.update(a.get("set") or {})
        elif k == "music":
            mus.update(a.get("set") or {})
        elif k == "retime_all":
            re_all = a.get("instruction") or "re-cut the whole ad"
        elif k == "apply_review":
            for x in review_items.values():
                if a.get("shots") and x["shot"] not in a["shots"]:
                    continue
                cur = now.get(x["shot"]) or {}
                if x.get("clip_version") and (cur.get("clip") or {}).get("version") != x["clip_version"]:
                    continue  # the shot changed after this review: its suggestion is stale
                if cur.get("pinned") and x["shot"] not in explicit:
                    continue  # the creative director edited this shot: never auto-overwrite it
                fx = x.get("fix") or {}
                if fx.get("kind") == "frame":
                    frame_notes[x["shot"]] = fx.get("note", "")
                elif fx.get("kind") == "clip":
                    clip_notes[x["shot"]] = fx.get("note", "")
    new_body = normalize_timeline(list(body.values()), [s["id"] for s in p["shots"]], n_words)

    def put(p):
        p["timeline"]["body"] = new_body
        for x in p["shots"]:
            if x["id"] in pins:
                x["pinned"] = True
                if pins[x["id"]] and pins[x["id"]] not in (x.get("director_notes") or []):
                    x.setdefault("director_notes", []).append(pins[x["id"]])
        if cap:
            p["timeline"]["captions"] = {**(p["timeline"].get("captions") or {}), **cap}
        if mus:
            p["timeline"]["music"] = {**(p["timeline"].get("music") or {}), **mus}
    proj.update(put)
    did: dict = {"cuts_moved": sum(1 for a in actions if a.get("type") in ("move_cut", "skip", "unskip"))}
    if frame_notes:
        did["frames"] = frames(proj, yes, shots=list(frame_notes), notes=frame_notes)
        for sid in frame_notes:
            clip_notes.setdefault(sid, "")
    if clip_notes:
        did["clips"] = clips(proj, yes, shots=list(clip_notes), notes={k: v for k, v in clip_notes.items() if v}, seconds=clip_secs)
    if re_all:
        did["retime"] = retime(proj, re_all)
    did["renders"] = render_all(proj)
    return did


def edit(proj: Project, instruction: str, yes: bool, shots: list | None = None, at: float | None = None) -> dict:
    p = proj.load()
    al = align_data(proj)
    work = proj.work("edits", now_iso().replace(":", "").replace("+", "_"))
    (work / "request.json").write_text(json.dumps({"request": instruction, "selected_shots": shots or [], "at_seconds": at}, indent=1))
    (work / "timeline.json").write_text(json.dumps(timeline_view(p, al), indent=1))
    (work / "words.json").write_text(json.dumps([{"i": i, "w": w["w"], "s": round(w["s"], 2)} for i, w in enumerate(al["vo"]["body"])]))
    tl = p.get("timeline") or {}
    (work / "settings.json").write_text(json.dumps({"captions": captions_cfg(proj, p), "music": tl.get("music") or {}}, indent=1))
    llm.task(proj.cfg, work, "edit", ["actions.json"], {"styles": ", ".join(CAPTION_STYLES)},
             inputs=["request.json", "timeline.json", "words.json", "settings.json"])
    plan = llm.read_json(work / "actions.json")
    did = apply_actions(proj, plan.get("actions") or [], yes, director_instruction=instruction, explicit=shots)
    proj.update(lambda p: p.setdefault("edits", []).insert(0, {"at": now_iso(), "instruction": instruction,
                                                               "summary": plan.get("summary", ""), "actions": plan.get("actions") or []}))
    return {"summary": plan.get("summary", ""), **{k: v for k, v in did.items() if k != "renders"}}


def fix(proj: Project, yes: bool, shots: list | None = None) -> dict:
    return apply_actions(proj, [{"type": "apply_review", **({"shots": shots} if shots else {})}], yes, explicit=shots)


def nudge(proj: Project, sid: str, by: int) -> dict:
    p = proj.load()
    e = next(x for x in p["timeline"]["body"] if x["shot"] == sid)
    if e["skip"] or e["w0"] is None:
        raise Stop(f"{sid} is skipped")
    return apply_actions(proj, [{"type": "move_cut", "shot": sid, "w0": max(1, e["w0"] + by)}], yes=False)


def restore(proj: Project, sid: str, ver: int) -> dict:
    def fn(p):
        x = next(y for y in p["shots"] if y["id"] == sid)
        allv = (x.get("clip_history") or []) + ([x["clip"]] if x.get("clip") else [])
        pick = next((c for c in reversed(allv) if c["version"] == ver), None)
        if not pick:
            raise Stop(f"{sid} has no clip version {ver}")
        if x.get("clip") and x["clip"]["version"] != ver:
            x.setdefault("clip_history", []).append(x["clip"])
        x["clip_history"] = [c for c in x.get("clip_history", []) if c["version"] != ver]
        x["clip"] = pick
        x["pinned"] = True
    proj.update(fn)
    return {"restored": f"{sid} v{ver}", "renders": render_all(proj)}


def unpin(proj: Project, sid: str) -> dict:
    def fn(p):
        x = next(y for y in p["shots"] if y["id"] == sid)
        x.pop("pinned", None)
        x.pop("director_notes", None)
    proj.update(fn)
    return {"unpinned": sid}


# ------------------------------------------------------------------ editor pack

def srt_time(s: float) -> str:
    ms = int(round(max(0.0, s) * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def write_srt(items: list, path: pathlib.Path) -> None:
    out = []
    for i, (a, b, txt) in enumerate(items, 1):
        out += [str(i), f"{srt_time(a)} --> {srt_time(max(b, a + 0.05))}", txt, ""]
    path.write_text("\n".join(out))


def write_cmx_edl(title: str, segs: list, fps: int, path: pathlib.Path) -> None:
    def tc(sec):
        f = int(round(sec * fps))
        return f"{f // (3600 * fps):02d}:{f // (60 * fps) % 60:02d}:{f // fps % 60:02d}:{f % fps:02d}"
    lines = [f"TITLE: {title}", "FCM: NON-DROP FRAME", ""]
    for i, g in enumerate(segs, 1):
        dur = g["end"] - g["start"]
        lines += [f"{i:03d}  {g['shot'][:8]:<8} V     C        {tc(0)} {tc(dur)} {tc(g['start'])} {tc(g['end'])}",
                  f"* FROM CLIP NAME: {g['shot']}.mp4", ""]
    path.write_text("\n".join(lines))


def package(proj: Project) -> dict:
    m = Media(proj.cfg)
    p = proj.load()
    d = proj.dir
    renders = p.get("renders") or {}
    if not renders:
        raise Stop("Assemble the cut first (`cut`)")
    al = align_data(proj)
    vf = p["vo_final"]
    name = f"{proj.id}_editor-pack"
    stage = d / "work" / "pack" / name
    if stage.parent.exists():
        shutil.rmtree(stage.parent)
    for sub in ["cuts", "clips", "frames", "voiceover", "music", "captions", "timelines/audio"]:
        (stage / sub).mkdir(parents=True, exist_ok=True)
    for h, r in renders.items():
        shutil.copy(proj.path(r["captioned"]), stage / "cuts" / f"{h}_captioned.mp4")
        shutil.copy(proj.path(r["clean"]), stage / "cuts" / f"{h}_clean.mp4")
    n_clips = 0
    for s in p["shots"]:
        if s.get("clip"):
            shutil.copy(proj.path(s["clip"]["video"]), stage / "clips" / f"{s['id']}.mp4")
            n_clips += 1
        elif s.get("frame"):  # a still-only shot still needs a file the timeline can point at
            m.ffmpeg("-loop", "1", "-i", proj.path(s["frame"]["full"]), "-t", "6", "-vf",
                     f"scale={m.W}:{m.H}:force_original_aspect_ratio=increase,crop={m.W}:{m.H},fps={m.FPS}",
                     "-c:v", "libx264", "-pix_fmt", "yuv420p", stage / "clips" / f"{s['id']}.mp4")
        if s.get("frame"):
            shutil.copy(proj.path(s["frame"]["full"]), stage / "frames" / f"{s['id']}.png")
    for part, f in vf["files"].items():
        shutil.copy(proj.path(f), stage / "voiceover" / f"{'body_H1-and-rest' if part == 'body' else part}.mp3")
    mus = (p.get("timeline") or {}).get("music") or {}
    for k in ("tension", "sales"):
        if mus.get(k):
            shutil.copy(proj.path(mus[k]), stage / "music" / f"{k}.mp3")
    b02s = b02_start(p, al)
    vol = float(mus.get("volume", 0.15))
    shots = {s["id"]: s for s in p["shots"]}
    hooks = sorted(renders, key=lambda x: int(x[1:]))
    for h in hooks:
        r = renders[h]
        write_srt([(c["s"], c["e"], " ".join(w["w"] for w in c["words"])) for c in r["captions"]], stage / "captions" / f"{h}.srt")
        write_srt([(w["s"], w["e"], w["w"]) for c in r["captions"] for w in c["words"]], stage / "captions" / f"{h}_word-by-word.srt")
        total = r["duration"]
        vo = stage / "timelines" / "audio" / f"{h}_voiceover.wav"
        if h == "H1":
            m.ffmpeg("-i", proj.path(vf["files"]["body"]), "-t", f"{total:.3f}", "-ar", "48000", "-ac", "2", vo)
        else:
            m.ffmpeg("-i", proj.path(vf["files"][h]), "-ss", f"{b02s:.3f}", "-i", proj.path(vf["files"]["body"]), "-filter_complex",
                     "[0:a][1:a]concat=n=2:v=0:a=1,aresample=48000,aformat=channel_layouts=stereo[a]", "-map", "[a]", vo)
        extra = [{"file": f"timelines/audio/{h}_voiceover.wav", "at": 0, "role": "dialogue"}]
        if mus.get("tension") and mus.get("sales") and r.get("music_switch") is not None:
            mw = stage / "timelines" / "audio" / f"{h}_music.wav"
            fc = music_filter(float(r["music_switch"]), total, vol).replace(
                "[1:a][t][s]amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.89:level=disabled[a]",
                f"[t][s]amix=inputs=2:duration=longest:normalize=0,atrim=0:{total:.3f},aresample=48000,aformat=channel_layouts=stereo[a]")
            # inputs 0/1 are silent placeholders so the filter's [2:a]/[3:a] are the beds
            m.ffmpeg("-f", "lavfi", "-t", f"{total:.3f}", "-i", "anullsrc=r=48000:cl=stereo", "-f", "lavfi", "-t", f"{total:.3f}",
                     "-i", "anullsrc=r=48000:cl=stereo", "-stream_loop", "-1", "-i", proj.path(mus["tension"]), "-stream_loop", "-1",
                     "-i", proj.path(mus["sales"]), "-filter_complex", fc, "-map", "[a]", "-t", f"{total:.3f}", mw)
            extra.append({"file": f"timelines/audio/{h}_music.wav", "at": 0, "role": "music"})
        edl = {"project": f"{p['title']} - {h}", "event": proj.id, "fps": m.FPS, "width": m.W, "height": m.H,
               "clip_dir": "clips", "hold_dir": "timelines/holds", "audio_extra": extra,
               "edl": [[round(g["start"], 3), round(g["end"], 3), g["shot"], 0.0] for g in r["segments"]]}
        ej = stage / f"_{h}_edl.json"  # make_fcpxml resolves paths relative to this file
        ej.write_text(json.dumps(edl, indent=1))
        run([sys.executable, ROOT / "scripts" / "make_fcpxml.py", ej, "--out", stage / "timelines" / f"{h}.fcpxml"], timeout=600)
        ej.unlink()
        write_cmx_edl(f"{proj.id} {h}", r["segments"], m.FPS, stage / "timelines" / f"{h}.edl")
        q = lambda x: '"' + str(x).replace('"', "'") + '"'
        rows = ["shot,start,end,seconds,clip_file,line,shows"]
        for g in r["segments"]:
            line = " ".join(w["w"] for c in r["captions"] for w in c["words"] if g["start"] - 0.02 <= w["s"] < g["end"] - 0.02)
            rows.append(",".join([g["shot"], f"{g['start']:.2f}", f"{g['end']:.2f}", f"{g['end'] - g['start']:.2f}",
                                  f"clips/{g['shot']}.mp4", q(line), q(shows_of(shots[g['shot']])[:200])]))
        (stage / "timelines" / f"{h}_shot-list.csv").write_text("\n".join(rows) + "\n")
    script = [f"# {p['title']}", "", f"Reference: {p['reference']['source']}", f"Voice: {vf['voice']} x{vf['speed']}", "", "## Hooks"]
    script += [f"- **{x['id']}**: {x['text']}" for x in p["hooks"]]
    script += ["", "## Body"] + [f"- **{b['id']}** ({b['role']}): {b['new_vo']}" for b in p["beats"]]
    (stage / "script.md").write_text("\n".join(script) + "\n")
    (stage / "README.txt").write_text(f"""EDITOR PACK - {p['title']}
Built {dt.datetime.now().strftime('%Y-%m-%d %H:%M')} by the ad cloner.

  cuts/        One assembled ad per hook (H1 = main). *_captioned = captions burned in, *_clean = none.
               Voiceover and music are mixed in both.
  clips/       Every animated shot ({m.W}x{m.H}, {m.FPS} fps), named by shot id. Clips carry no usable audio.
  frames/      The start frame each clip was animated from.
  voiceover/   The body read (it opens with hook H1) and the alternate hooks on their own.
  music/       Two beds: tension (hook and problem) and sales (from the product reveal on).
  captions/    SRT per hook, phrase by phrase and word by word, timed to the exact words.
  timelines/   Per hook: .fcpxml (DaVinci Resolve / Final Cut: File > Import > Timeline; video on V1, voiceover
               and music on the audio tracks at the cut's level, ~{int(vol * 100)}%), .edl (CMX3600 for Premiere/Avid,
               video only; add timelines/audio/*.wav yourself) and a shot list CSV.
               Media offline after import? Relink to this unzipped folder.
  script.md    The hooks and the body, beat by beat.

Every cut lands between words. A shot that runs longer than its clip holds on the clip's last frame.
""")
    (d / "exports").mkdir(exist_ok=True)
    zp = d / "exports" / f"{name}.zip"
    tmp = zp.with_suffix(".tmp")
    with zipfile.ZipFile(tmp, "w") as z:
        for f in sorted(stage.rglob("*")):
            if f.is_file():
                comp = zipfile.ZIP_STORED if f.suffix.lower() in (".mp4", ".mp3", ".png", ".jpg", ".wav") else zipfile.ZIP_DEFLATED
                z.write(f, f"{name}/{f.relative_to(stage)}", compress_type=comp)
    tmp.replace(zp)
    shutil.rmtree(stage.parent)
    for h in hooks:
        write_srt([(c["s"], c["e"], " ".join(w["w"] for w in c["words"])) for c in renders[h]["captions"]], d / "exports" / f"{h}.srt")
    size = zp.stat().st_size
    proj.update(lambda p: p.update(package={"zip": proj.rel(zp), "size": size, "made": now_iso(), "clips": n_clips, "hooks": hooks}))
    return {"zip": str(zp), "mb": round(size / 1e6, 1), "clips": n_clips, "timelines": len(hooks)}
