import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const COMMENT="This account was opened fraudulently and does not belong to me. I never authorized or opened this account. Under the FCRA, please investigate and delete this inaccurate item from my credit report."; // placeholder = swap for Phillip's CFPB text
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
const SAFE=/continue|agree|next|save and continue|start a new request|start new request|review/i;
const FORBID=/submit|file|confirm|finish|delete|remove|log me out|cancel/i;
const keep=async()=>{ try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1500,force:true});log.push("kept-alive");}catch{} };
const esc=async()=>{ try{const c=await ctx.newCDPSession(page);await c.send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",windowsVirtualKeyCode:27});await c.send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",windowsVirtualKeyCode:27});}catch{} };
const dismiss=()=>page.evaluate(()=>{['button[title="Close"]','.lp_close'].forEach(s=>{const e=document.querySelector(s);if(e){try{e.click()}catch{}}});document.querySelectorAll('div[class*="LPMcontainer"]').forEach(e=>e.style.display='none');});
const snap=async(n)=>{const s=await page.evaluate(()=>{const sel=el=>el.id?`#${CSS.escape(el.id)}`:(el.name?`[name="${el.name}"]`:null);const g=els=>[...els].map(el=>({t:(el.innerText||el.value&&''||'').trim().slice(0,50)||undefined,id:el.id||undefined,name:el.name||undefined,type:el.type||undefined,sel:sel(el),vis:el.offsetParent!==null})).filter(x=>x.vis&&(x.t||x.id));return{url:location.href,heads:[...document.querySelectorAll('h1,h2,h3,legend')].map(h=>h.innerText.trim()).filter(t=>!/full access|verify your email|verification link|email on file/i.test(t)).slice(0,6),inputs:g(document.querySelectorAll('input,select,textarea')),buttons:g(document.querySelectorAll('button,a[role=button],[type=submit],[role=button]')).slice(0,25)};});writeFileSync(`${OUT}/dw-${n}.json`,JSON.stringify(s,null,2));return s;};

for(let step=0; step<9; step++){
  await keep(); await esc(); await dismiss(); await page.waitForTimeout(800);
  const s=await snap("step"+step);
  const heads=s.heads.join(" / ");
  // found the comment box? fill + STOP
  const ta=s.inputs.find(i=>i.type==='textarea'||/comment|explanation|describe|tell us/i.test((i.name||'')+(i.t||'')));
  if(ta && ta.sel){
    try{ await page.fill(ta.sel, COMMENT); log.push(`STEP${step}: COMMENT BOX FOUND (${ta.sel}) -> filled, STOPPED before submit`); }
    catch(e){ log.push(`STEP${step}: comment box ${ta.sel} found but fill failed: ${e.message.split("\\n")[0]}`); }
    await snap("step"+step+"-comment-filled");
    break;
  }
  log.push(`STEP${step}: ${s.url.replace('https://service.transunion.com','')} | ${heads.slice(0,90)} | btns:[${s.buttons.map(x=>x.t).filter(Boolean).slice(0,6).join(", ")}]`);
  // pick a safe advance button (acknowledge checkbox first if present)
  try{ const cb=s.inputs.find(i=>i.type==='checkbox'); if(cb&&cb.sel){ await page.check(cb.sel).catch(()=>{}); } }catch{}
  // also try selecting a dispute item radio/checkbox to advance toward comment (NOT a delete)
  let advanced=false;
  const adv=s.buttons.find(x=>x.t&&SAFE.test(x.t)&&!FORBID.test(x.t));
  if(adv){ const target=adv.sel||`text=${adv.t}`; try{ await page.click(target,{timeout:5000}); log.push(`  -> clicked "${adv.t}"`); advanced=true; }catch(e){ log.push(`  -> click "${adv.t}" failed`); } }
  if(!advanced){ log.push("  -> no safe advance button; STOPPING"); break; }
  await page.waitForLoadState("networkidle",{timeout:12000}).catch(()=>{}); await page.waitForTimeout(1800);
}
console.log(JSON.stringify(log,null,2));
await b.close();
