"""Stages 1-3: read the reference, write the script, plan the elements.

analyse   fetch -> shots -> describe -> transcribe -> beats        (no generation spend)
script    copywriter rewrite -> separate fact check                  GATE 1: approve script
elements  cast roster -> elements plan (characters, locations, props, visual fit)
plates    location/prop plates + masters for new characters          (spend)
voices    voice auditions: every configured voice x speed            GATE 2: pick-voice + approve elements
Every stage skips work whose output already exists, so a failed run resumes where it stopped.
"""
from __future__ import annotations

import concurrent.futures as cf
import json
import pathlib
import re
import shutil
import urllib.request

from . import gen, llm, voice
from .core import ROOT, AgentTask, Media, Project, Stop, copy_into, log, now_iso, record_spend, require, run, spend_gate, step

STAGES = [("fetch", "Download the reference"), ("shots", "Find every cut"), ("describe", "Read every shot"),
          ("transcribe", "Transcribe the voiceover"), ("beats", "Map the beats")]


def stage_set(proj: Project, key: str, state: str, note: str = "") -> None:
    def fn(p):
        it = p.setdefault("intake", {"stages": {}})
        it.setdefault("stages", {})[key] = {"state": state, "note": note, "at": now_iso()}
        it["current"] = key if state == "running" else None
    proj.update(fn)


# ------------------------------------------------------------------ fetch

def fetch_reference(cfg: dict, source: str, dst: pathlib.Path) -> str:
    """A local file, a direct video URL, a Facebook Ad Library link (or an ad-library
    aggregator link whose id is 'm' + the Ad Library id), else yt-dlp."""
    m = Media(cfg)
    raw = dst.with_suffix(".src")
    src = source.strip()
    local = pathlib.Path(src).expanduser()
    if local.exists():
        shutil.copy(local, raw)
    elif re.search(r"facebook\.com/ads/library|/ad/m\d+", src):
        mm = re.search(r"[?&]id=(\d+)", src) or re.search(r"/ad/m(\d+)", src)
        if not mm:
            raise Stop("Couldn't find the ad id in that link")
        out = run(["node", ROOT / "scripts" / "fbad.mjs", mm.group(1)], timeout=180, cwd=ROOT / "scripts")
        vurl = json.loads(out.strip().splitlines()[-1]).get("url")
        if not vurl:
            raise Stop("The Ad Library page had no video for that ad (taken down, an image ad, or the bot check changed). "
                       "Download the video by hand and pass the file instead.")
        _download(vurl, raw)  # signed links expire: download now, never store the link
    elif src.startswith("http"):
        try:
            _download(src, raw, need_video=True)
        except Exception:
            run(["yt-dlp", "-f", "mp4/best", "-o", str(raw), "--no-playlist", src], timeout=900)
            if not raw.exists():
                cand = sorted(raw.parent.glob(raw.name + "*"))
                if not cand:
                    raise Stop("Couldn't download that link (direct, then yt-dlp). Pass the video file instead.")
                cand[0].rename(raw)
    else:
        raise Stop(f"Not a file or a link: {source}")
    if not m.has_video(raw):
        raise Stop("That source has no video stream (an image ad?). The cloner needs a video ad.")
    m.ffmpeg("-i", raw, "-vf", f"scale={m.W}:-2,fps={m.FPS}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
             "-c:a", "aac", "-b:a", "160k", dst)
    raw.unlink(missing_ok=True)
    return source


def _download(url: str, dst: pathlib.Path, need_video: bool = False) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=600) as r:
        if need_video and not r.headers.get("Content-Type", "").startswith(("video", "application/octet-stream")):
            raise ValueError("not a video")
        dst.write_bytes(r.read())


