#!/usr/bin/env python3
"""Zero-cost stand-ins for every generation call, so the whole pipeline can be tested
(and its plumbing debugged) without spending a credit. NOT for real ads.

  local_gen.py image --prompt P --out F.png [--ref R ...] [--width W --height H]
      a flat colour card (colour from the prompt's hash) with the first reference image inset
  local_gen.py video --image F.png --duration N --out F.mp4 [--width W --height H]
      a slow push-in on the start frame (a Ken Burns move), N seconds
  local_gen.py music --style S --seconds N --out F.mp3
      a soft two-tone pad; tense styles get a lower, darker pad
  local_gen.py tts --voice V --text T --out F.mp3
      macOS `say` (voices: `say -v '?'`); elsewhere install espeak-ng and it is used instead

Each prints a JSON line {"credits": 0, "out": ...} like the real adapters.
Requires ffmpeg on PATH (or $FFMPEG).
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile

FF = os.environ.get("FFMPEG", "ffmpeg")


def ff(*args):
    r = subprocess.run([FF, "-loglevel", "error", "-y", *map(str, args)], capture_output=True, text=True)
    if r.returncode:
        sys.exit(f"ffmpeg failed: {r.stderr[-400:]}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("kind", choices=["image", "video", "music", "tts"])
    ap.add_argument("--prompt", default="")
    ap.add_argument("--out", required=True)
    ap.add_argument("--ref", action="append", default=[])
    ap.add_argument("--image")
    ap.add_argument("--duration", type=float, default=5)
    ap.add_argument("--style", default="")
    ap.add_argument("--seconds", type=float, default=30)
    ap.add_argument("--voice", default="")
    ap.add_argument("--text", default="")
    ap.add_argument("--width", type=int, default=720)
    ap.add_argument("--height", type=int, default=1280)
    a, _ = ap.parse_known_args()
    W, H = a.width, a.height
    if a.kind == "image":
        h = hashlib.sha1(a.prompt.encode()).hexdigest()
        col = f"0x{h[:6]}"
        if a.ref:
            ff("-f", "lavfi", "-i", f"color=c={col}:s={W}x{H}", "-i", a.ref[0], "-filter_complex",
               f"[1:v]scale={W // 2}:-2[r];[0:v][r]overlay=(W-w)/2:(H-h)/2", "-frames:v", "1", a.out)
        else:
            ff("-f", "lavfi", "-i", f"color=c={col}:s={W}x{H}", "-frames:v", "1", a.out)
    elif a.kind == "video":
        n = int(round(a.duration * 30))
        ff("-loop", "1", "-i", a.image, "-vf",
           f"scale={W * 2}:{H * 2},zoompan=z='min(zoom+0.0015,1.25)':d={n}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s={W}x{H}:fps=30",
           "-frames:v", n, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-an", a.out)
    elif a.kind == "music":
        low = any(k in a.style.lower() for k in ("tens", "dark", "dread", "urgen"))
        f1, f2 = (110, 164.8) if low else (261.6, 392.0)
        ff("-f", "lavfi", "-i", f"sine=f={f1}:d={a.seconds}", "-f", "lavfi", "-i", f"sine=f={f2}:d={a.seconds}",
           "-filter_complex", "[0][1]amix=2,volume=0.6,afade=t=in:d=0.5", "-b:a", "128k", a.out)
    elif a.kind == "tts":
        tmp = tempfile.mkdtemp()
        raw = os.path.join(tmp, "v.aiff")
        if shutil.which("say"):
            cmd = ["say", "-o", raw] + (["-v", a.voice] if a.voice else []) + [a.text]
        elif shutil.which("espeak-ng"):
            raw = os.path.join(tmp, "v.wav")
            cmd = ["espeak-ng", "-w", raw] + (["-v", a.voice] if a.voice else []) + [a.text]
        else:
            sys.exit("no local TTS: needs macOS `say` or espeak-ng")
        subprocess.run(cmd, check=True)
        ff("-i", raw, "-ar", "44100", "-b:a", "128k", a.out)
        shutil.rmtree(tmp, ignore_errors=True)
    print(json.dumps({"credits": 0, "out": a.out}))


if __name__ == "__main__":
    main()
