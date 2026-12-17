#!/usr/bin/env python3
"""gen_ledger.py — per-ticket record of every video render, so retries are counted, not guessed.

kie_video.sh calls `log` after every render that was actually submitted (success, or failure
after submit). Requests rejected before submit cost nothing and aren't logged.

Ledger: $GEN_LEDGER, default <adapter>/../../state/gen-ledger.jsonl (one JSON object per line).

Ticket = $GEN_TICKET if set, else the nearest folder in the --out path matching $GEN_TICKET_RE
(default: an ID like AB-1234, AB1234 or FH-031), else "untagged". Shot = output filename minus
extension and a trailing version tag (s04v2 → s04, hook_a_v3 → hook_a), so a re-render of the
same shot counts as a retry.

  gen_ledger.py log --out PATH --model ALIAS --vendor kie|<other> --status ok|failed
                    [--json '<render json line>'] [--credits N] [--why TEXT]
  gen_ledger.py report [TICKET ...] [--since YYYY-MM-DD] [--shots]

Credits are what the vendor reported, in that vendor's units.
"""
import argparse, collections, datetime as dt, json, os, re, sys

_HERE = os.path.dirname(os.path.abspath(__file__))
LEDGER = os.environ.get("GEN_LEDGER") or os.path.join(_HERE, "..", "..", "state", "gen-ledger.jsonl")
TICKET_RE = re.compile(os.environ.get("GEN_TICKET_RE") or r"(?<![A-Za-z0-9])[A-Z]{1,4}-?\d{3,6}(?![0-9])")


def ticket_of(out):
    if os.environ.get("GEN_TICKET"):
        return os.environ["GEN_TICKET"].strip()
    parts = os.path.normpath(out).split(os.sep)
    for p in parts[:-1][::-1]:            # nearest folder first
        m = TICKET_RE.search(p)
        if m:
            return m.group(0)
    return "untagged"


def shot_of(out):
    stem = os.path.splitext(os.path.basename(out))[0]
    return re.sub(r"[_-]?v\d+$", "", stem, flags=re.I) or stem


def cmd_log(a):
    rec = {"ts": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "ticket": ticket_of(a.out), "shot": shot_of(a.out), "out": os.path.abspath(a.out),
           "model": a.model, "vendor": a.vendor, "status": a.status}
    credits = a.credits
    if a.json:
        try:
            j = json.loads(a.json.strip().splitlines()[-1])
            credits = credits or j.get("credits")
            rec["vendor_model"] = j.get("model")
            rec["seconds"] = j.get("seconds")
        except Exception:
            pass
    if not credits and a.why:
        m = re.search(r"quoted (\d+(?:\.\d+)?) credits", a.why)
        if m:
            credits = m.group(1)
    try:
        rec["credits"] = float(credits) if credits not in (None, "") else None
    except ValueError:
        rec["credits"] = None
    if a.why:
        rec["why"] = a.why[:300]
    os.makedirs(os.path.dirname(LEDGER), exist_ok=True)
    with open(LEDGER, "a") as f:
        f.write(json.dumps(rec) + "\n")


def load():
    if not os.path.exists(LEDGER):
        return []
    out = []
    for line in open(LEDGER):
        try:
            out.append(json.loads(line))
        except Exception:
            pass
    return out


def cmd_report(a):
    rows = load()
    if a.since:
        rows = [r for r in rows if r["ts"][:10] >= a.since]
    if a.tickets:
        want = {t.upper() for t in a.tickets}
        rows = [r for r in rows if r["ticket"].upper() in want]
    if not rows:
        print("no renders logged" + (f" for {' '.join(a.tickets)}" if a.tickets else ""))
        return
    by_t = collections.defaultdict(list)
    for r in rows:
        by_t[r["ticket"]].append(r)
    print(f"{'ticket':<12}{'shots':>6}{'renders':>9}{'failed':>8}{'retries':>9}{'retry%':>8}"
          f"{'credits':>10}{'on retries':>12}")
    for t, rs in sorted(by_t.items()):
        shots = collections.defaultdict(list)
        for r in rs:
            shots[r["shot"]].append(r)
        n_shots = len(shots)
        ok = sum(r["status"] == "ok" for r in rs)
        failed = len(rs) - ok
        retries = len(rs) - n_shots
        cr = sum((r.get("credits") or 0) for r in rs)
        # every attempt after a shot's first one is a retry
        retry_cr = sum((r.get("credits") or 0) for s in shots.values()
                       for r in sorted(s, key=lambda x: x["ts"])[1:])
        pct = f"{100 * retries / len(rs):.0f}%"
        print(f"{t:<12}{n_shots:>6}{len(rs):>9}{failed:>8}{retries:>9}{pct:>8}{cr:>10.0f}{retry_cr:>12.0f}")
        if a.shots:
            for s, srs in sorted(shots.items()):
                if len(srs) > 1:
                    tags = ", ".join(f"{r['ts'][11:16]} {r['vendor'][:2]} {r['status']}" for r in sorted(srs, key=lambda x: x["ts"]))
                    print(f"    {s:<14} x{len(srs)}  {tags}")


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    l = sub.add_parser("log")
    l.add_argument("--out", required=True); l.add_argument("--model", default="")
    l.add_argument("--vendor", required=True); l.add_argument("--status", required=True)
    l.add_argument("--json"); l.add_argument("--credits"); l.add_argument("--why")
    r = sub.add_parser("report")
    r.add_argument("tickets", nargs="*"); r.add_argument("--since"); r.add_argument("--shots", action="store_true")
    a = ap.parse_args()
    (cmd_log if a.cmd == "log" else cmd_report)(a)


if __name__ == "__main__":
    main()
