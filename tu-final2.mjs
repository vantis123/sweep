import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const COMMENT="This account was opened fraudulently and does not belong to me. I never authorized or opened it. Under the FCRA, please investigate and delete this inaccurate item from my credit report.";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1200,force:true});}catch{}
// click CONTINUE on the reason screen
try{ await page.getByRole("button",{name:/continue/i}).first().click({timeout:5000}); log.push("clicked CONTINUE past reason"); }
catch{ try{await page.click("#Continue",{timeout:4000}); log.push("clicked #Continue");}catch(e){log.push("continue failed:"+e.message.split("\n")[0]);} }
await page.waitForLoadState("networkidle",{timeout:12000}).catch(()=>{}); await page.waitForTimeout(3000);
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}
const s=await page.evaluate(()=>{
  const g=sel=>[...document.querySelectorAll(sel)].filter(e=>e.offsetParent!==null).map(e=>({id:e.id||undefined,name:e.name||undefined,placeholder:e.placeholder||undefined,maxlen:e.maxLength>0?e.maxLength:undefined,sel:e.id?`#${CSS.escape(e.id)}`:(e.name?`[name="${e.name}"]`:null)}));
  return {url:location.href,heads:[...document.querySelectorAll('h1,h2,h3,legend,label')].map(h=>h.innerText.trim()).filter(t=>t&&t.length<70&&!/faq|full access|why can|why don|who makes/i.test(t)).slice(0,6),textareas:g('textarea'),buttons:[...document.querySelectorAll('button,input[type=submit]')].filter(e=>e.offsetParent!==null).map(e=>(e.innerText||e.value||'').trim()).filter(Boolean).slice(0,8)};
});
log.push("SCREEN:"+s.url.replace("https://service.transunion.com","")+" | heads:"+s.heads.join(" / "));
log.push("textareas:"+JSON.stringify(s.textareas));
log.push("buttons (NOT clicking):"+JSON.stringify(s.buttons));
if(s.textareas[0]&&s.textareas[0].sel){
  await page.fill(s.textareas[0].sel,COMMENT);
  writeFileSync(`${OUT}/dispute-COMMENT-final.json`,JSON.stringify(s,null,2));
  log.push("✅✅✅ COMMENT WRITTEN into "+s.textareas[0].sel+" — STOPPED. Nothing submitted.");
} else log.push("no textarea on this screen");
console.log(JSON.stringify(log,null,2));
await b.close();
