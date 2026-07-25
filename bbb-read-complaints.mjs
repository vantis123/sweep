import { chromium } from "playwright-core";
const url = process.argv[2];
const b = await chromium.connectOverCDP("http://127.0.0.1:9223");
let page=null;
for (const c of b.contexts()) for (const p of c.pages()) if (/bbb\.org/.test(p.url())) { page=p; break; }
if(!page) page=b.contexts()[0].pages()[0];
await page.goto(url,{waitUntil:"domcontentloaded",timeout:45000}).catch(e=>console.log("nav:",e.message));
await page.waitForTimeout(3500);
// dismiss cookie banner
for (const t of ["Accept All Cookies","Accept all","Accept"]) { try { await page.getByRole('button',{name:t}).first().click({timeout:1500}); break; } catch {} }
await page.waitForTimeout(1500);
// scroll to load lazy complaint cards
for (let i=0;i<6;i++){ await page.mouse.wheel(0,1400); await page.waitForTimeout(900); }
await page.waitForTimeout(1500);
await page.screenshot({ path:"/tmp/bbb-shot.png" }).catch(()=>{});
// extract complaint entries: BBB renders each complaint with a type label, date, and a description paragraph
const data = await page.evaluate(()=>{
  const out=[];
  // strategy: find text nodes that look like complaint descriptions (long paragraphs), plus nearby type/date
  const cards=[...document.querySelectorAll('[class*="complaint" i], article, li, div')];
  const seen=new Set();
  for (const el of cards){
    const t=(el.innerText||'').trim();
    if(t.length<120 || t.length>2200) continue;
    // heuristic: complaint text usually mentions account/credit/dispute/report and has a date
    if(!/(complaint type|credit|report|account|dispute|inquiry|fraud|investigat|verif|inaccurat|removed?)/i.test(t)) continue;
    const key=t.slice(0,80); if(seen.has(key)) continue; seen.add(key);
    out.push(t.slice(0,1200));
    if(out.length>=25) break;
  }
  return { url:location.href, count:out.length, sample:out };
});
console.log("URL:",data.url,"| extracted:",data.count,"complaint-like blocks");
import('fs').then(fs=>fs.writeFileSync('/tmp/bbb-experian-complaints.json', JSON.stringify(data,null,2)));
console.log(data.sample.slice(0,3).map((s,i)=>`\n--- block ${i+1} ---\n`+s.slice(0,500)).join('\n'));
await b.close();
