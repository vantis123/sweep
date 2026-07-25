import { chromium } from "playwright-core";
const b = await chromium.connectOverCDP("http://127.0.0.1:9223");
let page=null;
for (const c of b.contexts()) for (const p of c.pages()) if (/bbb\.org/.test(p.url())) { page=p; break; }
if(!page){ console.log("no bbb tab"); process.exit(0); }
await page.bringToFront();
await page.screenshot({ path:"/tmp/bbb-shot.png" }).catch(e=>console.log("shot err",e.message));
console.log("url:", page.url(), "| title:", await page.title().catch(()=>''));
await b.close();
