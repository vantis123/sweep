import { chromium } from "playwright-core";
const url = process.argv[2];
const b = await chromium.connectOverCDP("http://127.0.0.1:9223");
let page=null;
for (const c of b.contexts()) for (const p of c.pages()) if (/bbb\.org/.test(p.url())) { page=p; break; }
if(!page) page=b.contexts()[0].pages()[0];
await page.goto(url,{waitUntil:"domcontentloaded",timeout:45000}).catch(e=>console.log("nav:",e.message));
await page.waitForTimeout(4000);
await page.bringToFront();
await page.screenshot({ path:"/tmp/bbb-shot.png" }).catch(()=>{});
const out = await page.evaluate(()=>{
  const txt = document.body.innerText;
  // capture complaint-type counts + the structured stats BBB shows
  const stats = (txt.match(/\d[\d,]*\s+(complaints?|total complaints?|closed in last|customer reviews?)/gi)||[]).slice(0,8);
  const headings = [...document.querySelectorAll('h1,h2,h3')].map(h=>h.innerText.trim()).filter(Boolean).slice(0,12);
  // complaint type breakdown often appears as a list
  return { url: location.href, title: document.title, headings, stats, bodyPreview: txt.slice(0, 1500) };
});
console.log(JSON.stringify(out,null,2));
await b.close();
