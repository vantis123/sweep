import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const COMMENT="This account was opened fraudulently and does not belong to me. I never authorized or opened it. Under the FCRA, please investigate and delete this fraudulent account from my credit report.";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}
// make sure fraud reason still selected
await page.evaluate(()=>{const r=document.querySelector('#D2'); if(r&&!r.checked) r.click();});
// click CONTINUE robustly
let clicked=false;
for(const loc of ['#Continue','button:has-text("CONTINUE")','a:has-text("CONTINUE")','input[value="CONTINUE" i]']){
  try{ await page.locator(loc).first().click({timeout:3500}); log.push("clicked CONTINUE via "+loc); clicked=true; break; }catch{}
}
if(!clicked){ try{ await page.getByText("CONTINUE",{exact:true}).first().click({timeout:3000}); log.push("clicked CONTINUE via text"); clicked=true;}catch{log.push("all CONTINUE clicks failed");} }
await page.waitForLoadState("networkidle",{timeout:12000}).catch(()=>{}); await page.waitForTimeout(3000);
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}
const s=await page.evaluate(()=>{const g=sel=>[...document.querySelectorAll(sel)].filter(e=>e.offsetParent!==null).map(e=>({id:e.id||undefined,name:e.name||undefined,maxlen:e.maxLength>0?e.maxLength:undefined,sel:e.id?`#${CSS.escape(e.id)}`:(e.name?`[name="${e.name}"]`:null)}));return{url:location.href,heads:[...document.querySelectorAll('h1,h2,h3,legend,label')].map(h=>h.innerText.trim()).filter(t=>t&&t.length<60).slice(0,8),textareas:g('textarea'),buttons:[...document.querySelectorAll('button')].filter(e=>e.offsetParent!==null).map(e=>e.innerText.trim()).filter(Boolean).slice(0,6)};});
writeFileSync(`${OUT}/dispute-fraud-FINAL.json`,JSON.stringify(s,null,2));
log.push("SCREEN:"+s.url.replace("https://service.transunion.com","")+" | textareas:"+JSON.stringify(s.textareas)+" | buttons:"+JSON.stringify(s.buttons));
if(s.textareas[0]&&s.textareas[0].sel){ await page.fill(s.textareas[0].sel,COMMENT); log.push("✅✅✅ COMMENT WRITTEN into "+s.textareas[0].sel+" — STOPPED. Nothing submitted — verify on screen."); }
else log.push("no comment box — heads:"+JSON.stringify(s.heads));
console.log(JSON.stringify(log,null,2));
await b.close();
