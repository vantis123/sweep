import { chromium } from "playwright-core";
const url = process.argv[2];
const b = await chromium.connectOverCDP("http://127.0.0.1:9223");
let page=null;
for (const c of b.contexts()) for (const p of c.pages()) if (/bbb\.org/.test(p.url())) { page=p; break; }
if(!page) page=b.contexts()[0].pages()[0];
await page.goto(url,{waitUntil:"domcontentloaded",timeout:45000}).catch(e=>console.log("nav:",e.message));
await page.waitForTimeout(4000);
for (const t of ["Accept All Cookies","Accept all"]) { try { await page.getByRole('button',{name:t}).first().click({timeout:1500}); break; } catch {} }
await page.waitForTimeout(1000);
for(let i=0;i<5;i++){ await page.mouse.wheel(0,900); await page.waitForTimeout(1100); }
const txt = await page.evaluate(()=>document.body.innerText);
await page.screenshot({path:"/tmp/bbb-shot.png"}).catch(()=>{});
console.log("URL:", page.url());
console.log("total body chars:", txt.length);
const idx = txt.indexOf("Complaints");
console.log("=== region from 'Complaints' ===");
console.log(txt.slice(idx, idx+2500));
await b.close();
