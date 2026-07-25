// Click a selector (or a link by visible text) in the TU debug tab, wait, report new state.
import { chromium } from "playwright-core";
const arg = process.argv[2];                 // CSS selector
const byText = process.argv[3];              // optional: visible text to match a link/button
const b = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = b.contexts()[0].pages().find(p => /transunion|ciam/.test(p.url()));
try {
  if (byText) { await page.getByText(byText, { exact: false }).first().click({ timeout: 15000 }); }
  else { await page.click(arg, { timeout: 15000 }); }
} catch (e) { console.log("click warn:", e.message.split("\n")[0]); }
await page.waitForLoadState("networkidle", { timeout: 25000 }).catch(()=>{});
await page.waitForTimeout(2500);
const heads = await page.evaluate(() => [...document.querySelectorAll("h1,h2,h3")].map(h=>h.innerText.trim()).filter(Boolean).slice(0,6));
console.log("now:", page.url());
console.log("headings:", JSON.stringify(heads));
await b.close();
