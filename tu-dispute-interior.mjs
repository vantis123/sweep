import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
const keepalive=async()=>{ for(const t of ["KEEP ME LOGGED IN","Keep me logged in"]){ try{await page.getByText(t,{exact:false}).first().click({timeout:2500}); log.push("kept session alive");}catch{} } };
const dismiss=()=>page.evaluate(()=>{['button[title="Close"]','.lp_close','[aria-label="close"]'].forEach(s=>{const e=document.querySelector(s);if(e){try{e.click()}catch{}}});document.querySelectorAll('div[class*="LPMcontainer"]').forEach(e=>e.style.display='none');});
const snap=async(label)=>{const s=await page.evaluate(()=>{const sel=el=>el.id?`#${CSS.escape(el.id)}`:(el.name?`[name="${el.name}"]`:(el.getAttribute('aria-label')?`[aria-label="${el.getAttribute('aria-label').replace(/"/g,"'")}"]`:null));const g=els=>[...els].map(el=>({t:(el.innerText||'').trim().slice(0,45)||undefined,id:el.id||undefined,name:el.name||undefined,type:el.type||undefined,sel:sel(el),vis:el.offsetParent!==null})).filter(x=>x.vis&&(x.t||x.id));return{url:location.href,title:document.title,headings:[...document.querySelectorAll('h1,h2,h3,legend')].map(h=>h.innerText.trim()).slice(0,8),inputs:g(document.querySelectorAll('input,select,textarea')),buttons:g(document.querySelectorAll('button,a[role=button],[type=submit],[role=button]')).slice(0,30)};});writeFileSync(`${OUT}/int-${label}.json`,JSON.stringify(s,null,2));return s;};

await keepalive(); await dismiss();
// click Dispute tab
try{ await page.getByRole("link",{name:"Dispute",exact:true}).first().click({timeout:8000}); log.push("clicked Dispute tab"); }catch{ try{await page.getByText("Dispute",{exact:true}).first().click({timeout:6000}); log.push("clicked Dispute (text)");}catch(e){log.push("Dispute tab FAILED");} }
await page.waitForLoadState("networkidle",{timeout:18000}).catch(()=>{}); await page.waitForTimeout(2500); await keepalive(); await dismiss();
const s1=await snap("dispute-center"); log.push("DISPUTE CENTER url:"+s1.url.replace("https://service.transunion.com","")+" | heads:"+s1.headings.filter(h=>!/full access|email/i.test(h)).slice(0,3).join(" / "));
// find + click start a new request
let started=false;
for(const name of ["Start a new request","Start a New Request","Start new request","Start New Request","Start"]){ try{ await page.getByText(name,{exact:false}).first().click({timeout:3500}); started=true; log.push("clicked start: "+name); break; }catch{} }
if(!started) log.push("no start button matched");
await page.waitForTimeout(2500); await keepalive(); await dismiss();
const s2=await snap("dispute-start"); log.push("AFTER START url:"+s2.url.replace("https://service.transunion.com","")+" | heads:"+s2.headings.filter(h=>!/full access|email/i.test(h)).slice(0,3).join(" / ")+" | btns:"+s2.buttons.map(x=>x.t).filter(Boolean).slice(0,8).join(","));
console.log(JSON.stringify(log,null,2));
await b.close();
