import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
const keep=async()=>{try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}};
const esc=async()=>{try{const c=await ctx.newCDPSession(page);await c.send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",windowsVirtualKeyCode:27});await c.send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",windowsVirtualKeyCode:27});}catch{}};
const dismiss=()=>page.evaluate(()=>{['button[title="Close"]','.lp_close'].forEach(s=>{const e=document.querySelector(s);if(e){try{e.click()}catch{}}});document.querySelectorAll('div[class*="LPMcontainer"]').forEach(e=>e.style.display='none');});
const grab=()=>page.evaluate(()=>{const els=[...document.querySelectorAll('a,button,input[type=submit],[role=button]')].filter(e=>e.offsetParent!==null);return {url:location.href,status:[...new Set((document.body.innerText.match(/AVAILABLE|frozen|Temporarily lifted|locked|no fraud alert|initial fraud alert|active alert/gi)||[]))].slice(0,6),actions:els.map(e=>({t:(e.innerText||e.value||'').trim().slice(0,38),id:e.id||undefined,cls:(typeof e.className==='string'?e.className.slice(0,38):undefined)})).filter(x=>x.t&&/freeze|lift|remove|add|temporary|permanent|alert/i.test(x.t)).slice(0,18)};});

await keep(); await esc(); await dismiss(); await page.waitForTimeout(1500);
// FREEZE via href
let ok=false;
for(const sel of ['a[href*="freezeStatus"]','a[href*="freeze"]']){ try{ await page.locator(sel).first().click({timeout:6000}); ok=true; log.push("freeze nav via "+sel); break; }catch{} }
if(!ok) log.push("freeze nav failed");
await page.waitForLoadState("networkidle",{timeout:15000}).catch(()=>{}); await page.waitForTimeout(2500); await keep(); await dismiss();
const fr=await grab(); writeFileSync(`${OUT}/ACTIONS-freeze.json`,JSON.stringify(fr,null,2));
log.push("FREEZE "+fr.url.replace("https://service.transunion.com","")+" | status:"+JSON.stringify(fr.status)+" | actions:"+JSON.stringify([...new Set(fr.actions.map(a=>a.t))]));
// FRAUD via href
let ok2=false;
for(const sel of ['a[href*="fraudAlert"]','a[href*="fraud"]']){ try{ await page.locator(sel).first().click({timeout:6000}); ok2=true; log.push("fraud nav via "+sel); break; }catch{} }
if(!ok2) log.push("fraud nav failed");
await page.waitForLoadState("networkidle",{timeout:15000}).catch(()=>{}); await page.waitForTimeout(2500); await keep(); await dismiss();
const fa=await grab(); writeFileSync(`${OUT}/ACTIONS-fraud.json`,JSON.stringify(fa,null,2));
log.push("FRAUD "+fa.url.replace("https://service.transunion.com","")+" | status:"+JSON.stringify(fa.status)+" | actions:"+JSON.stringify([...new Set(fa.actions.map(a=>a.t))]));
console.log(JSON.stringify(log,null,2));
await b.close();
