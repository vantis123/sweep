import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const COMMENT="This account was opened fraudulently and does not belong to me. I never authorized or opened it. Under the FCRA, please investigate and delete this fraudulent account from my credit report.";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}
// inspect the CONTINUE control + ensure fraud reason checked
const info=await page.evaluate(()=>{
  const d2=document.querySelector('#D2'); if(d2&&!d2.checked){ d2.click(); }
  const cands=[...document.querySelectorAll('button,a,input[type=submit]')].filter(e=>/continue/i.test((e.innerText||e.value||'')) && e.offsetParent!==null);
  const c=cands[0];
  let info=null;
  if(c){ info={tag:c.tagName,id:c.id,cls:(typeof c.className==='string'?c.className:''),disabled:c.disabled||c.getAttribute('aria-disabled'),href:c.getAttribute('href'),onclick:!!c.onclick,form:c.form?.id||c.form?.action};
    // try firing it natively with full event
    try{ c.scrollIntoView({block:'center'}); c.click(); info.nativeClicked=true; }catch(e){ info.err=e.message; } }
  return {d2checked:!!(d2&&d2.checked), continueInfo:info};
});
log.push("D2 checked: "+info.d2checked);
log.push("CONTINUE el: "+JSON.stringify(info.continueInfo));
await page.waitForLoadState("networkidle",{timeout:12000}).catch(()=>{}); await page.waitForTimeout(3500);
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}
const s=await page.evaluate(()=>{const g=sel=>[...document.querySelectorAll(sel)].filter(e=>e.offsetParent!==null).map(e=>({id:e.id||undefined,name:e.name||undefined,maxlen:e.maxLength>0?e.maxLength:undefined,sel:e.id?`#${CSS.escape(e.id)}`:(e.name?`[name="${e.name}"]`:null)}));return{url:location.href,heads:[...document.querySelectorAll('h1,h2,h3,legend,label')].map(h=>h.innerText.trim()).filter(t=>t&&t.length<60).slice(0,6),textareas:g('textarea'),buttons:[...document.querySelectorAll('button')].filter(e=>e.offsetParent!==null).map(e=>e.innerText.trim()).filter(Boolean).slice(0,6)};});
writeFileSync(`${OUT}/dispute-fraud-FINAL.json`,JSON.stringify(s,null,2));
log.push("SCREEN:"+s.url.replace("https://service.transunion.com","")+" | textareas:"+JSON.stringify(s.textareas)+" | buttons:"+JSON.stringify(s.buttons));
if(s.textareas[0]&&s.textareas[0].sel){ await page.fill(s.textareas[0].sel,COMMENT); log.push("✅✅✅ COMMENT WRITTEN into "+s.textareas[0].sel+" — STOPPED. Verify on screen; nothing submitted."); }
else log.push("still on reasons — heads:"+JSON.stringify(s.heads));
console.log(JSON.stringify(log,null,2));
await b.close();
