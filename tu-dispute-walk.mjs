import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const U=process.env.TU_USER,P=process.env.TU_PASS;
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion|ciam/.test(p.url()))||ctx.pages()[0];
const dismiss=()=>page.evaluate(()=>{['button[title="Close"]','.lp_close','[aria-label="close"]'].forEach(s=>{const e=document.querySelector(s);if(e){try{e.click()}catch{}}});document.querySelectorAll('div[class*="LPMcontainer"],div[id*="lpChat"]').forEach(e=>e.style.display='none');});
const snap=async(label)=>{const s=await page.evaluate(()=>{const sel=el=>el.id?`#${CSS.escape(el.id)}`:(el.name?`[name="${el.name}"]`:(el.getAttribute('aria-label')?`[aria-label="${el.getAttribute('aria-label').replace(/"/g,"'")}"]`:null));const g=els=>[...els].map(el=>({t:(el.innerText||el.value&&''||'').trim().slice(0,45)||undefined,id:el.id||undefined,name:el.name||undefined,type:el.type||undefined,sel:sel(el),vis:el.offsetParent!==null}));return{url:location.href,title:document.title,headings:[...document.querySelectorAll('h1,h2,h3,legend')].map(h=>h.innerText.trim()).filter(t=>!/verify your email|verification link|full access/i.test(t)).slice(0,8),inputs:g(document.querySelectorAll('input,select,textarea')).filter(i=>i.type!=='hidden'),buttons:g(document.querySelectorAll('button,a[role=button],[type=submit],[role=button]')).filter(x=>x.t&&x.vis).slice(0,30)};});writeFileSync(`${OUT}/walk-${label}.json`,JSON.stringify(s,null,2));return s;};
const log=[];

// 1) login
if(/ciam|\/login/.test(page.url())){ await page.fill("#username",U).catch(()=>{}); await page.fill("#password",P).catch(()=>{}); try{await page.check("#rememberMe")}catch{} await Promise.all([page.waitForLoadState("networkidle",{timeout:30000}).catch(()=>{}),page.click("#kc-login").catch(()=>{})]); await page.waitForTimeout(3000); log.push("logged in -> "+page.url().slice(0,50)); }
// 2) intersticial
if(/Intersticial/i.test(page.url())){ await page.evaluate(()=>{const el=document.querySelector('#confirmSSO-button');if(el&&el.form)el.form.submit();}); await page.waitForLoadState("networkidle",{timeout:20000}).catch(()=>{}); await page.waitForTimeout(2500); log.push("SSO submitted -> "+page.url().slice(0,50)); }
// ensure dashboard
if(!/dashboard/.test(page.url())){ try{await page.getByRole("link",{name:"Home",exact:true}).first().click({timeout:6000})}catch{} await page.waitForTimeout(1500); }
await dismiss();
log.push("at: "+page.url().slice(0,55));
// 3) click Dispute tab
try{ await page.getByRole("link",{name:"Dispute",exact:true}).first().click({timeout:8000}); }catch{ try{await page.getByText("Dispute",{exact:true}).first().click({timeout:6000})}catch(e){log.push("dispute tab click failed")} }
await page.waitForLoadState("networkidle",{timeout:18000}).catch(()=>{}); await page.waitForTimeout(2500); await dismiss();
const s1=await snap("dispute-center"); log.push("DISPUTE CENTER: "+s1.url.slice(0,55)+" | "+s1.headings.slice(0,3).join(" / "));
// 4) try to start a new request
let started=false;
for(const name of ["Start a new request","Start a New Request","Start new request","Start","Begin"]){ try{ await page.getByText(name,{exact:false}).first().click({timeout:4000}); started=true; log.push("clicked start: "+name); break; }catch{} }
await page.waitForTimeout(2000); await dismiss();
const s2=await snap("dispute-after-start"); log.push("AFTER START: "+s2.url.slice(0,55)+" | "+s2.headings.slice(0,3).join(" / ")+" | buttons:"+s2.buttons.map(x=>x.t).filter(Boolean).slice(0,6).join(","));
console.log(JSON.stringify(log,null,2));
await b.close();
