import { chromium } from "playwright";
const id = process.argv[2].replace(/^m/, "");
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" });
await p.goto(`https://www.facebook.com/ads/library/?id=${id}`, { waitUntil: "domcontentloaded", timeout: 60000 });
let hd = null;
for (let i = 0; i < 20 && !hd; i++) {
  await p.waitForTimeout(1000);
  hd = await p.evaluate(() => { const h = [...document.scripts].map(s => s.textContent).join("\n"); const m = h.match(/"video_hd_url":"(https:[^"]+)"/) || h.match(/"video_sd_url":"(https:[^"]+)"/); return m ? JSON.parse(`"${m[1]}"`) : null; });
}
console.log(JSON.stringify({ id, url: hd }));
await b.close();
