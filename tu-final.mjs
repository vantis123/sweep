import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const COMMENT="This account was opened fraudulently and does not belong to me. I never authorized or opened it. Under the FCRA, please investigate and delete this inaccurate item from my credit report.";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1200,force:true});}catch{}
try{ await page.check("#not-mine",{timeout:4000}); log.push("selected reason #not-mine ('It is not mine')"); }catch(e){ log.push("reason check failed: "+e.message.split("\n")[0]); }
await page.waitForTimeout(3000); // comment box loads after reason
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}
const s=await page.evaluate(()=>{
  const g=sel=>[...document.querySelectorAll(sel)].filter(e=>e.offsetParent!==null).map(e=>({t:(e.innerText||'').trim().slice(0,40)||undefined,id:e.id||undefined,name:e.name||undefined,placeholder:e.placeholder||undefined,sel:e.id?`#${CSS.escape(e.id)}`:(e.name?`[name="${e.name}"]`:null)}));
  return {url:location.href,heads:[...document.querySelectorAll('h1,h2,h3,legend,label')].map(h=>h.innerText.trim()).filter(t=>t&&t.length<60&&/comment|explain|tell us|describe|additional|why/i.test(t)).slice(0,5),
    textareas:g('textarea'), submitish:[...document.querySelectorAll('button,input[type=submit]')].filter(e=>e.offsetParent!==null).map(e=>({t:(e.innerText||e.value||'').trim().slice(0,30),id:e.id||undefined})).filter(x=>x.t).slice(0,8)};
});
log.push("comment screen heads:"+JSON.stringify(s.heads));
log.push("textareas:"+JSON.stringify(s.textareas));
log.push("buttons present (NOT clicking):"+JSON.stringify(s.submitish.map(x=>x.t)));
if(s.textareas[0]&&s.textareas[0].sel){
  await page.fill(s.textareas[0].sel,COMMENT);
  writeFileSync(`${OUT}/dispute-COMMENT-screen.json`,JSON.stringify(s,null,2));
  log.push("✅✅ COMMENT WRITTEN into "+s.textareas[0].sel+" — STOPPED. No submit/continue clicked.");
} else log.push("⚠️ no textarea found yet");
console.log(JSON.stringify(log,null,2));
await b.close();
