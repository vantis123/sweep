import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const COMMENT="This account was opened fraudulently and does not belong to me. I never authorized or opened it. Under the FCRA, please investigate and delete this fraudulent account from my credit report.";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}
// find the radio for "This account was opened fraudulently" and check it
const picked=await page.evaluate(()=>{
  const radios=[...document.querySelectorAll('input[type=radio]')].filter(r=>r.offsetParent!==null);
  for(const r of radios){ let lbl=''; if(r.id){const l=document.querySelector(`label[for="${r.id}"]`); if(l)lbl=l.innerText.trim();} if(!lbl&&r.closest('label'))lbl=r.closest('label').innerText.trim();
    if(/opened fraudulently/i.test(lbl)){ r.click(); return {id:r.id,label:lbl.slice(0,50)}; } }
  return null;
});
log.push("fraud radio: "+JSON.stringify(picked));
await page.waitForTimeout(1000);
try{ await page.getByRole("button",{name:/^continue$/i}).first().click({timeout:5000}); log.push("clicked CONTINUE"); }catch(e){log.push("continue failed:"+e.message.split("\n")[0]);}
await page.waitForLoadState("networkidle",{timeout:12000}).catch(()=>{}); await page.waitForTimeout(3000);
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}
const s=await page.evaluate(()=>{const g=sel=>[...document.querySelectorAll(sel)].filter(e=>e.offsetParent!==null).map(e=>({id:e.id||undefined,name:e.name||undefined,maxlen:e.maxLength>0?e.maxLength:undefined,sel:e.id?`#${CSS.escape(e.id)}`:(e.name?`[name="${e.name}"]`:null)}));return{url:location.href,heads:[...document.querySelectorAll('h1,h2,h3,legend,label')].map(h=>h.innerText.trim()).filter(t=>t&&t.length<60).slice(0,8),textareas:g('textarea'),buttons:[...document.querySelectorAll('button')].filter(e=>e.offsetParent!==null).map(e=>e.innerText.trim()).filter(Boolean).slice(0,6)};});
writeFileSync(`${OUT}/dispute-fraud-FINAL.json`,JSON.stringify(s,null,2));
log.push("SCREEN:"+s.url.replace("https://service.transunion.com","")+" | heads:"+s.heads.filter(h=>/comment|explain|tell|describe|additional|statement|why/i.test(h)).join(" / "));
log.push("textareas:"+JSON.stringify(s.textareas)+" | buttons:"+JSON.stringify(s.buttons));
if(s.textareas[0]&&s.textareas[0].sel){ await page.fill(s.textareas[0].sel,COMMENT); log.push("✅✅✅ COMMENT WRITTEN into "+s.textareas[0].sel+" — STOPPED. Verify on screen; nothing submitted."); }
else log.push("no comment box yet — current buttons: "+JSON.stringify(s.buttons));
console.log(JSON.stringify(log,null,2));
await b.close();
