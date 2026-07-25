import { chromium } from "playwright-core";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const dismiss=()=>page.evaluate(()=>{['button[title="Close"]','.lp_close','[aria-label="close"]'].forEach(s=>{const e=document.querySelector(s);if(e){try{e.click()}catch{}}});document.querySelectorAll('div[class*="LPMcontainer"],div[id*="lpChat"]').forEach(e=>e.style.display='none');});
await page.goto("https://service.transunion.com/dss/dispute.page",{waitUntil:"domcontentloaded"}).catch(()=>{});
await page.waitForTimeout(2500); await dismiss();
const loggedIn = !/ciam|\/login/.test(page.url());
const out=await page.evaluate(()=>{
  const c=[...document.querySelectorAll('button,a,[role=button],input[type=submit],input[type=button]')]
    .map(el=>({t:(el.innerText||el.value||'').trim().slice(0,45),id:el.id||undefined,vis:el.offsetParent!==null}))
    .filter(x=>x.t&&x.vis&&/start|new request|dispute|begin|file|agree|continue|review/i.test(x.t));
  return {url:location.href,title:document.title,starts:c.slice(0,20)};
});
console.log("loggedIn:",loggedIn);
console.log(JSON.stringify(out,null,2));
await b.close();
