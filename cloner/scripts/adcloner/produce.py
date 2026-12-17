"""Stages 4-6: lock the voice, draw start frames, animate, match shots to words, music.

pick-voice  copy the chosen take, exact word timings               (after GATE 2)
frames      LLM writes start-frame + motion prompts, image model draws them   (spend) GATE 3
clips       image-to-video from each approved start frame           (spend, ~80% of the cost)
retime      LLM assigns every shot its first word: by MEANING first, then reference rhythm
audio       optional: an audio-capable LLM listens to the reference's music beds
music       two beds (tension -> sales at the product reveal)       (spend)
"""
from __future__ import annotations

import concurrent.futures as cf
import json
import math
import re
import shutil

from . import gen, llm, voice
from .core import Media, Project, Stop, log, now_iso, record_spend, require, spend_gate, step

TALK = r"\b(speak|speaks|speaking|talk|talks|talking|says|saying|mouths|mid-sentence|mid-word|chats|chatting|tells)\b"


def strip_talk(text: str) -> str:
    """Video models obey 'speaking' in a prompt over an appended 'nobody talks'. Remove the
    sentences that ask for speech; don't just add a negation."""
    keep = [x for x in re.split(r"(?<=[.!?;])\s+", text) if not re.search(TALK, x, re.I)]
    return " ".join(keep)


def narrated(p: dict) -> bool:
    return not (p["reference"].get("meta") or {}).get("on_screen_speaker")


# ------------------------------------------------------------------ voice

def beat_word_ranges(p: dict) -> list:
    out, i = [], 0
    for b in p["beats"]:
        n = len(b["new_vo"].split())
        out.append((b["id"], i, i + n - 1))
        i += n
    return out


def pick_voice(proj: Project, voice_name: str, speed: str) -> dict:
    cfg = proj.cfg
    m = Media(cfg)
    p = proj.load()
    opt = next((o for o in p["vo"] if o["voice"] == voice_name and o["speed"] == speed), None)
    if not opt:
        raise Stop(f"No take '{voice_name}' at x{speed}. Takes: " + ", ".join(f"{o['voice']} x{o['speed']}" for o in p["vo"]))
    work = proj.work("vo")
    files, durs, words, how = {}, {}, {}, "exact"
    texts = {"body": " ".join(b["new_vo"] for b in p["beats"]), **{h["id"]: h["text"] for h in p["hooks"]}}
    for it in opt["items"]:
        dst = proj.dir / "vo" / f"final_{it['part']}.mp3"
        shutil.copy(proj.path(it["file"]), dst)
        files[it["part"]] = proj.rel(dst)
        durs[it["part"]] = round(m.probe(dst), 2)
        log(f"word timings: {it['part']}")
        words[it["part"]], how = voice.align(cfg, dst, texts[it["part"]], work)
    body = words["body"]
    rng = beat_word_ranges(p)
    if len(body) != rng[-1][2] + 1:
        log(f"warning: aligner returned {len(body)} words for a {rng[-1][2] + 1}-word script")
    beats = [{"id": bid, "start": round(body[min(a, len(body) - 1)]["s"] if k else 0.0, 2),
              "end": round(body[min(rng[k + 1][1], len(body) - 1)]["s"] if k + 1 < len(rng) else durs["body"], 2)}
             for k, (bid, a, c) in enumerate(rng)]
    (work / "align.json").write_text(json.dumps({"vo": words, "ref": p.get("ref_words") or [], "how": how}))

    def fn(p):
        for k in ("renders", "cuts", "timeline", "package"):  # a new take invalidates every cut
            p.pop(k, None)
        p["vo_final"] = {"voice": voice_name, "speed": speed, "files": files, "durations": durs, "timing": how,
                         "duration": durs["body"], "beats": beats}
    proj.update(fn)
    return {"duration": durs["body"], "words": len(body), "timing": how}


def align_data(proj: Project) -> dict:
    f = proj.dir / "work" / "vo" / "align.json"
    if not f.exists():
        raise Stop("No word timings yet: run `pick-voice` first")
    return json.loads(f.read_text())