def find_shots(m: Media, video: pathlib.Path, dur: float, work: pathlib.Path) -> list:
    """scdet at threshold 5 over-splits camera moves a little; the describe pass flags those.
    Threshold 10 missed real cuts. Cuts under 0.4 s apart are merged."""
    sc = work / "scenes.txt"
    m.ffmpeg("-i", video, "-vf", f"scdet=threshold=5,metadata=print:file={sc}", "-f", "null", "-")
    raw = [float(l.split("=")[1]) for l in sc.read_text().splitlines() if "lavfi.scd.time" in l]
    cuts: list = []
    for c in raw:
        if not cuts or c - cuts[-1] >= 0.4:
            cuts.append(c)
    b = [0.0] + [c for c in cuts if 0.3 < c < dur - 0.3] + [dur]
    return [{"id": f"S{i + 1:02d}", "start": round(b[i], 2), "end": round(b[i + 1], 2)} for i in range(len(b) - 1)]


# ------------------------------------------------------------------ analyse

def analyse(proj: Project) -> dict:
    cfg = proj.cfg
    m = Media(cfg)
    d = proj.dir
    p = proj.load()
    work = proj.work("intake")
    cur = None
    try:
        cur = "fetch"
        if not (d / "reference.mp4").exists():
            stage_set(proj, cur, "running")
            fetch_reference(cfg, p["reference"]["source"], d / "reference.mp4")
        dur = round(m.probe(d / "reference.mp4"), 2)
        proj.update(lambda p: p["reference"].update(duration=dur))
        stage_set(proj, cur, "done", f"{dur:.0f}s")

        cur = "shots"
        sj = work / "shots_in.json"
        if not sj.exists():
            stage_set(proj, cur, "running")
            shots = find_shots(m, d / "reference.mp4", dur, work)
            (d / "frames").mkdir(exist_ok=True)
            for s in shots:
                pad = min(0.15, (s["end"] - s["start"]) / 4)
                for k, tt in (("a", s["start"] + pad), ("b", s["end"] - pad)):
                    m.ffmpeg("-ss", f"{tt:.2f}", "-i", d / "reference.mp4", "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "4",
                             d / "frames" / f"{s['id']}{k}.jpg")
                s["first_frame"], s["last_frame"] = f"frames/{s['id']}a.jpg", f"frames/{s['id']}b.jpg"
            sj.write_text(json.dumps(shots, indent=1))
        shots = json.loads(sj.read_text())
        n_frames = len(list((d / "frames").glob("S*.jpg")))
        if n_frames != 2 * len(shots):  # a silent copy failure once fed an LLM zero frames
            raise RuntimeError(f"expected {2 * len(shots)} frames, found {n_frames}")
        stage_set(proj, cur, "done", f"{len(shots)} shots")

        cur = "describe"
        if not (work / "shots_out.json").exists():
            stage_set(proj, cur, "running")
            (work / "shots_out.json").write_text(json.dumps(describe(proj, shots, work), indent=1))
        desc = {x["id"]: x for x in json.loads((work / "shots_out.json").read_text())}
        stage_set(proj, cur, "done")

        cur = "transcribe"
        if not (work / "ref_words.json").exists():
            stage_set(proj, cur, "running")
            mp3 = work / "ref.mp3"
            m.ffmpeg("-i", d / "reference.mp4", "-vn", "-ac", "1", "-ar", "22050", "-b:a", "96k", mp3)
            words = voice.transcribe(cfg, mp3, work)
            (work / "ref_words.json").write_text(json.dumps(words))
            segs, cs = [], []
            for w in words:
                cs.append(w)
                if re.search(r"[.?!]$", w["w"]) or len(cs) >= 18:
                    segs.append({"start": cs[0]["s"], "end": cs[-1]["e"], "text": " ".join(x["w"] for x in cs)})
                    cs = []
            if cs:
                segs.append({"start": cs[0]["s"], "end": cs[-1]["e"], "text": " ".join(x["w"] for x in cs)})
            (work / "ref_transcript.json").write_text(json.dumps(segs, indent=1))
        words = json.loads((work / "ref_words.json").read_text())
        if not words:
            raise Stop("No voiceover found in the reference: the cloner needs a narrated ad")
        stage_set(proj, cur, "done", f"{len(words)} words")

        cur = "beats"
        (work / "shots.json").write_text(json.dumps(
            [{**s, **{k: v for k, v in desc.get(s["id"], {}).items() if k != "id"}} for s in shots], indent=1))
        stage_set(proj, cur, "running")
        llm.task(cfg, work, "beats", ["beats.json", "meta.json"],
                 inputs=["ref_transcript.json", "ref_words.json", "shots.json"])
        beats = llm.read_json(work / "beats.json")
        meta = llm.read_json(work / "meta.json")
        _check_beats(beats, shots)
        stage_set(proj, cur, "done", f"{len(beats)} beats · {meta.get('brand', '')}")
    except AgentTask:
        if cur:
            stage_set(proj, cur, "waiting", "agent task")
        raise
    except Exception as e:
        if cur:
            stage_set(proj, cur, "error", str(e)[:300])
        raise

    shots_full = []
    beat_of = {sid: b["id"] for b in beats for sid in b["shots"]}
    for s in shots:
        ds = desc.get(s["id"], {})
        shots_full.append({"id": s["id"], "start": s["start"], "end": s["end"], "beat": beat_of.get(s["id"]),
                           "description": ds.get("description", ""), "shot_type": ds.get("shot_type", "other"),
                           "same_take": bool(ds.get("same_scene_as_previous")), "missed_cut": bool(ds.get("second_scene_inside")),
                           "transition": ds.get("enters_with_transition", "none"), "first": s["first_frame"], "last": s["last_frame"]})
    wpm = round(len(words) / max(dur, 1) * 60)

    def fin(p):
        p["title"] = p["title"] if p["title"] != "New clone" else f"{meta.get('brand', 'Reference')} {meta.get('title', 'ad')} -> {p['product']['name']}"
        p["reference"].update(brand=meta.get("brand", "Reference"), shots=len(shots), wpm=wpm, meta=meta)
        p["shots"] = shots_full
        p["beats"] = [{**b, "new_vo": "", "new_words": 0} for b in beats]
        p["ref_words"] = words
        step(p, "reference").update(status="done", note=f"{len(shots)} shots, {len(beats)} beats, {len(words)} words, {wpm} WPM")
        step(p, "script").update(status="ready", note="Run `script`.")
        p["intake"]["done"] = True
    proj.update(fin)
    return {"shots": len(shots), "beats": len(beats), "words": len(words), "wpm": wpm}


