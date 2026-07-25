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
await keep();await esc();
log.push("start at: "+page.url().replace("https://service.transunion.com",""));
// get back to categories via the back link if needed
if(!/disputeCategories/.test(page.url())){ try{ await page.locator("a.dispute-back-link").first().click({timeout:5000}); log.push("clicked Dispute Center back link"); await page.waitForTimeout(2000);}catch{ log.push("back link not found"); } }
await keep();
// re-open the account dispute
try{ await page.locator("a.disputable.account").first().click({timeout:6000}); log.push("re-opened a.disputable.account"); }catch(e){log.push("account click failed:"+e.message.split("\n")[0]);}
await page.waitForTimeout(2000); await keep();
// previously disputed? -> No
try{ await page.check("#prevDisputedNo",{timeout:4000}); await page.click("#Continue",{timeout:3000}); log.push("prevDisputed=No -> Continue"); }catch{ log.push("prevDisputed step skipped/failed"); }
await page.waitForTimeout(2500); await keep();
// reason -> It is not mine
try{ await page.check("#not-mine",{timeout:5000}); log.push("selected #not-mine (fraudulent/not mine)"); }catch(e){ log.push("not-mine select failed:"+e.message.split("\n")[0]); }
await page.waitForTimeout(1500);
try{ await page.getByRole("button",{name:/continue/i}).first().click({timeout:4000}); log.push("clicked CONTINUE"); }catch{ try{await page.click("#Continue",{timeout:3000});log.push("clicked #Continue");}catch{log.push("continue failed");} }
await page.waitForLoadState("networkidle",{timeout:12000}).catch(()=>{}); await page.waitForTimeout(3000); await keep(); await esc();
// capture result
const s=await page.evaluate(()=>{const g=sel=>[...document.querySelectorAll(sel)].filter(e=>e.offsetParent!==null).map(e=>({id:e.id||undefined,name:e.name||undefined,placeholder:e.placeholder||undefined,sel:e.id?`#${CSS.escape(e.id)}`:(e.name?`[name="${e.name}"]`:null)}));return{url:location.href,heads:[...document.querySelectorAll('h1,h2,h3,legend,label')].map(h=>h.innerText.trim()).filter(t=>t&&t.length<70&&!/faq|full access|why can|why don|who makes|where does/i.test(t)).slice(0,8),textareas:g('textarea'),radios:g('input[type=radio]').slice(0,8),buttons:[...document.querySelectorAll('button,input[type=submit]')].filter(e=>e.offsetParent!==null).map(e=>(e.innerText||e.value||'').trim()).filter(Boolean).slice(0,6)};});
writeFileSync(`${OUT}/dispute-notmine-screen.json`,JSON.stringify(s,null,2));
log.push("SCREEN:"+s.url.replace("https://service.transunion.com","")+" | "+s.heads.join(" / "));
log.push("radios:"+JSON.stringify(s.radios)+" | textareas:"+JSON.stringify(s.textareas)+" | buttons:"+JSON.stringify(s.buttons));
if(s.textareas[0]&&s.textareas[0].sel){ await page.fill(s.textareas[0].sel,COMMENT); log.push("✅✅✅ COMMENT WRITTEN into "+s.textareas[0].sel+" — STOPPED before submit. Verify it on screen."); }
console.log(JSON.stringify(log,null,2));
await b.close();