# ------------------------------------------------------------------ frames

def ensure_prompts(proj: Project, ids: list) -> dict:
    cfg = proj.cfg
    pf = proj.dir / "work" / "prompts" / "prompts.json"
    have = json.loads(pf.read_text()) if pf.exists() else {}
    missing = [i for i in ids if i not in have]
    if not missing:
        return have
    p = proj.load()
    work = proj.work("prompts", "run_" + "_".join(missing[:2]) + f"_{len(missing)}")
    (work / "cast").mkdir(exist_ok=True)
    chars = {}
    for c in p["cast"]:
        for r in c["roles"]:
            chars[r["char"]] = {"cast": c["code"], "name": c["name"], "wardrobe": r["wardrobe"], "look": c.get("look", "")}
        sheet = proj.cast_dir() / c["code"] / "CHARACTER.md"
        if sheet.exists():
            shutil.copy(sheet, work / "cast" / f"{c['code']}.md")
    sel = []
    for s in p["shots"]:
        if s["id"] in missing:
            fit = s.get("fit") or {}
            sel.append({"id": s["id"], "beat": s["beat"], "seconds": round(s["end"] - s["start"], 2), "reference": s["description"],
                        "shot_type": s["shot_type"], "plan": s.get("plan"),
                        "replacement": fit.get("replacement") if fit and fit.get("verdict") != "fits" else None,
                        "director_notes": s.get("director_notes") or []})
    (work / "shots.json").write_text(json.dumps(sel, indent=1))
    (work / "characters.json").write_text(json.dumps(chars, indent=1))
    (work / "locations.json").write_text(json.dumps([{k: l.get(k) for k in ("id", "name", "description")} for l in p["locations"]], indent=1))
    (work / "props.json").write_text(json.dumps([{k: x.get(k) for k in ("id", "name", "description")} for x in p["props"]], indent=1))
    (work / "beats.json").write_text(json.dumps([{"id": b["id"], "role": b["role"], "our_vo": b["new_vo"]} for b in p["beats"]], indent=1))
    pd = proj.product_dir()
    (work / "product.md").write_text("\n\n".join((pd / f).read_text() for f in ["PRODUCT.md", "LABEL.md"] if (pd / f).exists()))
    talk_rule = ("NOBODY TALKS on screen: the voiceover is an off-screen narrator, so mouths stay closed or neutral "
                 "(drinking, swallowing, smiling are fine)." if narrated(p) else
                 "The reference has an on-screen speaker: only the character who speaks the line moves their mouth.")
    llm.task(cfg, work, "prompts", ["prompts.json"], {"aspect": cfg["format"]["aspect"], "talk_rule": talk_rule},
             inputs=["shots.json", "characters.json", "locations.json", "props.json", "beats.json", "product.md"])
    new = llm.read_json(work / "prompts.json")
    have.update({k: v for k, v in new.items() if k in missing})
    pf.parent.mkdir(parents=True, exist_ok=True)
    pf.write_text(json.dumps(have, indent=1))
    lost = [i for i in missing if i not in have]
    if lost:
        raise RuntimeError(f"The prompt step skipped {', '.join(lost)}")
    return have


def ref_paths(proj: Project, refs: dict) -> list:
    d = proj.dir
    out = []
    for code in refs.get("cast") or []:
        f = proj.cast_master(code)
        if f:
            out.append(f)
    if refs.get("product"):
        pk = proj.product_dir() / "pack.png"
        if pk.exists():
            out.append(pk)
    loc = refs.get("location")
    if loc and (d / "src" / "locations" / f"{loc}.png").exists():
        out.append(d / "src" / "locations" / f"{loc}.png")
    for pr in (refs.get("props") or [])[:2]:
        f = d / "src" / "props" / f"{pr}.png"
        if f.exists():
            out.append(f)
    return out[:8]


