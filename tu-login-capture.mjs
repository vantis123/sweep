import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const U=process.env.TU_USER,P=process.env.TU_PASS;
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion|ciam/.test(p.url()))||ctx.pages()[0];
const log=[];
const esc=async()=>{try{const c=await ctx.newCDPSession(page);for(let i=0;i<2;i++){await c.send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",windowsVirtualKeyCode:27});await c.send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",windowsVirtualKeyCode:27});await page.waitForTimeout(300);}}catch{}};
const keep=async()=>{try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}};
const dismiss=()=>page.evaluate(()=>{['button[title="Close"]','.lp_close'].forEach(s=>{const e=document.querySelector(s);if(e){try{e.click()}catch{}}});document.querySelectorAll('div[class*="LPMcontainer"]').forEach(e=>e.style.display='none');});
// LOGIN — careful: wait for field, fill, verify, escape breach, submit
if(/ciam|authenticate|Log in/.test(page.url())){
  await page.waitForSelector("#username",{timeout:15000}).catch(()=>{});
  await page.fill("#username",U); await page.fill("#password",P);
  await esc(); // kill breach bubble if present before submit
  const filled=await page.evaluate(()=>!!(document.querySelector("#username")?.value&&document.querySelector("#password")?.value));
  log.push("fields filled:"+filled);
  await page.click("#kc-login").catch(()=>{});
  await page.waitForTimeout(3500); await esc();
  if(/Intersticial/i.test(page.url())){ await page.evaluate(()=>{const el=document.querySelector('#confirmSSO-button');if(el&&el.form)el.form.submit();}); await page.waitForTimeout(3000); }
  log.push("post-login url:"+page.url().replace("https://service.transunion.com","").slice(0,45));
}
await keep(); await esc(); await dismiss();
if(/ciam|authenticate/.test(page.url())){ log.push("STILL ON LOGIN — needs manual login"); console.log(JSON.stringify(log,null,2)); await b.close(); process.exit(0); }
const grab=()=>page.evaluate(()=>{const els=[...document.querySelectorAll('a,button,input[type=submit],[role=button]')].filter(e=>e.offsetParent!==null);return {url:location.href,status:[...new Set((document.body.innerText.match(/AVAILABLE|frozen|Temporarily lifted|locked|no fraud alert|initial fraud alert/gi)||[]))].slice(0,6),actions:els.map(e=>({t:(e.innerText||e.value||'').trim().slice(0,38),id:e.id||undefined,cls:(typeof e.className==='string'?e.className.slice(0,35):undefined)})).filter(x=>x.t&&/add a freeze|remove.*freeze|lift|add a fraud|remove.*alert|freeze your|manage|temporary|permanent/i.test(x.t)).slice(0,15)};});
// Credit Freeze
try{await page.getByRole("link",{name:"Credit Freeze",exact:true}).first().click({timeout:8000});}catch{try{await page.getByText("Credit Freeze",{exact:true}).first().click({timeout:5000})}catch{}}
await page.waitForLoadState("networkidle",{timeout:15000}).catch(()=>{}); await page.waitForTimeout(2500); await keep(); await dismiss();
const fr=await grab(); writeFileSync(`${OUT}/ACTIONS-freeze.json`,JSON.stringify(fr,null,2));
log.push("FREEZE "+fr.url.replace("https://service.transunion.com","")+" | status:"+JSON.stringify(fr.status)+" | actions:"+JSON.stringify(fr.actions.map(a=>a.t)));
// Fraud Alerts
try{await page.getByRole("link",{name:"Fraud Alerts",exact:true}).first().click({timeout:8000});}catch{try{await page.getByText("Fraud Alerts",{exact:true}).first().click({timeout:5000})}catch{}}
await page.waitForLoadState("networkidle",{timeout:15000}).catch(()=>{}); await page.waitForTimeout(2500); await keep(); await dismiss();
const fa=await grab(); writeFileSync(`${OUT}/ACTIONS-fraud.json`,JSON.stringify(fa,null,2));
log.push("FRAUD "+fa.url.replace("https://service.transunion.com","")+" | status:"+JSON.stringify(fa.status)+" | actions:"+JSON.stringify(fa.actions.map(a=>a.t)));
console.log(JSON.stringify(log,null,2));
await b.close();
