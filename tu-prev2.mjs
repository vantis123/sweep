import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const COMMENT="This account was opened fraudulently and does not belong to me. I never authorized or opened it. Under the FCRA, please investigate and delete this inaccurate item from my credit report.";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1200,force:true});}catch{}
try{ await page.check("#prevDisputedNo",{timeout:4000}); log.push("checked #prevDisputedNo"); }catch(e){ log.push("check No failed: "+e.message.split("\n")[0]); }
await page.waitForTimeout(600);
try{ await page.click("#Continue",{timeout:4000}); log.push("clicked #Continue"); }catch(e){ log.push("Continue failed: "+e.message.split("\n")[0]); }
await page.waitForLoadState("networkidle",{timeout:12000}).catch(()=>{}); await page.waitForTimeout(2500);
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1200,force:true});}catch{}
const s=await page.evaluate(()=>{
  const g=sel=>[...document.querySelectorAll(sel)].filter(e=>e.offsetParent!==null).map(e=>({t:(e.innerText||'').trim().slice(0,55)||undefined,id:e.id||undefined,name:e.name||undefined,type:e.type||undefined,sel:e.id?`#${CSS.escape(e.id)}`:(e.name?`[name="${e.name}"]`:null)}));
  return {url:location.href,heads:[...document.querySelectorAll('h1,h2,h3,legend')].map(h=>h.innerText.trim()).filter(t=>t&&t.length<70&&!/faq|credit report\?|full access/i.test(t)).slice(0,6),
    radios:g('input[type=radio]').slice(0,12),selects:g('select'),textareas:g('textarea'),
    reasonLabels:[...document.querySelectorAll('label,option')].map(l=>l.innerText.trim()).filter(t=>t&&t.length<60&&/fraud|not mine|never|belong|inaccurate|paid|closed|incorrect|unauthorized/i.test(t)).slice(0,10)};
});
writeFileSync(`${OUT}/dispute-reason.json`,JSON.stringify(s,null,2));
log.push("SCREEN: "+s.url.replace("https://service.transunion.com","")+" | "+s.heads.join(" / "));
log.push("reason radios:"+JSON.stringify(s.radios.slice(0,6)));
log.push("reason labels:"+JSON.stringify(s.reasonLabels));
log.push("selects:"+JSON.stringify(s.selects)+" textareas:"+JSON.stringify(s.textareas));
if(s.textareas[0]&&s.textareas[0].sel){ try{await page.fill(s.textareas[0].sel,COMMENT); log.push("✅ COMMENT WRITTEN -> "+s.textareas[0].sel+" — STOPPED before submit");}catch(e){log.push("fill failed");} }
console.log(JSON.stringify(log,null,2));
await b.close();