def gen_frame(proj: Project, sid: str, pr: dict, note: str | None) -> dict:
    m = Media(proj.cfg)
    d = proj.dir
    (d / "gen").mkdir(exist_ok=True)
    ver = 1 + max([int(x.group(1)) for f in (d / "gen").glob(f"{sid}_f*.png") if (x := re.search(r"_f(\d+)\.png$", f.name))] or [0])
    p = proj.load()
    base = strip_talk(pr["image_prompt"]) if narrated(p) else pr["image_prompt"]
    s = next(x for x in p["shots"] if x["id"] == sid)
    director = " ".join(s.get("director_notes") or [])
    prompt = (base + (" Lips closed or a closed-mouth smile; nobody is speaking." if narrated(p) else "")
              + (f" CREATIVE DIRECTOR'S DIRECTION (must hold): {director}" if director else "")
              + (f" EDITOR NOTE, takes priority: {note}" if note else ""))
    out = d / "gen" / f"{sid}_f{ver}.png"
    credits = gen.generate(proj.cfg, "image", out, prompt=prompt, refs=ref_paths(proj, pr.get("refs") or {}))
    tmp = d / "gen" / f"{sid}_f{ver}.real.png"
    m.ffmpeg("-i", out, tmp)  # vendors hand back WEBP named .png
    tmp.replace(out)
    jpg = d / "gen" / f"{sid}_f{ver}.jpg"
    m.thumb(out, jpg)
    return {"image": proj.rel(jpg), "full": proj.rel(out), "version": ver, "prompt": prompt,
            "motion": pr.get("motion_prompt", ""), "refs": pr.get("refs"), "credits": credits, "made": now_iso()}


def frames(proj: Project, yes: bool, shots: list | None = None, note: str | None = None, notes: dict | None = None) -> dict:
    cfg = proj.cfg
    p = proj.load()
    require(p, "elements", "frames are built from the approved cast, locations and product")
    ids = shots or [s["id"] for s in p["shots"]]
    spend_gate(proj, f"{len(ids)} start frames", len(ids) * cfg["spend"]["unit_costs"].get("image", 8), yes)
    prompts = ensure_prompts(proj, ids)
    done, fails, credits = 0, [], 0.0
    notes = notes or {}
    with cf.ThreadPoolExecutor(int(cfg["generation"].get("parallel", 3))) as ex:
        futs = {ex.submit(gen_frame, proj, sid, prompts[sid], notes.get(sid) or note): sid for sid in ids}
        for f in cf.as_completed(futs):
            sid = futs[f]
            try:
                fr = f.result()
                credits += float(fr.get("credits") or 0)

                def put(p, sid=sid, fr=fr):
                    s = next(x for x in p["shots"] if x["id"] == sid)
                    if s.get("frame"):
                        s.setdefault("frame_history", []).append(s["frame"])
                    s["frame"] = fr
                proj.update(put)
                done += 1
                log(f"frame {sid} ({done}/{len(ids)})")
            except Exception as e:
                fails.append(f"{sid}: {str(e)[:160]}")
    record_spend(proj, "frames", credits, f"{done} frames")
    if fails and not done:
        raise RuntimeError("; ".join(fails[:5]))
    return {"made": done, "failed": fails, "credits": round(credits, 1)}


# ------------------------------------------------------------------ clips

def slot_lengths(proj: Project, p: dict) -> dict:
    """Seconds each shot gets on OUR read: each beat's span shared among its shots in the
    reference's proportions (the clone mirrors the reference's pacing). After `retime`, the
    real segment lengths of the main cut win."""
    vf = p.get("vo_final")
    bt = {b["id"]: b for b in (vf["beats"] if vf else [])}
    out = {}
    for b in p["beats"]:
        sh = [s for s in p["shots"] if s["beat"] == b["id"]]
        ref_total = sum(s["end"] - s["start"] for s in sh) or 1
        span = (bt[b["id"]]["end"] - bt[b["id"]]["start"]) if b["id"] in bt else ref_total
        for s in sh:
            out[s["id"]] = span * (s["end"] - s["start"]) / ref_total
    for g in ((p.get("renders") or {}).get("H1") or {}).get("segments") or []:
        out[g["shot"]] = g["end"] - g["start"]
    return out