def describe(proj: Project, shots: list, work: pathlib.Path) -> list:
    """Each shot is read from its own first + last frame. Sending the whole video misplaced
    content by up to 2 shots; one answer covering ~50 shots drifted ids. So: frames per shot,
    batches (llm.vision_batch, 0 = all at once for agents that read files themselves), exact-id
    validation, one retry per batch."""
    cfg = proj.cfg
    size = int(cfg["llm"].get("vision_batch") or 0) or len(shots)
    out: list = []
    for bi in range(0, len(shots), size):
        batch = shots[bi:bi + size]
        bw = work / "describe" / f"batch_{bi // size + 1:02d}"
        bw.mkdir(parents=True, exist_ok=True)
        (bw / "frames").mkdir(exist_ok=True)
        imgs = []
        for s in batch:
            for k in ("first_frame", "last_frame"):
                shutil.copy(proj.dir / s[k], bw / "frames" / pathlib.Path(s[k]).name)
                imgs.append("frames/" + pathlib.Path(s[k]).name)
        (bw / "shots_in.json").write_text(json.dumps(batch, indent=1))
        ids = [s["id"] for s in batch]
        for attempt in range(2):
            llm.task(cfg, bw, "describe", ["shots_out.json"], {"n": len(batch), "first": ids[0], "last": ids[-1]},
                     inputs=["shots_in.json"], images=imgs)
            got = llm.read_json(bw / "shots_out.json")
            if [x.get("id") for x in got] == ids:
                break
            log(f"describe batch {bi // size + 1}: ids {[x.get('id') for x in got]} != {ids}, retrying")
            (bw / "shots_out.json").unlink()
        else:
            raise RuntimeError(f"describe: ids still wrong for {ids[0]}..{ids[-1]} after a retry")
        out += got
    return out


