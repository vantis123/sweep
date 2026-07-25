import { chromium } from "playwright-core";
const url = process.argv[2];
const b = await chromium.connectOverCDP("http://127.0.0.1:9223");
let page=null;
for (const c of b.contexts()) for (const p of c.pages()) if (/bbb\.org/.test(p.url())) { page=p; break; }
if(!page){ for (const c of b.contexts()){ page=c.pages()[0]; if(page) break; } }
if(url){ await page.goto(url,{waitUntil:"domcontentloaded",timeout:45000}).catch(e=>console.log("nav:",e.message)); await page.waitForTimeout(3500); }
await page.bringToFront();
await page.screenshot({ path:"/tmp/bbb-shot.png" }).catch(()=>{});
// light: pull headings + links that look like bureau profiles / complaints
const info = await page.evaluate(()=>({
  url: location.href, title: document.title,
  links: [...document.querySelectorAll('a')].map(a=>({t:(a.innerText||'').trim().slice(0,50),href:a.getAttribute('href')})).filter(l=>l.t && /experian|transunion|equifax|complaint|profile|credit/i.test(l.t+(l.href||''))).slice(0,20)
}));
console.log(JSON.stringify(info,null,2));
await b.close();