def gen_clip(proj: Project, sid: str, secs: float, note: str | None = None) -> dict:
    cfg = proj.cfg
    m = Media(cfg)
    d = proj.dir
    p = proj.load()
    s = next(x for x in p["shots"] if x["id"] == sid)
    fr = s.get("frame")
    if not fr:
        raise RuntimeError(f"{sid} has no start frame")
    (d / "clips").mkdir(exist_ok=True)
    ver = 1 + max([int(x.group(1)) for f in (d / "clips").glob(f"{sid}_c*.mp4") if (x := re.search(r"_c(\d+)\.mp4$", f.name))] or [0])
    out = d / "clips" / f"{sid}_c{ver}.mp4"
    lo, hi = gen.limits(cfg)
    dur = int(min(hi, max(lo, math.ceil(secs))))  # under the model minimum: render the minimum, trim in the cut
    motion = fr.get("motion") or "Subtle natural motion, slight handheld camera drift."
    if narrated(p):
        motion = strip_talk(motion) or "Subtle natural motion, slight handheld camera drift."
    director = " ".join(s.get("director_notes") or [])
    if note:
        motion = f"{note.strip()} {motion}"
    if director and director not in motion:
        motion = f"CREATIVE DIRECTOR'S DIRECTION FOR THIS SHOT (must happen): {director} {motion}"
    motion += ((" Nobody on screen talks: the voiceover is a narrator, so mouths stay closed or neutral." if narrated(p) else "")
               + " Keep the product label exactly as in the first frame. No text appears.")
    credits = gen.generate(cfg, "video", out, prompt=motion, image=proj.path(fr["full"]), duration=dur, timeout=2400)
    m.ffmpeg("-v", "error", "-i", out, "-f", "null", "-")  # a truncated download fails here, not in the cut
    poster = d / "clips" / f"{sid}_c{ver}.jpg"
    m.ffmpeg("-ss", "0.5", "-i", out, "-frames:v", "1", "-vf", "scale=360:-2", poster)
    return {"video": proj.rel(out), "poster": proj.rel(poster), "version": ver, "seconds": dur, "credits": credits,
            "frame_version": fr["version"], "made": now_iso(), "motion": motion}


def clips(proj: Project, yes: bool, shots: list | None = None, notes: dict | None = None, seconds: dict | None = None,
          director: bool = False) -> dict:
    cfg = proj.cfg
    p = proj.load()
    require(p, "storyboard", "clips cost most of the budget; approve the start frames first")
    ids = shots or [s["id"] for s in p["shots"] if s.get("frame")]
    slots = slot_lengths(proj, p)
    slots.update({k: float(v) for k, v in (seconds or {}).items()})
    lo, hi = gen.limits(cfg)
    est = sum(min(hi, max(lo, math.ceil(slots.get(i, lo)))) for i in ids) * cfg["spend"]["unit_costs"].get("clip_per_second", 6)
    spend_gate(proj, f"{len(ids)} clips", est, yes)
    notes = dict(notes or {})
    if director and notes:  # the creative director's own direction: pin the shot, keep the note forever
        def pin(p):
            for x in p["shots"]:
                if notes.get(x["id"]):
                    x["pinned"] = True
                    if notes[x["id"]] not in (x.get("director_notes") or []):
                        x.setdefault("director_notes", []).append(notes[x["id"]])
        proj.update(pin)
        notes = {}
    done, fails, credits = 0, [], 0.0
    with cf.ThreadPoolExecutor(int(cfg["generation"].get("clip_parallel", 6))) as ex:
        futs = {ex.submit(gen_clip, proj, sid, slots.get(sid, lo), notes.get(sid)): sid for sid in ids}
        for f in cf.as_completed(futs):
            sid = futs[f]
            try:
                c = f.result()
                credits += float(c.get("credits") or 0)

                def put(p, sid=sid, c=c):
                    s = next(x for x in p["shots"] if x["id"] == sid)
                    if s.get("clip"):
                        s.setdefault("clip_history", []).append(s["clip"])
                    s["clip"] = c
                proj.update(put)
                done += 1
                log(f"clip {sid} ({done}/{len(ids)})")
            except Exception as e:
                fails.append(f"{sid}: {str(e)[:160]}")
    record_spend(proj, "clips", credits, f"{done} clips")
    if fails and not done:
        raise RuntimeError("; ".join(fails[:5]))
    return {"made": done, "failed": fails, "credits": round(credits, 1)}