def _check_beats(beats: list, shots: list) -> None:
    ids = [s["id"] for s in shots]
    seen = [sid for b in beats for sid in b["shots"]]
    if seen != ids:
        raise RuntimeError(f"beats.json must place every shot exactly once, in order (missing {set(ids) - set(seen) or '-'}, "
                           f"extra/out of order {[x for x in seen if x not in ids] or '-'}). Delete work/intake/beats.json and re-run.")


# ------------------------------------------------------------------ script

def product_files(proj: Project, dst: pathlib.Path) -> bool:
    pd = proj.product_dir()
    dst.mkdir(parents=True, exist_ok=True)
    for f in ["PRODUCT.md", "SAYABLE.md", "LABEL.md", "PAGE.md"]:
        if (pd / f).exists():
            shutil.copy(pd / f, dst / f)
    return (dst / "SAYABLE.md").exists()


def script(proj: Project) -> dict:
    cfg = proj.cfg
    p = proj.load()
    require(p, "reference", "the reference must be analysed")
    src = proj.work("intake")
    work = proj.work("script")
    for f in ["beats.json", "ref_transcript.json"]:
        shutil.copy(src / f, work / f)
    has_say = product_files(proj, work / "product")
    meta = p["reference"].get("meta") or {}
    n_hooks = int(cfg.get("hooks", 4))
    facts = ("product/PRODUCT.md, product/PAGE.md (if present), or a line ticked [x] in product/SAYABLE.md (close paraphrases are fine)"
             if has_say else "product/PRODUCT.md or product/PAGE.md (if present)")
    llm.task(cfg, work, "script", ["script.md"], {
        "product": p["product"]["name"], "brand": meta.get("brand", "a competitor"), "their_product": meta.get("product", "their product"),
        "sayable_line": "- product/SAYABLE.md: the outcome lines the brand stands behind. Only lines ticked [x] count.\n" if has_say else "",
        "fact_sources": facts, "n_hooks": n_hooks, "copywriter": cfg["copywriter"].get("name", "the copywriter")},
        inputs=["beats.json", "ref_transcript.json", "product/PRODUCT.md", "product/PAGE.md", "product/SAYABLE.md"], persona=True)
    sec, _ = parse_script((work / "script.md").read_text())
    missing = [b["id"] for b in p["beats"] if b["id"] not in sec] + [f"H{i}" for i in range(2, n_hooks + 1) if f"H{i}" not in sec]
    if missing:
        (work / "script.md").rename(work / "script.rejected.md")
        raise RuntimeError(f"The script is missing sections {', '.join(missing)}; re-run `script`")
    llm.task(cfg, work, "check", ["flags.json"], {
        "sayable_check": ", and the lines ticked [x] in product/SAYABLE.md (close paraphrases of a ticked line are allowed; "
                         "unticked [ ] lines are NOT allowed)" if has_say else ""},
        inputs=["script.md", "product/PRODUCT.md", "product/PAGE.md", "product/SAYABLE.md"])
    flags = llm.read_json(work / "flags.json")
    if not (proj.dir / "script.md").exists():
        shutil.copy(work / "script.md", proj.dir / "script.md")
    note = (f"{len(flags)} fact flags. Edit script.md in the project folder if needed, then `approve script`."
            + ("" if has_say else " No SAYABLE.md for this product: facts only, expect a flatter script."))
    proj.update(lambda p: (p.update(flags=flags), step(p, "script").update(status="review", note=note)))
    return {"flags": len(flags), "script": str(proj.dir / "script.md")}


def parse_script(md: str) -> tuple:
    sec = {k: v.strip() for k, v in re.findall(r"###\s*(B\d\d|H\d)[^\n]*\n(.*?)\n\s*Words:", md, re.S)}
    brief = md.split("## Brief", 1)[1].split("\n## ", 1)[0].strip() if "## Brief" in md else ""
    return sec, brief


