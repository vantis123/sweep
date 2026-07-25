import { chromium } from "playwright-core";
const b=await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx=b.contexts()[0];
let page=ctx.pages().find(p=>/transunion/.test(p.url()))||ctx.pages()[0];
await page.bringToFront();
// 1) dismiss native Chrome password-leak bubble
for(let i=0;i<2;i++){ await page.keyboard.press("Escape").catch(()=>{}); await page.waitForTimeout(400); }
// 2) keep the session alive — click KEEP ME LOGGED IN (page DOM idle modal)
let kept="not found";
for(const t of ["KEEP ME LOGGED IN","Keep me logged in","Keep me logged"]){ try{ await page.getByText(t,{exact:false}).first().click({timeout:4000}); kept="clicked: "+t; break; }catch{} }
await page.waitForTimeout(1500);
// dismiss chat too
await page.evaluate(()=>{['button[title="Close"]','.lp_close','[aria-label="close"]'].forEach(s=>{const e=document.querySelector(s);if(e){try{e.click()}catch{}}});document.querySelectorAll('div[class*="LPMcontainer"]').forEach(e=>e.style.display='none');});
const h=await page.evaluate(()=>[...document.querySelectorAll('h1,h2,h3')].map(x=>x.innerText.trim()).slice(0,5));
console.log("keep-alive:",kept);
console.log("url:",page.url());
console.log("headings:",JSON.stringify(h));
await b.close();
