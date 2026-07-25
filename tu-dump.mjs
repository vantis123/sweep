import { chromium } from "playwright-core";
const b = await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx = b.contexts()[0];
let page = ctx.pages().find(p=>/transunion/.test(p.url())) || ctx.pages()[0];
const dismiss = () => page.evaluate(()=>{['button[title="Close"]','.lp_close','[aria-label="close"]'].forEach(s=>{const e=document.querySelector(s);if(e){try{e.click()}catch{}}});document.querySelectorAll('div[class*="LPMcontainer"],div[id*="lpChat"]').forEach(e=>e.style.display='none');});
// go to dashboard then click Dispute tab (in-app nav)
await page.goto("https://service.transunion.com/dss/dashboard.page",{waitUntil:"domcontentloaded"}).catch(()=>{});
await page.waitForTimeout(2000); await dismiss();
try{ await page.getByRole("link",{name:"Dispute",exact:true}).first().click({timeout:8000}); }catch{ try{await page.getByText("Dispute",{exact:true}).first().click({timeout:6000})}catch{} }
await page.waitForLoadState("networkidle",{timeout:18000}).catch(()=>{}); await page.waitForTimeout(2500); await dismiss();
const out = await page.evaluate(()=>{
  const clickable=[...document.querySelectorAll('button,a,[role=button],input[type=submit],input[type=button]')]
    .map(el=>({t:(el.innerText||el.value||'').trim().slice(0,40),id:el.id||undefined,cls:(el.className&&typeof el.className==='string')?el.className.slice(0,30):undefined,vis:el.offsetParent!==null}))
    .filter(x=>x.t && x.vis);
  return {url:location.href,title:document.title,headings:[...document.querySelectorAll('h1,h2,h3')].map(h=>h.innerText.trim()).filter(h=>!/verify your email|verification link|full access/i.test(h)).slice(0,6),clickable:clickable.slice(0,40)};
});
console.log(JSON.stringify(out,null,2));
await b.close();