def approve_script(proj: Project) -> dict:
    """GATE 1. The editable script.md in the project folder is the truth from here on."""
    p = proj.load()
    sec, brief = parse_script((proj.dir / "script.md").read_text())
    missing = [b["id"] for b in p["beats"] if b["id"] not in sec]
    if missing:
        raise Stop(f"script.md is missing {', '.join(missing)} (keep the '### B01 ...' headings and 'Words: N' lines)")
    sec["H1"] = sec[p["beats"][0]["id"]]  # H1 is the body's own opening beat; H2.. replace it

    def fn(p):
        for b in p["beats"]:
            b["new_vo"] = sec[b["id"]]
            b["new_words"] = len(sec[b["id"]].split())
        p["hooks"] = [{"id": h, "text": sec[h], "words": len(sec[h].split())} for h in sorted((k for k in sec if k.startswith("H")), key=lambda x: int(x[1:]))]
        p["brief"] = brief
        step(p, "script").update(status="done", note=f"{len(p['beats'])} beats + {len(p['hooks'])} hooks approved")
        if step(p, "elements")["status"] == "todo":
            step(p, "elements").update(status="ready", note="Run `elements`.")
        p.pop("vo_final", None)  # a changed script invalidates the read
    q = proj.update(fn)
    return {"approved": "script", "beats": len(q["beats"]), "hooks": len(q["hooks"])}


# ------------------------------------------------------------------ elements

def roster_md(proj: Project) -> str:
    """The cast the elements step may use. Without a cast library, new characters are invented
    (and get a generated master in `plates`)."""
    p = proj.load()
    rf = proj.cast_dir() / "roster.json"
    if not rf.exists():
        return ("# Cast\nNo cast library. Create every character new: set \"cast\" to \"NEW\" and write a full \"look\" "
                "(age, ethnicity, build, hair, face, wardrobe) detailed enough to render the same person every time.")
    roster = json.loads(rf.read_text())
    lock = p["product"]["name"]
    one = proj.cfg["cast"].get("one_product_per_face", True)
    line = lambda r: f"- {r['code']} {r['name']}: {r.get('casting_call', '')} ({r.get('gender', '')}, {r.get('age_band', '')})"
    if not one:
        return "# Cast available\n" + "\n".join(line(r) for r in roster) + "\n\nIf nobody fits a role, set cast to NEW and write a full look."
    mine = [r for r in roster if (r.get("product_lock") or "") == lock and r.get("set") != "novelty"]
    free = [r for r in roster if not r.get("product_lock") and r.get("set") != "novelty"]
    nov = [r for r in roster if r.get("set") == "novelty"]
    return "\n".join([f"# Cast available for {lock}",
                      "Rule: one face = one product. LOCKED TO THIS PRODUCT can be used freely. UNLOCKED can be used, but set "
                      "needs_lock true (the user locks them). Novelty cast is exempt. Anyone locked to another product is not "
                      "listed and cannot be used. If nobody fits, set cast to NEW and write a full look.",
                      "", f"## Locked to {lock}"] + [line(r) for r in mine] + ["", "## Unlocked"] + [line(r) for r in free] +
                     ["", "## Novelty (any product)"] + [line(r) for r in nov])


