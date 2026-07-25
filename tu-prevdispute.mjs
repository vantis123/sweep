import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const COMMENT="This account was opened fraudulently and does not belong to me. I never authorized or opened it. Under the FCRA, please investigate and delete this inaccurate item from my credit report.";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1200,force:true});}catch{}
// capture the Yes/No options + any buttons in the current modal
const m=await page.evaluate(()=>{
  const g=sel=>[...document.querySelectorAll(sel)].filter(e=>e.offsetParent!==null).map(e=>({t:(e.innerText||e.value||'').trim().slice(0,40),id:e.id||undefined,type:e.type||undefined,tag:e.tagName.toLowerCase(),sel:e.id?`#${CSS.escape(e.id)}`:null}));
  return {radios:g('input[type=radio]'),buttons:g('button,a[role=button],[type=submit]').filter(x=>x.t&&/no|yes|continue|next/i.test(x.t)).slice(0,10),labels:[...document.querySelectorAll('label')].map(l=>l.innerText.trim().slice(0,30)).filter(Boolean).slice(0,8)};
});
log.push("question options -> radios:"+JSON.stringify(m.radios.slice(0,4))+" buttons:"+JSON.stringify(m.buttons)+" labels:"+JSON.stringify(m.labels));
// answer "No" (never disputed) — click a No radio/label, then Continue
try{ await page.getByText("No",{exact:true}).first().click({timeout:3000}); log.push("clicked No"); }catch{ log.push("No-click failed"); }
await page.waitForTimeout(1200);
try{ await page.getByText(/continue|next/i).first().click({timeout:3000}); log.push("clicked Continue"); }catch{ log.push("continue not needed/failed"); }
await page.waitForTimeout(2500);
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1200,force:true});}catch{}
// now capture reason + comment screen
const s=await page.evaluate(()=>{
  const g=sel=>[...document.querySelectorAll(sel)].filter(e=>e.offsetParent!==null).map(e=>({t:(e.innerText||'').trim().slice(0,50)||undefined,id:e.id||undefined,name:e.name||undefined,type:e.type||undefined,sel:e.id?`#${CSS.escape(e.id)}`:(e.name?`[name="${e.name}"]`:null)}));
  return {url:location.href,heads:[...document.querySelectorAll('h1,h2,h3,legend')].map(h=>h.innerText.trim()).filter(t=>t&&t.length<70).slice(0,6),
    reasons:[...document.querySelectorAll('label,option')].map(l=>l.innerText.trim()).filter(t=>/fraud|not mine|never|belong|mine|inaccurate|paid|closed|incorrect/i.test(t)).slice(0,10),
    textareas:g('textarea'),selects:g('select')};
});
writeFileSync(`${OUT}/dispute-reason-comment.json`,JSON.stringify(s,null,2));
log.push("REASON/COMMENT SCREEN heads:"+s.heads.join(" / "));
log.push("reasons:"+JSON.stringify(s.reasons));
log.push("textareas:"+JSON.stringify(s.textareas));
if(s.textareas[0]&&s.textareas[0].sel){ try{ await page.fill(s.textareas[0].sel,COMMENT); log.push("✅ COMMENT WRITTEN into "+s.textareas[0].sel+" — STOPPED (no submit/continue)"); }catch(e){ log.push("fill failed:"+e.message.split("\n")[0]); } }
else log.push("still no textarea — reason selection may reveal it next");
console.log(JSON.stringify(log,null,2));
await b.close();