# ------------------------------------------------------------------ retime

def shows_of(s: dict) -> str:
    if s.get("fit") and s["fit"].get("verdict") != "fits" and s["fit"].get("replacement"):
        return s["fit"]["replacement"]
    pl = s.get("plan") or {}
    return ((pl.get("note") or "") + " | reference: " + s["description"]).strip(" |")


def normalize_timeline(entries: list, shot_ids: list, n_words: int) -> list:
    by = {e["shot"]: e for e in entries if e.get("shot") in shot_ids}
    out, last = [], -1
    for sid in shot_ids:
        e = by.get(sid) or {"shot": sid, "skip": True, "why": "not placed"}
        e = {"shot": sid, "w0": e.get("w0"), "skip": bool(e.get("skip")), "why": e.get("why", "")}
        if not e["skip"]:
            w0 = e["w0"]
            if not isinstance(w0, int) or w0 <= last or w0 >= n_words:
                e["skip"], e["why"] = True, (e["why"] + " (dropped: out of order)").strip()
            else:
                last = w0
        if e["skip"]:
            e["w0"] = None
        out.append(e)
    kept = [e for e in out if not e["skip"]]
    if kept:
        kept[0]["w0"] = 0
    return out


def retime(proj: Project, instruction: str | None = None) -> dict:
    cfg = proj.cfg
    p = proj.load()
    al = align_data(proj)
    words, ref = al["vo"]["body"], al.get("ref") or []
    ranges = beat_word_ranges(p)
    beat_of = {i: bid for bid, a, b in ranges for i in range(a, b + 1)}
    ratio = (words[-1]["e"] if words else 1) / (p["reference"]["duration"] or 1)
    work = proj.work("retime", now_iso().replace(":", "").replace("+", "_"))
    shots_in = []
    for s in p["shots"]:
        rw = [w["w"] for w in ref if s["start"] <= (w["s"] + w["e"]) / 2 < s["end"]]
        shots_in.append({"id": s["id"], "beat": s["beat"], "ref_seconds": round(s["end"] - s["start"], 2), "ref_words": " ".join(rw),
                         "shows": shows_of(s), "clip_seconds": (s.get("clip") or {}).get("seconds")})
    (work / "shots.json").write_text(json.dumps(shots_in, indent=1))
    (work / "words.json").write_text(json.dumps([{"i": i, "w": w["w"], "s": round(w["s"], 2), "beat": beat_of.get(i)} for i, w in enumerate(words)]))
    (work / "beats.json").write_text(json.dumps([{"id": b, "words": f"{a}-{c}", "role": next(x["role"] for x in p["beats"] if x["id"] == b)}
                                                  for b, a, c in ranges], indent=1))
    llm.task(cfg, work, "retime", ["timeline.json"], {
        "ratio": f"{ratio:.2f}",
        "extra": f"\nEXTRA INSTRUCTION FROM THE CREATIVE DIRECTOR (follow it): {instruction}\n" if instruction else ""},
        inputs=["shots.json", "words.json", "beats.json"])
    tl = llm.read_json(work / "timeline.json")
    body = normalize_timeline(tl.get("shots", []), [s["id"] for s in p["shots"]], len(words))
    sw = tl.get("music_switch_word")

    def put(p):
        t = p.setdefault("timeline", {})
        t["body"] = body
        if isinstance(sw, int) and 0 < sw < len(words):
            t["music_switch_word"] = sw
        t["retime_notes"] = tl.get("notes", "")
        t.setdefault("captions", {})
        t.setdefault("music", {"on": True, "volume": cfg["music"].get("volume", 0.15)})
    proj.update(put)
    return {"kept": sum(1 for e in body if not e["skip"]), "skipped": [e["shot"] for e in body if e["skip"]], "notes": tl.get("notes", "")}


