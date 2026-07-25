import { chromium } from "playwright-core";
import fs from "fs";
const base = process.argv[2];     // complaints URL
const pages = parseInt(process.argv[3]||"1");
const outfile = process.argv[4]||"/tmp/bbb-out.json";
const b = await chromium.connectOverCDP("http://127.0.0.1:9223");
let page=null;
for (const c of b.contexts()) for (const p of c.pages()) if (/bbb\.org/.test(p.url())) { page=p; break; }
if(!page) page=b.contexts()[0].pages()[0];
const all=[];
for(let pg=1; pg<=pages; pg++){
  const url = pg===1 ? base : base + (base.includes("?")?"&":"?") + "page=" + pg;
  await page.goto(url,{waitUntil:"domcontentloaded",timeout:45000}).catch(()=>{});
  await page.waitForTimeout(3500);
  if(pg===1){ for (const t of ["Accept All Cookies","Accept all"]) { try { await page.getByRole('button',{name:t}).first().click({timeout:1200}); break; } catch {} } }
  for(let i=0;i<5;i++){ await page.mouse.wheel(0,900); await page.waitForTimeout(700); }
  const txt = await page.evaluate(()=>document.body.innerText);
  // parse complaint blocks
  const re=/Date:\s*([\d\/]{6,10})\s*Type:\s*([^\n]+?)\s*Status:\s*([A-Za-z ]+?)\s*(?:More info\s*)?([\s\S]*?)(?=Date:\s*[\d\/]{6,10}\s*Type:|BBB Business Profiles are provided|$)/g;
  let m, n=0;
  while((m=re.exec(txt))!==null){
    let narrative=m[4].replace(/Customer Answer[\s\S]*$/,'').replace(/Business response[\s\S]*$/i,'').replace(/\s+/g,' ').trim();
    if(narrative.length<25) continue;
    all.push({page:pg, date:m[1], type:m[2].trim(), status:m[3].trim(), text:narrative.slice(0,900)});
    n++;
  }
  console.log(`page ${pg}: ${n} complaints`);
}
fs.writeFileSync(outfile, JSON.stringify(all,null,2));
console.log("TOTAL:", all.length, "-> saved", outfile);
// quick stats
const byType={}, byStatus={};
for(const c of all){ byType[c.type]=(byType[c.type]||0)+1; byStatus[c.status]=(byStatus[c.status]||0)+1; }
console.log("types:", JSON.stringify(byType));
console.log("status:", JSON.stringify(byStatus));
console.log("--- sample 1 ---\n", all[0]?.text?.slice(0,400));
console.log("--- sample 2 ---\n", all[1]?.text?.slice(0,400));
await b.close();
