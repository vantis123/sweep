import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const COMMENT="This account was opened fraudulently and does not belong to me. I never authorized or opened it. Under the FCRA, please investigate and delete this inaccurate item from my credit report.";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1200,force:true});}catch{}
// click the first account "Dispute" link
let opened=false;
try{ await page.locator('a.disputable.account').first().click({timeout:6000}); opened=true; log.push("clicked a.disputable.account"); }
catch(e){ log.push("account dispute click failed: "+e.message.split("\n")[0]); }
await page.waitForTimeout(2500);
// capture whatever dialog/screen appeared
const snap=await page.evaluate(()=>{
  const g=sel=>[...document.querySelectorAll(sel)].filter(el=>el.offsetParent!==null).map(el=>({t:(el.innerText||el.value&&''||'').trim().slice(0,55)||undefined,id:el.id||undefined,name:el.name||undefined,type:el.type||undefined,tag:el.tagName.toLowerCase(),sel:el.id?`#${CSS.escape(el.id)}`:(el.name?`[name="${el.name}"]`:null)}));
  return {url:location.href,
    heads:[...document.querySelectorAll('h1,h2,h3,legend,.modal-title,[class*="title"]')].map(h=>h.innerText.trim()).filter(t=>t&&t.length<70).slice(0,8),
    radios:g('input[type=radio],select').slice(0,15),
    textareas:g('textarea').slice(0,5),
    reasons:[...document.querySelectorAll('label,option')].map(l=>l.innerText.trim()).filter(t=>t&&/fraud|not mine|never|mine|paid|closed|inaccurate|belong/i.test(t)).slice(0,10)};
});
writeFileSync(`${OUT}/dispute-account-modal.json`,JSON.stringify(snap,null,2));
log.push("MODAL heads: "+snap.heads.slice(0,4).join(" / "));
log.push("reasons offered: "+JSON.stringify(snap.reasons));
log.push("textareas: "+JSON.stringify(snap.textareas));
// fill the comment if a textarea exists — then STOP
if(snap.textareas[0]&&snap.textareas[0].sel){
  try{ await page.fill(snap.textareas[0].sel, COMMENT); log.push("✅ COMMENT WRITTEN into "+snap.textareas[0].sel+" — STOPPED before submit"); }
  catch(e){ log.push("comment fill failed: "+e.message.split("\n")[0]); }
} else log.push("no textarea yet — may need to pick a reason first to reveal the comment box");
console.log(JSON.stringify(log,null,2));
await b.close();