def elements(proj: Project) -> dict:
    cfg = proj.cfg
    p = proj.load()
    require(p, "script", "elements follow the approved script")
    work = proj.work("elements")
    shutil.copy(proj.dir / "work" / "intake" / "shots.json", work / "shots.json")
    shutil.copy(proj.dir / "work" / "intake" / "beats.json", work / "beats.json")
    shutil.copy(proj.dir / "script.md", work / "script.md")
    (work / "roster.md").write_text(roster_md(proj))
    pd = proj.product_dir()
    (work / "product.md").write_text("\n\n".join((pd / f).read_text() for f in ["PRODUCT.md", "LABEL.md"] if (pd / f).exists()))
    llm.task(cfg, work, "elements", ["elements.json"], inputs=["shots.json", "beats.json", "script.md", "roster.md", "product.md"])
    el = llm.read_json(work / "elements.json")
    ids = [s["id"] for s in p["shots"]]
    if [x["shot"] for x in el["shot_plan"]] != ids:
        (work / "elements.json").rename(work / "elements.rejected.json")
        raise RuntimeError("elements.json shot_plan must list every shot once, in order; re-run `elements`")

    roster = {r["code"]: r for r in json.loads((proj.cast_dir() / "roster.json").read_text())} if (proj.cast_dir() / "roster.json").exists() else {}
    cast: dict = {}
    for c in el["characters"]:
        code = (c.get("cast") or "NEW").split()[0]
        if code == "NEW":
            code = f"NEW-{c['id']}"
        r = roster.get(code, {})
        if code not in cast:
            cast[code] = {"code": code, "name": r.get("name") or c.get("look", "")[:40] or c["id"],
                          "new": code.startswith("NEW-"), "look": c.get("look", ""),
                          "locked": code.startswith("NEW-") or r.get("set") == "novelty" or r.get("product_lock") == p["product"]["name"]
                          or not cfg["cast"].get("one_product_per_face", True), "roles": []}
        cast[code]["roles"].append({"char": c["id"], "ref_shots": c.get("ref_shots", []), "ref_description": c.get("ref_description", ""),
                                    "wardrobe": c.get("wardrobe", ""), "why": c.get("why", "")})
    plan = {x["shot"]: x for x in el["shot_plan"]}
    fit = {x["shot"]: x for x in el.get("visual_fit", [])}
    decisions = []
    need = [c["name"] for c in cast.values() if not c["locked"]]
    if need:
        decisions.append({"id": "locks", "q": f"Lock {', '.join(need)} to {p['product']['name']}?",
                          "detail": "Under the one-face-one-product rule this is permanent. Record it in library/cast/roster.json."})
    heavy = [f"{c['name']} plays {len(c['roles'])} people" for c in cast.values() if len(c["roles"]) > 3]
    if heavy:
        decisions.append({"id": "reuse", "q": "; ".join(heavy), "detail": "Accept, or add cast and re-run `elements`."})

    def fn(p):
        for s in p["shots"]:
            s["plan"], s["fit"] = plan.get(s["id"]), fit.get(s["id"])
        p.update(cast=list(cast.values()), locations=el["locations"], props=el["props"],
                 product_shots=el.get("product_shots", []), decisions=p.get("decisions", []) + decisions)
        n_bad = sum(1 for x in el.get("visual_fit", []) if x.get("verdict") != "fits")
        step(p, "elements").update(status="ready", note=f"{len(cast)} cast, {len(el['locations'])} locations, {n_bad} shots replaced. "
                                                        "Run `plates`, then review and `approve elements`.")
    proj.update(fn)
    return {"cast": len(cast), "new_characters": sum(1 for c in cast.values() if c["new"]), "locations": len(el["locations"]),
            "props": len(el["props"]), "doesnt_fit": sum(1 for x in el.get("visual_fit", []) if x.get("verdict") != "fits")}


