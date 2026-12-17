# Adapter: getting the reference ad

`init --ref` takes any of:

| Input | How it's fetched |
|---|---|
| A local video file | copied |
| A direct video URL (`.mp4`, a CDN link) | downloaded; if that fails, `yt-dlp` |
| A Facebook Ad Library link (`facebook.com/ads/library/?id=N`) | headless Chromium (`scripts/fbad.mjs`, Playwright) reads `video_hd_url` (else `video_sd_url`) from the page, then downloads at once |
| An ad-intelligence tool link whose id is `m` + the Ad Library id (`.../ad/mN`) | treated as Ad Library id N |
| TikTok / Instagram / YouTube | `yt-dlp` (install it) |

Setup for Ad Library links: `cd scripts && npm i playwright && npx playwright install chromium`.

Rules:
- The Ad Library refuses plain HTTP downloaders (403). The page's video URLs are signed and expire: download immediately, never store them.
- If the page has no video (an image ad, a takedown, a tightened bot check), the CLI stops and asks for the file. Download it by hand and pass the path.
- Every reference is normalised to the project's width and 30 fps; it must have a video stream and a voiceover. A carousel with several videos: download the one you want and pass the file.
- Respect the source: clone structure and pacing, never their footage, brand, people, claims or music.
