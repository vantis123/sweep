import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1200,force:true});}catch{}
const out=await page.evaluate(()=>{
  const grab=sel=>[...document.querySelectorAll(sel)].filter(el=>el.offsetParent!==null).map(el=>({t:(el.innerText||el.value||'').trim().slice(0,55),tag:el.tagName.toLowerCase(),id:el.id||undefined,name:el.name||undefined,type:el.type||undefined,cls:(typeof el.className==='string'?el.className.slice(0,45):undefined)}));
  return {
    url:location.href,
    disputable:grab('.disputable, [class*="disputable"]').slice(0,30),
    proceed:grab('button, input[type=submit], a.button, [class*="btn"], [class*="continue"], [class*="next"]').filter(x=>x.t&&/continue|next|save|proceed|dispute selected|review/i.test(x.t)).slice(0,15),
    accounts:grab('[class*="account"], [class*="tradeline"], input[type=checkbox], input[type=radio]').slice(0,20),
    sections:[...document.querySelectorAll('h1,h2,h3,.section-title,[class*="header"]')].map(h=>h.innerText.trim()).filter(t=>t&&t.length<60&&!/faq|full access|email/i.test(t)).slice(0,12),
  };
});
writeFileSync("/Users/Krownz/kmk-report-engine/browser/selectors/transunion/dispute-categories-full.json",JSON.stringify(out,null,2));
console.log("sections:",JSON.stringify(out.sections));
console.log("disputable items:",out.disputable.length,"->",JSON.stringify(out.disputable.slice(0,6)));
console.log("proceed buttons:",JSON.stringify(out.proceed));
console.log("accounts/checkboxes:",out.accounts.length);
await b.close();