# ------------------------------------------------------------------ music

def audio(proj: Project) -> dict:
    """What the reference SOUNDS like (beds and where they change). Frame-based analysis is
    deaf, so this is its own step. It needs an audio-capable model (llm.provider openai with an
    audio model, or an agent that can listen to an mp3); otherwise the agent writes
    {"unavailable": true} and music falls back to the config's house styles."""
    work = proj.work("audio")
    mp3 = proj.dir / "work" / "intake" / "ref.mp3"
    shutil.copy(mp3, work / "ref.mp3")
    llm.task(proj.cfg, work, "audio", ["audio.json"], audio=work / "ref.mp3")
    a = llm.read_json(work / "audio.json")
    proj.update(lambda p: p["reference"].update(audio=a))
    return {"music_beds": len(a.get("music") or []), "unavailable": bool(a.get("unavailable"))}


def music_styles(cfg: dict, p: dict) -> tuple:
    """Clones mirror the reference: tension bed = its opening bed, sales bed = its last bed."""
    segs = ((p["reference"].get("audio") or {}).get("music")) or []
    if not segs:
        return cfg["music"]["tension_style"], cfg["music"]["sales_style"], "config"
    segs = sorted(segs, key=lambda x: x.get("start", 0))
    sty = lambda s: ", ".join(x for x in [s.get("description"), s.get("genre"), s.get("tempo") and f"{s['tempo']} tempo",
                                          s.get("energy") and f"{s['energy']} energy", "no vocals, instrumental"] if x)
    return sty(segs[0]), sty(segs[-1]), "reference"


def music(proj: Project, yes: bool) -> dict:
    cfg = proj.cfg
    m = Media(cfg)
    p = proj.load()
    al = align_data(proj)
    words = al["vo"]["body"]
    swi = (p.get("timeline") or {}).get("music_switch_word")
    total = p["vo_final"]["durations"]["body"]
    sw = words[swi]["s"] if isinstance(swi, int) and swi < len(words) else total * 0.55
    spend_gate(proj, "2 music beds", 2 * cfg["spend"]["unit_costs"].get("music_bed", 10), yes)
    ts, ss, src = music_styles(cfg, p)
    (proj.dir / "music").mkdir(exist_ok=True)

    def bed(name, style, secs):
        raw = proj.dir / "music" / f"{name}_raw.mp3"
        c = gen.generate(cfg, "music", raw, prompt="[Instrumental]", style=style, seconds=int(min(360, max(30, secs))),
                         title=f"{proj.id} {name}")
        out = proj.dir / "music" / f"{name}.mp3"
        # music models open with silence or a slow intro that can't be prompted away: drop leading near-silence
        m.ffmpeg("-i", raw, "-af", "silenceremove=start_periods=1:start_threshold=-38dB:start_silence=0.05", out)
        return proj.rel(out), c
    with cf.ThreadPoolExecutor(2) as ex:
        ft, fs = ex.submit(bed, "tension", ts, sw + 15), ex.submit(bed, "sales", ss, total - sw + 15)
        (tension, c1), (sales, c2) = ft.result(), fs.result()
    record_spend(proj, "music", c1 + c2, "2 beds")

    def put(p):
        mm = p.setdefault("timeline", {}).setdefault("music", {"on": True, "volume": cfg["music"].get("volume", 0.15)})
        mm.update({"tension": tension, "sales": sales, "on": True, "styles_from": src, "styles": {"tension": ts, "sales": ss}})
    proj.update(put)
    return {"tension": tension, "sales": sales, "styles_from": src}