def plates(proj: Project, yes: bool) -> dict:
    """Location plates, up to 3 hero props, and a master portrait for every NEW character."""
    cfg = proj.cfg
    m = Media(cfg)
    p = proj.load()
    d = proj.dir
    jobs = []
    for l in p["locations"]:
        g = any(k in (l["name"] + l["description"]).lower() for k in ["3d", "render", "graphic", "flat", "animation"])
        prompt = (f"Vertical {cfg['format']['aspect']} frame. {l['description']} Empty frame, no text, no letters, no logos, no people." if g else
                  f"Vertical {cfg['format']['aspect']} photo taken on a phone camera, natural light, realistic, slightly imperfect framing. "
                  f"EMPTY location reference plate: no people, no hands, nobody in frame; no text, no logos, no product packaging. {l['description']}")
        jobs.append(("plate", d / "src" / "locations" / f"{l['id']}.png", prompt))
    for x in [x for x in p["props"] if x.get("render")][:3]:
        jobs.append(("plate", d / "src" / "props" / f"{x['id']}.png",
                     f"One single photograph, not a collage. Vertical realistic close-up on a neutral surface, soft daylight: "
                     f"{x['description']} No text, no logos, no people, no hands."))
    for c in p["cast"]:
        if c.get("new"):
            jobs.append(("character", d / "cast" / c["code"] / "master.png",
                         f"Photoreal portrait, chest up, facing camera, neutral background, soft even light, natural skin texture. "
                         f"{c['look']} Plain clothing with no logos or text."))
    todo = [j for j in jobs if not j[1].exists()]
    u = cfg["spend"]["unit_costs"]
    spend_gate(proj, f"{len(todo)} reference images ({sum(1 for j in todo if j[0] == 'character')} new characters)",
               sum(u.get(k, 8) for k, _, _ in todo), yes)
    credits, made = 0.0, 0

    def one(j):
        kind, out, prompt = j
        c = gen.generate(cfg, kind, out, prompt=prompt)
        tmp = out.with_suffix(".real.png")
        m.ffmpeg("-i", out, tmp)  # vendors hand back WEBP/JPEG named .png
        tmp.replace(out)
        return c
    with cf.ThreadPoolExecutor(int(cfg["generation"].get("parallel", 3))) as ex:
        for f in cf.as_completed([ex.submit(one, j) for j in todo]):
            try:
                credits += f.result()
                made += 1
            except Exception as e:
                log("plate failed:", str(e)[:200])
    record_spend(proj, "plates", credits, f"{made} images")
    missing = [j[1].name for j in jobs if not j[1].exists()]
    proj.update(lambda p: step(p, "elements").update(status="review", note=f"Plates done ({len(jobs) - len(missing)}/{len(jobs)}). "
                                                                             "Review cast, locations, props, then `approve elements`."))
    return {"made": made, "missing": missing, "credits": round(credits, 1)}


# ------------------------------------------------------------------ voices

def voices(proj: Project) -> dict:
    """Auditions: every configured voice for the narrator's gender, body + every hook, at each speed.
    Faster speeds are a pitch-safe atempo of the same read (a reference narrator often reads faster
    than any TTS voice's natural pace)."""
    cfg = proj.cfg
    m = Media(cfg)
    p = proj.load()
    require(p, "script", "voices read the approved script")
    gender = (p["reference"].get("meta") or {}).get("narrator_gender", "male")
    pool = cfg["voice"].get("voices", {}).get(gender) or cfg["voice"].get("voices", {}).get("any") or []
    if not pool:
        raise Stop(f"No voices for '{gender}' in config voice.voices")
    body = " ".join(b["new_vo"] for b in p["beats"])
    parts = [("body", body)] + [(h["id"], h["text"]) for h in p["hooks"] if h["id"] != "H1"]
    out = []
    for v in pool:
        slug = re.sub(r"\W+", "-", v["name"].lower()).strip("-")
        items = []
        for part, text in parts:
            f = proj.dir / "vo" / f"{part}_{slug}.mp3"
            if not f.exists():
                log(f"recording {v['name']}: {part}")
                voice.tts(cfg, v["id"], text, f)
            items.append((part, f))
        for speed in cfg["voice"].get("speeds", ["1.0"]):
            its = []
            for part, f in items:
                g = f if speed in ("1.0", "1") else f.with_name(f"{f.stem}_x{speed}.mp3")
                if not g.exists():
                    m.ffmpeg("-i", f, "-filter:a", f"atempo={speed}", "-b:a", "192k", g)
                its.append({"part": part, "file": proj.rel(g), "duration": round(m.probe(g), 2)})
            out.append({"voice": v["name"], "speed": speed, "items": its})
    ref = p["reference"]["duration"]

    def fn(p):
        p["vo"] = out
        bodies = ", ".join(f"{o['voice']} x{o['speed']}: {o['items'][0]['duration']:.0f}s" for o in out)
        step(p, "voiceover").update(status="review", note=f"Reference body {ref:.0f}s at {p['reference']['wpm']} WPM. Takes: {bodies}. "
                                                         "Pick one with `pick-voice`.")
    proj.update(fn)
    return {"takes": len(out)}
