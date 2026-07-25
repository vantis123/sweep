import { chromium } from "playwright-core";
const U = process.env.TU_USER, P = process.env.TU_PASS;
if (!U || !P) { console.log("missing creds"); process.exit(1); }
const b = await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx = b.contexts()[0];
let page = ctx.pages().find(p => /ciam|transunion/.test(p.url()));
if (!page) { console.log("no TU page"); process.exit(1); }
await page.fill("#username", U);
await page.fill("#password", P);
try { await page.check("#rememberMe"); } catch {}
await Promise.all([
  page.waitForLoadState("networkidle", { timeout: 30000 }).catch(()=>{}),
  page.click("#kc-login"),
]);
await page.waitForTimeout(3500);
console.log("after-submit URL:", page.url());
const heads = await page.evaluate(() => [...document.querySelectorAll("h1,h2,h3,legend,label")].map(h=>h.innerText.trim()).filter(Boolean).slice(0,8));
console.log("headings:", JSON.stringify(heads));
await b.close();
