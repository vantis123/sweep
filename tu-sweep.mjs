import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "fs";
const OUT = "/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
mkdirSync(OUT, { recursive: true });

const b = await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx = b.contexts()[0];
let page = ctx.pages().find(p => /transunion/.test(p.url())) || ctx.pages()[0];

const dismissChat = () => page.evaluate(() => {
  ['button[title="Close"]','.lp_close','[aria-label="close"]','.lpc_maximized-header__close'].forEach(s=>{const e=document.querySelector(s); if(e){try{e.click()}catch{}}});
  document.querySelectorAll('iframe[src*="liveperson"],div[id*="lpChat"],div[class*="LPMcontainer"]').forEach(e=>e.style.display='none');
});
const capture = () => page.evaluate(() => {
  const sel = el => el.id?`#${CSS.escape(el.id)}`:el.name?`${el.tagName.toLowerCase()}[name="${el.name}"]`:(el.getAttribute('aria-label')?`${el.tagName.toLowerCase()}[aria-label="${el.getAttribute('aria-label').replace(/"/g,"'")}"]`:null);
  const grab = els => [...els].map(el=>({tag:el.tagName.toLowerCase(),type:el.getAttribute('type')||undefined,id:el.id||undefined,name:el.getAttribute('name')||undefined,text:((el.innerText||'')+(el.value&&'')).trim().slice(0,45)||undefined,aria:el.getAttribute('aria-label')||undefined,selector:sel(el)}));
  return {url:location.href,title:document.title,
    headings:[...document.querySelectorAll('h1,h2,h3')].map(h=>h.innerText.trim().slice(0,90)).filter(Boolean).slice(0,18),
    inputs:grab(document.querySelectorAll('input,select,textarea')).filter(i=>i.type!=='hidden'),
    buttons:grab(document.querySelectorAll('button,a[role="button"],[type="submit"],[role="button"]')).filter(x=>x.text||x.aria||x.id).slice(0,45)};
});

await page.goto("https://service.transunion.com/dss/dashboard.page",{waitUntil:"domcontentloaded"}).catch(()=>{});
await page.waitForTimeout(2500); await dismissChat();

const TABS = ["Home","Credit Freeze","Dispute","Fraud Alerts","Credit Report","Credit Score"];
const map = {};
for (const tab of TABS) {
  try { await dismissChat(); await page.getByRole("link",{name:tab,exact:true}).first().click({timeout:8000}); }
  catch { try { await page.getByText(tab,{exact:true}).first().click({timeout:6000}); } catch(e){ map[tab]={error:"click failed"}; continue; } }
  await page.waitForLoadState("networkidle",{timeout:20000}).catch(()=>{});
  await page.waitForTimeout(2200); await dismissChat();
  const snap = await capture();
  const file = tab.toLowerCase().replace(/ /g,"-");
  writeFileSync(`${OUT}/sweep-${file}.json`, JSON.stringify(snap,null,2));
  map[tab] = {url:snap.url.replace("https://service.transunion.com",""), title:snap.title, inputs:snap.inputs.length, buttons:snap.buttons.length, top_headings:snap.headings.filter(h=>!/verify your email|verification link|full access/i.test(h)).slice(0,4)};
}
console.log(JSON.stringify(map,null,2));
await b.close();
