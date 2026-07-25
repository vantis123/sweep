import { chromium } from "playwright-core";
const b = await chromium.connectOverCDP("http://127.0.0.1:9223");
let page=null;
for (const c of b.contexts()) for (const p of c.pages()) if (/bbb\.org/.test(p.url())) { page=p; break; }
if(!page) page=b.contexts()[0].pages()[0];
await page.bringToFront();
await page.evaluate(()=>window.scrollTo(0,0));
await page.waitForTimeout(800);
// scroll slowly to trigger lazy review load
for(let i=0;i<4;i++){ await page.mouse.wheel(0,600); await page.waitForTimeout(1200); }
const txt = await page.evaluate(()=>document.body.innerText);
// strip nav: find the part after "Review Details" or "Sort by"
const idx = Math.max(txt.indexOf("Review Details"), txt.indexOf("Most recent"));
const region = idx>0 ? txt.slice(idx, idx+4000) : "(no review-details marker)";
console.log("URL:", page.url());
console.log("total body chars:", txt.length);
console.log("=== region after Review Details ===");
console.log(region);
await b.close();
