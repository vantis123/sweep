import { chromium } from "playwright-core";
import { writeFileSync } from "fs";
const OUT="/Users/Krownz/kmk-report-engine/browser/selectors/transunion";
const COMMENT="This account was opened fraudulently and does not belong to me. I never authorized or opened it. Under the FCRA, please investigate and delete this fraudulent account from my credit report.";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
const log=[];
const keep=async()=>{try{await page.getByText("KEEP ME LOGGED IN",{exact:false}).first().click({timeout:1000,force:true});}catch{}};
const esc=async()=>{try{const c=await ctx.newCDPSession(page);await c.send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",windowsVirtualKeyCode:27});await c.send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",windowsVirtualKeyCode:27});}catch{}};
const reasons=async()=>page.evaluate(()=>{const out=[];document.querySelectorAll('input[type=radio]').forEach(r=>{if(r.offsetParent===null)return;let lbl='';if(r.id){const l=document.querySelector(`label[for="${r.id}"]`);if(l)lbl=l.innerText.trim();}if(!lbl&&r.closest('label'))lbl=r.closest('label').innerText.trim();out.push({id:r.id,name:r.name,label:lbl.slice(0,55),sel:r.id?`#${CSS.escape(r.id)}`:null});});return out;});

await keep();await esc();
// back out to the dispute center
try{ await page.getByText("RETURN TO DISPUTE",{exact:false}).first().click({timeout:5000}); log.push("clicked RETURN TO DISPUTE"); }catch{ try{await page.locator("a.dispute-back-link").first().click({timeout:4000});log.push("clicked back link");}catch{log.push("no back control");} }
await page.waitForTimeout(2500); await keep();
// if landed on dispute.page acknowledge -> AGREE & CONTINUE
if(/\/dispute\.page/.test(page.url())){ try{await page.getByText("AGREE & CONTINUE",{exact:false}).first().click({timeout:4000});log.push("AGREE & CONTINUE");await page.waitForTimeout(2500);}catch{} }
await keep();
log.push("now at: "+page.url().replace("https://service.transunion.com",""));
// re-open the account
try{ await page.locator("a.disputable.account").first().click({timeout:6000}); log.push("opened APPLE CARD dispute"); }catch(e){log.push("account open failed:"+e.message.split("\n")[0]);}
await page.waitForTimeout(2000); await keep();
// previously disputed -> No
try{ await page.check("#prevDisputedNo",{timeout:4000}); await page.click("#Continue",{timeout:3000}); log.push("prevDisputed=No"); }catch{log.push("prevDisputed skipped");}
await page.waitForTimeout(2500); await keep();
// reason: It is not mine
try{ await page.check("#not-mine",{timeout:5000}); log.push("selected 'It is not mine'"); await page.waitForTimeout(800); await page.getByRole("button",{name:/continue/i}).first().click({timeout:4000}); log.push("continued"); }catch(e){log.push("not-mine path failed:"+e.message.split("\n")[0]);}
await page.waitForLoadState("networkidle",{timeout:12000}).catch(()=>{}); await page.waitForTimeout(3000); await keep(); await esc();
// not-mine sub-reasons: pick the fraud one
const rs=await reasons();
log.push("not-mine sub-reasons: "+JSON.stringify(rs.map(r=>r.label)));
const fraud=rs.find(r=>/fraud|never opened|identity theft|not mine|someone else|did not open|unauthorized/i.test(r.label));
if(fraud&&fraud.sel){ try{await page.check(fraud.sel);log.push("✅ selected fraud sub-reason: '"+fraud.label+"'");}catch{log.push("fraud sub-reason check failed");}
  await page.waitForTimeout(800);
  try{await page.getByRole("button",{name:/continue/i}).first().click({timeout:4000});log.push("continued past sub-reason");}catch{}
  await page.waitForTimeout(3000); await keep();
}
// comment box
const s=await page.evaluate(()=>{const g=sel=>[...document.querySelectorAll(sel)].filter(e=>e.offsetParent!==null).map(e=>({id:e.id||undefined,name:e.name||undefined,sel:e.id?`#${CSS.escape(e.id)}`:(e.name?`[name="${e.name}"]`:null)}));return{url:location.href,heads:[...document.querySelectorAll('h1,h2,h3,legend,label')].map(h=>h.innerText.trim()).filter(t=>t&&t.length<60&&/comment|explain|tell us|describe|additional|statement/i.test(t)).slice(0,5),textareas:g('textarea'),buttons:[...document.querySelectorAll('button')].filter(e=>e.offsetParent!==null).map(e=>e.innerText.trim()).filter(Boolean).slice(0,6)};});
writeFileSync(`${OUT}/dispute-fraud-comment.json`,JSON.stringify(s,null,2));
log.push("SCREEN:"+s.url.replace("https://service.transunion.com","")+" | textareas:"+JSON.stringify(s.textareas)+" | buttons:"+JSON.stringify(s.buttons));
if(s.textareas[0]&&s.textareas[0].sel){ await page.fill(s.textareas[0].sel,COMMENT); log.push("✅✅✅ COMMENT WRITTEN into "+s.textareas[0].sel+" — STOPPED before submit."); }
console.log(JSON.stringify(log,null,2));
await b.close();
