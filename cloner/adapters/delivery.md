# Adapter: delivery

`package` builds `exports/<project>_editor-pack.zip`: `cuts/` (every hook, captioned + clean), `clips/`, `frames/`, `voiceover/`, `music/`, `captions/` (phrase + word-by-word SRT), `timelines/` (FCPXML for Resolve/Final Cut, CMX3600 EDL for Premiere/Avid, per-hook audio WAVs, shot-list CSVs), `script.md`, `README.txt`. Loose `exports/H*.srt` sit next to it.

Wherever it goes next (a DAM, a shared drive, a review tool, a ticket), the rules that held up in practice:
- **Name by ticket, number by order:** `<ticket>_<N>.mp4`, captioned hooks first (H1 → `_1`). New hooks continue after the highest existing N.
- **A changed file is a new version of the same asset**, never a new name: reviewers' comments stay attached and links don't break. Skip files whose content hash hasn't changed.
- **Put the link on the ticket** at the first draft, not at the end.
- **Upload captioned by default; clean on request** (many editors add their own text).
- **Never overwrite a file a reviewer has commented on** without a new version.
- FCPXML media paths point into the unzipped pack; if an NLE shows media offline, relink to that folder.
