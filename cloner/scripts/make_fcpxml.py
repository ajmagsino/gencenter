#!/usr/bin/env python3
"""
EDL -> DaVinci Resolve-importable FCPXML timeline (and, optionally, the ffmpeg rough cut
from the SAME EDL, so the two can never drift apart).

    python3 make_fcpxml.py EDL.json                      # -> the .fcpxml
    python3 make_fcpxml.py EDL.json --rough rough.mp4    # -> rough cut, same edit

The EDL is one JSON file and it is the single source of truth for the edit:

    {
      "project":   "DEMO - Example timeline",
      "event":     "DEMO",
      "fps": 24, "width": 1288, "height": 1608,
      "clip_dir":  "clips",
      "hold_dir":  "timeline",
      "audio":     "master.mp3",
      "audio_extra": [{"file": "vo/cta.mp3", "at": 110.76, "role": "dialogue"}],
      "edl": [[0.00, 1.95, "S01", 0.00], [1.95, 3.90, "S01", 2.60]]
    }

    edl rows are [t_in, t_out, clip, seek] in seconds of TIMELINE time, except `seek`,
    which is the in-point inside the source clip. Rows must tile: every t_out is the
    next t_in. Paths are relative to the JSON file.

Rules baked in, each one paid for on an earlier production run:

  * Boundaries are quantised to frames ONCE and each duration is derived from the next
    boundary, so 48 cuts tile with zero gap and zero accumulated drift.
  * Video assets are declared VIDEO-ONLY. Generated clips carry ambient audio (one Kling
    clip measured -29.5 dB, not silence) that would fight the song master.
  * A slot longer than its source becomes clip-at-native + a REAL still hold exported from
    the clip's last frame -- never a retime. It reads plainly in the NLE and is trimmable.
  * Source lengths are probed, not assumed, and every trim is checked against them.
"""
import argparse, json, os, subprocess, sys, urllib.parse
import xml.etree.ElementTree as ET


def die(msg):
    sys.exit(f"FAIL: {msg}")


def probe(path, stream="v"):
    """Duration in seconds of the first stream of type `stream`."""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", stream + ":0",
                        "-show_entries", "stream=duration", "-of", "csv=p=0", path],
                       capture_output=True, text=True)
    if r.returncode or not r.stdout.strip():
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                            "-of", "csv=p=0", path], capture_output=True, text=True)
    if r.returncode or not r.stdout.strip():
        die(f"cannot probe {path}")
    return float(r.stdout.strip())


def last_frame_still(clip_path, out_path, src_dur):
    """Export the clip's final frame as a PNG hold."""
    if os.path.exists(out_path):
        return out_path
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-sseof", "-0.2", "-i", clip_path,
                        "-update", "1", "-frames:v", "1", out_path], capture_output=True, text=True)
    if r.returncode or not os.path.exists(out_path):
        die(f"could not export hold still from {clip_path}\n{r.stderr[-800:]}")
    print(f"  exported hold still -> {os.path.relpath(out_path)}")
    return out_path


