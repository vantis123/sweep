import { chromium } from "playwright-core";
const b = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = b.contexts()[0].pages().find(p => /transunion|ciam/.test(p.url()));
// try several strategies
const tries = [
  async () => { await page.locator('#confirmSSO-button').click({ timeout: 6000, force: true }); return "force-click #confirmSSO-button"; },
  async () => { await page.locator('button[aria-label="continue to enter site"]').click({ timeout: 6000, force: true }); return "force-click aria"; },
  async () => { await page.evaluate(() => { const el=document.querySelector('#confirmSSO-button')||document.querySelector('[aria-label="continue to enter site"]'); if(el){el.click(); return true;} return false; }); return "dom .click()"; },
];
let used="none";
for (const t of tries) { try { used = await t(); if (used) break; } catch(e){ /* next */ } }
await page.waitForLoadState("networkidle",{timeout:25000}).catch(()=>{});
await page.waitForTimeout(3000);
const heads = await page.evaluate(()=>[...document.querySelectorAll("h1,h2,h3")].map(h=>h.innerText.trim()).filter(Boolean).slice(0,6));
console.log("strategy:", used); console.log("now:", page.url()); console.log("headings:", JSON.stringify(heads));
await b.close();
