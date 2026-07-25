import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const U=process.env.TU_USER,P=process.env.TU_PASS;
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion|ciam/.test(p.url()))||ctx.pages()[0];
const log=[];
const keep=async()=>{try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}};
const dismiss=()=>page.evaluate(()=>{['button[title="Close"]','.lp_close'].forEach(s=>{const e=document.querySelector(s);if(e){try{e.click()}catch{}}});document.querySelectorAll('div[class*="LPMcontainer"]').forEach(e=>e.style.display='none');});
// re-auth if needed
if(/ciam|\/login|Log in to your account/.test(page.url())){
  await page.fill("#username",U).catch(()=>{}); await page.fill("#password",P).catch(()=>{});
  await Promise.all([page.waitForLoadState("networkidle",{timeout:30000}).catch(()=>{}),page.click("#kc-login").catch(()=>{})]); await page.waitForTimeout(3000);
  if(/Intersticial/i.test(page.url())){ await page.evaluate(()=>{const el=document.querySelector('#confirmSSO-button');if(el&&el.form)el.form.submit();}); await page.waitForTimeout(3000); }
  log.push("re-authed -> "+page.url().replace("https://service.transunion.com",""));
}
await keep(); await dismiss();
const grabActions=(label)=>page.evaluate((lbl)=>{
  const els=[...document.querySelectorAll('a,button,input[type=submit],[role=button]')].filter(e=>e.offsetParent!==null);
  const acts=els.map(e=>({t:(e.innerText||e.value||'').trim().slice(0,40),id:e.id||undefined,cls:(typeof e.className==='string'?e.className.slice(0,40):undefined),sel:e.id?`#${e.id}`:null})).filter(x=>x.t&&/freeze|lift|remove|add|temporary|permanent|alert|update|continue/i.test(x.t));
  const status=document.body.innerText.match(/AVAILABLE|frozen|Temporarily lifted|locked|no fraud alert|initial fraud alert|active/gi);
  return {url:location.href, actions:acts.slice(0,20), statusHits:[...new Set(status||[])].slice(0,6)};
},label);
// CREDIT FREEZE
try{ await page.getByRole("link",{name:"Credit Freeze",exact:true}).first().click({timeout:8000}); }catch{ try{await page.getByText("Credit Freeze",{exact:true}).first().click({timeout:5000})}catch{} }
await page.waitForLoadState("networkidle",{timeout:15000}).catch(()=>{}); await page.waitForTimeout(2500); await keep(); await dismiss();
const fr=await grabActions("freeze"); writeFileSync(`${OUT}/ACTIONS-freeze.json`,JSON.stringify(fr,null,2));
log.push("FREEZE "+fr.url.replace("https://service.transunion.com","")+" status:"+JSON.stringify(fr.statusHits)+" actions:"+JSON.stringify(fr.actions.map(a=>a.t)));
// FRAUD ALERTS
try{ await page.getByRole("link",{name:"Fraud Alerts",exact:true}).first().click({timeout:8000}); }catch{ try{await page.getByText("Fraud Alerts",{exact:true}).first().click({timeout:5000})}catch{} }
await page.waitForLoadState("networkidle",{timeout:15000}).catch(()=>{}); await page.waitForTimeout(2500); await keep(); await dismiss();
const fa=await grabActions("fraud"); writeFileSync(`${OUT}/ACTIONS-fraud.json`,JSON.stringify(fa,null,2));
log.push("FRAUD "+fa.url.replace("https://service.transunion.com","")+" status:"+JSON.stringify(fa.statusHits)+" actions:"+JSON.stringify(fa.actions.map(a=>a.t)));
console.log(JSON.stringify(log,null,2));
await b.close();
