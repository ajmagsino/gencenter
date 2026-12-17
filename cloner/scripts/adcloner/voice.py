"""Voice: text-to-speech, exact word timings of OUR read, transcript of the REFERENCE.

Three jobs, each with a hosted and a local option (config voice.*):

  tts    elevenlabs | command   (command: a template writing {out} from {text} and {voice})
  align  elevenlabs | whisper   exact word times for a KNOWN script (forced alignment). whisper
                                 transcribes, then the script's own words are laid onto its times.
  stt    elevenlabs | whisper   word-timed transcript of the reference ad.

Cuts and captions land on these word times, so they matter: on the production run, whisper's
word starts were off by a median 0.5 s (max 1.9 s) against forced alignment. Use forced
alignment when you can; whisper is the free fallback and the status shows "approximate".
"""
from __future__ import annotations

import json
import os
import pathlib
import re
import time
import urllib.request

from .core import Media, Stop, rpath, run


def _el_key(cfg: dict) -> str:
    env = cfg["voice"].get("elevenlabs", {}).get("api_key_env", "ELEVENLABS_API_KEY")
    k = os.environ.get(env, "")
    if not k:
        raise Stop(f"Set {env} (ElevenLabs), or switch voice.tts/align/stt to the local options")
    return k


def _el(cfg: dict, path: str, body: dict | None = None, files: dict | None = None, out: pathlib.Path | None = None):
    key = _el_key(cfg)
    if files:
        bnd = "----adcloner" + str(int(time.time() * 1000))
        parts = [f"--{bnd}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode() for k, v in (body or {}).items()]
        for k, f in files.items():
            parts.append(f"--{bnd}\r\nContent-Disposition: form-data; name=\"{k}\"; filename=\"{f.name}\"\r\n"
                         "Content-Type: application/octet-stream\r\n\r\n".encode() + f.read_bytes() + b"\r\n")
        data, ctype = b"".join(parts) + f"--{bnd}--\r\n".encode(), f"multipart/form-data; boundary={bnd}"
    else:
        data, ctype = json.dumps(body).encode(), "application/json"
    req = urllib.request.Request("https://api.elevenlabs.io" + path, data=data, method="POST",
                                 headers={"xi-api-key": key, "Content-Type": ctype})
    with urllib.request.urlopen(req, timeout=600) as r:
        raw = r.read()
    if out:
        if len(raw) < 2000:
            raise RuntimeError(f"ElevenLabs returned {len(raw)} bytes")
        out.write_bytes(raw)
        return out
    return json.loads(raw)


# ------------------------------------------------------------------ tts

def tts(cfg: dict, voice_id: str, text: str, out: pathlib.Path) -> None:
    v = cfg["voice"]
    out.parent.mkdir(parents=True, exist_ok=True)
    if v.get("tts") == "elevenlabs":
        e = v.get("elevenlabs", {})
        _el(cfg, f"/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128",
            {"text": text, "model_id": e.get("model_id", "eleven_v3"),
             "voice_settings": e.get("settings") or {"stability": 0.5, "similarity_boost": 0.75, "style": 0.0,
                                                     "use_speaker_boost": True, "speed": 1.0}}, out=out)
    elif v.get("tts") == "command":
        tmpl = (v.get("command") or {}).get("command") or []
        if not tmpl:
            raise Stop("voice.command.command is empty")
        cmd = []
        for a in tmpl:
            a = str(a).replace("{text}", text).replace("{voice}", voice_id).replace("{out}", str(out))
            cmd.append(str(rpath(a)) if a.startswith(("adapters/", "scripts/")) else a)
        run(cmd, timeout=900)
        if not out.exists():
            raise RuntimeError(f"tts command wrote nothing at {out}")
    else:
        raise Stop("voice.tts must be elevenlabs or command")


# ------------------------------------------------------------------ word timings

def whisper_words(cfg: dict, audio: pathlib.Path, work: pathlib.Path) -> list:
    w = cfg["voice"].get("whisper", {})
    model = rpath(w.get("model", "~/models/ggml-base.en.bin"))
    if not model.exists():
        raise Stop(f"whisper model not found: {model} (voice.whisper.model)")
    m = Media(cfg)
    wav = work / (audio.stem + ".wav")
    m.ffmpeg("-i", audio, "-ar", "16000", "-ac", "1", wav)
    base = work / audio.stem
    run([w.get("bin", "whisper-cli"), "-m", model, "-f", wav, "-ml", "1", "-sow", "-oj", "-of", base, "-np"], timeout=1800)
    segs = json.loads(pathlib.Path(str(base) + ".json").read_text())["transcription"]
    words: list = []
    for s in segs:
        raw = s["text"]
        t = raw.strip()
        if not t:
            continue
        st, en = s["offsets"]["from"] / 1000, s["offsets"]["to"] / 1000
        # a piece with no leading space (or bare punctuation) continues the previous word
        if words and (not raw.startswith(" ") or re.fullmatch(r"[^\w]+", t)):
            words[-1]["w"] += t
            words[-1]["e"] = en
        else:
            words.append({"w": t, "s": st, "e": en})
    return words


def align_script(text: str, words: list) -> list:
    """Caption words are the SCRIPT's words (a transcriber misspells product names), each timed by
    matching its running character share to the same share of the transcript."""
    sw = text.split()
    if not sw or not words:
        return []
    tot_s = sum(len(x) + 1 for x in sw)
    tot_w = sum(len(x["w"]) + 1 for x in words)
    cw, acc = [], 0
    for x in words:
        cw.append(acc / tot_w)
        acc += len(x["w"]) + 1
    out, acc, j = [], 0, 0
    for x in sw:
        f = acc / tot_s
        while j + 1 < len(words) and cw[j + 1] <= f:
            j += 1
        out.append({"w": x, "s": words[j]["s"], "e": words[j]["e"]})
        acc += len(x) + 1
    for i in range(len(out) - 1):  # no zero-length or overlapping words
        out[i]["e"] = max(out[i]["s"] + 0.05, min(out[i]["e"], out[i + 1]["s"]))
    return out


def align(cfg: dict, audio: pathlib.Path, text: str, work: pathlib.Path) -> tuple:
    """(words, how): exact word times for a known script."""
    if cfg["voice"].get("align") == "elevenlabs":
        a = _el(cfg, "/v1/forced-alignment", {"text": text}, files={"file": audio})
        return [{"w": x["text"].strip(), "s": round(x["start"], 3), "e": round(x["end"], 3)}
                for x in a["words"] if x["text"].strip()], "exact"
    return align_script(text, whisper_words(cfg, audio, work)), "approximate"


def transcribe(cfg: dict, audio: pathlib.Path, work: pathlib.Path) -> list:
    if cfg["voice"].get("stt") == "elevenlabs":
        r = _el(cfg, "/v1/speech-to-text", {"model_id": "scribe_v1", "timestamps_granularity": "word"}, files={"file": audio})
        return [{"w": x["text"].strip(), "s": round(x["start"], 3), "e": round(x["end"], 3)} for x in r.get("words", [])
                if x.get("type", "word") == "word" and x["text"].strip()]
    return [{"w": w["w"], "s": round(w["s"], 3), "e": round(w["e"], 3)} for w in whisper_words(cfg, audio, work)]