def build(cfg, root):
    fps = int(cfg.get("fps", 24))
    clip_dir = os.path.join(root, cfg.get("clip_dir", "clips"))
    hold_dir = os.path.join(root, cfg.get("hold_dir", "timeline"))
    edl = cfg["edl"]
    if not edl:
        die("empty edl")

    # --- source lengths, probed once per clip
    src_frames, src_path = {}, {}
    for _, _, clip, _ in edl:
        if clip in src_frames:
            continue
        p = os.path.join(clip_dir, clip if os.path.splitext(clip)[1] else clip + ".mp4")
        if not os.path.exists(p):
            die(f"missing source clip: {p}")
        src_path[clip] = p
        src_frames[clip] = round(probe(p) * fps)

    # --- quantise boundaries ONCE, derive durations from the next boundary
    bounds = [round(edl[0][0] * fps)] + [round(b * fps) for _, b, _, _ in edl]
    shots = []
    for i, (_, _, clip, seek) in enumerate(edl):
        shots.append({"clip": clip, "offset": bounds[i], "dur": bounds[i + 1] - bounds[i],
                      "start": round(float(seek) * fps), "still": False})

    # --- a slot longer than its source becomes native + a real still hold
    out = []
    for s in shots:
        avail = src_frames[s["clip"]] - s["start"]
        if avail <= 0:
            die(f"{s['clip']} seek {s['start']}f is past the end of a "
                f"{src_frames[s['clip']]}f source")
        if s["dur"] > avail:
            hold = s["dur"] - avail
            still = last_frame_still(src_path[s["clip"]],
                                     os.path.join(hold_dir, f"{s['clip']}_hold.png"),
                                     src_frames[s["clip"]] / fps)
            out.append({**s, "dur": avail})
            out.append({"clip": s["clip"] + "_hold", "offset": s["offset"] + avail,
                        "dur": hold, "start": 0, "still": True, "path": still})
            print(f"  {s['clip']}: slot exceeds source by {hold}f "
                  f"({hold/fps:.2f}s) -> still hold, not a retime")
        else:
            out.append(s)
    shots = out

    # --- integrity: contiguous, in range, non-zero
    for i in range(len(shots) - 1):
        a, b = shots[i], shots[i + 1]
        if a["offset"] + a["dur"] != b["offset"]:
            die(f"gap/overlap at item {i+1}: {a['clip']} ends {a['offset']+a['dur']}f, "
                f"{b['clip']} starts {b['offset']}f")
    for s in shots:
        if s["dur"] <= 0:
            die(f"{s['clip']} has a {s['dur']}f duration -- two boundaries landed on one frame")
        if not s["still"] and s["start"] + s["dur"] > src_frames[s["clip"]]:
            die(f"{s['clip']} trim {s['start']}+{s['dur']} exceeds "
                f"{src_frames[s['clip']]}f source")
    total = shots[-1]["offset"] + shots[-1]["dur"]
    return shots, total, fps, src_path, src_frames


def write_fcpxml(cfg, root, shots, total, fps, src_path, out_path):
    W, H = int(cfg.get("width", 1288)), int(cfg.get("height", 1608))
    f = lambda n: f"{n}/{fps}s"
    url = lambda p: "file://" + urllib.parse.quote(os.path.abspath(p))

    fx = ET.Element("fcpxml", version="1.8")
    res = ET.SubElement(fx, "resources")
    ET.SubElement(res, "format", id="r1", name=f"FFVideoFormat{H}p{fps}",
                  frameDuration=f(1), width=str(W), height=str(H),
                  colorSpace="1-1-1 (Rec. 709)")

    aid, n = {}, 0
    for s in shots:
        if s["clip"] in aid:
            continue
        n += 1
        aid[s["clip"]] = f"a{n}"
        if s["still"]:
            ET.SubElement(res, "asset", id=aid[s["clip"]], name=s["clip"], src=url(s["path"]),
                          start="0s", duration="0s", format="r1",
                          hasVideo="1", videoSources="1")
        else:
            # hasAudio deliberately omitted -> video only
            ET.SubElement(res, "asset", id=aid[s["clip"]], name=s["clip"],
                          src=url(src_path[s["clip"]]), start="0s",
                          duration=f(round(probe(src_path[s["clip"]]) * fps)),
                          format="r1", hasVideo="1", videoSources="1")

    audio = []
    if cfg.get("audio"):
        audio.append({"file": cfg["audio"], "at": 0.0, "role": "music", "id": "aMaster"})
    for i, ex in enumerate(cfg.get("audio_extra", []), start=1):
        audio.append({"file": ex["file"], "at": float(ex.get("at", 0)),
                      "role": ex.get("role", "dialogue"), "id": f"aExtra{i}"})
    for a in audio:
        p = os.path.join(root, a["file"])
        if not os.path.exists(p):
            die(f"missing audio: {p}")
        a["frames"] = round(probe(p, "a") * fps)
        a["name"] = os.path.splitext(os.path.basename(p))[0]
        ET.SubElement(res, "asset", id=a["id"], name=a["name"], src=url(p), start="0s",
                      duration=f(a["frames"]), hasAudio="1", audioSources="1",
                      audioChannels="2", audioRate="48000")

    lib = ET.SubElement(fx, "library")
    ev = ET.SubElement(lib, "event", name=cfg.get("event", "MUSIC VIDEO"))
    pr = ET.SubElement(ev, "project", name=cfg.get("project", "music video"))
    sq = ET.SubElement(pr, "sequence", format="r1", duration=f(total), tcStart="0s",
                       tcFormat="NDF", audioLayout="stereo", audioRate="48k")
    spine = ET.SubElement(sq, "spine")

    for i, s in enumerate(shots):
        node = ET.SubElement(spine, "asset-clip", ref=aid[s["clip"]], name=s["clip"],
                             offset=f(s["offset"]), start=f(s["start"]),
                             duration=f(s["dur"]), format="r1", tcFormat="NDF")
        if i == 0:  # audio hangs off the first spine item, one lane down each
            for lane, a in enumerate(audio, start=1):
                ET.SubElement(node, "asset-clip", ref=a["id"], lane=str(-lane), name=a["name"],
                              offset=f(round(a["at"] * fps)), start="0s",
                              duration=f(a["frames"]), audioRole=a["role"])

    ET.indent(fx, space="  ")
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    with open(out_path, "w") as fh:
        fh.write('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n'
                 + ET.tostring(fx, encoding="unicode") + "\n")
    return audio


def write_rough(cfg, root, shots, total, fps, src_path, out_path):
    """Same EDL, ffmpeg rough cut. No ducking -- mix levels are the NLE's job."""
    work = os.path.join(root, ".rough_segments")
    os.makedirs(work, exist_ok=True)
    listing = os.path.join(work, "list.txt")
    with open(listing, "w") as lf:
        for i, s in enumerate(shots):
            seg = os.path.join(work, f"{i:03d}.mp4")
            cmd = ["ffmpeg", "-v", "error", "-y"]
            if s["still"]:
                cmd += ["-loop", "1", "-i", s["path"]]
            else:
                if s["start"]:
                    cmd += ["-ss", str(s["start"] / fps)]
                cmd += ["-i", src_path[s["clip"]]]
            cmd += ["-an", "-vf", f"fps={fps},scale={cfg.get('width',1288)}:{cfg.get('height',1608)}",
                    "-frames:v", str(s["dur"]), "-c:v", "libx264", "-preset", "medium",
                    "-crf", "18", "-pix_fmt", "yuv420p", seg]
            r = subprocess.run(cmd, capture_output=True, text=True)
            if r.returncode:
                die(f"segment {i} ({s['clip']}) failed\n{r.stderr[-800:]}")
            lf.write(f"file '{os.path.abspath(seg)}'\n")

    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", listing]
    tracks = ([{"file": cfg["audio"], "at": 0.0}] if cfg.get("audio") else []) + \
             [{"file": e["file"], "at": float(e.get("at", 0))} for e in cfg.get("audio_extra", [])]
    for t in tracks:
        cmd += ["-i", os.path.join(root, t["file"])]
    if tracks:
        fl = "".join(f"[{i+1}:a]adelay={int(t['at']*1000)}|{int(t['at']*1000)}[d{i}];"
                     for i, t in enumerate(tracks))
        fl += "".join(f"[d{i}]" for i in range(len(tracks)))
        fl += f"amix=inputs={len(tracks)}:normalize=0[aout]"
        cmd += ["-filter_complex", fl, "-map", "0:v", "-map", "[aout]",
                "-c:a", "aac", "-b:a", "192k"]
    cmd += ["-c:v", "copy", "-t", str(total / fps), out_path]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        die(f"concat failed\n{r.stderr[-1200:]}")


def main():
    ap = argparse.ArgumentParser(description="EDL JSON -> Resolve FCPXML (+ optional rough cut)")
    ap.add_argument("edl_json")
    ap.add_argument("--out", help="output .fcpxml (default: <hold_dir>/<event>.fcpxml)")
    ap.add_argument("--rough", help="also render the ffmpeg rough cut from the same EDL")
    a = ap.parse_args()

    root = os.path.dirname(os.path.abspath(a.edl_json)) or "."
    cfg = json.load(open(a.edl_json))
    shots, total, fps, src_path, src_frames = build(cfg, root)

    if not a.rough or a.out:
        out = a.out or os.path.join(root, cfg.get("hold_dir", "timeline"),
                                    (cfg.get("event") or "timeline").replace(" ", "_") + ".fcpxml")
        audio = write_fcpxml(cfg, root, shots, total, fps, src_path, out)
        print(f"{len(shots)} spine items, contiguous, {total}f = {total/fps:.4f}s @ {fps}fps")
        for a_ in audio:
            print(f"  audio: {a_['name']} @ {a_['at']:.2f}s "
                  f"({a_['frames']}f, role={a_['role']})")
        reused = sum(1 for s in shots if s["start"])
        print(f"  {len(set(s['clip'] for s in shots))} sources, {reused} second in-points, "
              f"{sum(1 for s in shots if s['still'])} still holds")
        print("->", out)

    if a.rough:
        write_rough(cfg, root, shots, total, fps, src_path, a.rough)
        print("->", a.rough, f"({total/fps:.4f}s, same EDL)")


if __name__ == "__main__":
    main()
