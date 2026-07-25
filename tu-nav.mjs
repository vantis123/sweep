import { chromium } from "playwright-core";
const target = process.argv[2] || "https://www.transunion.com/credit-freeze";
const b = await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx = b.contexts()[0];
let page = ctx.pages().find(p => /transunion|tui|ciam/.test(p.url())) || ctx.pages()[0] || await ctx.newPage();
await page.goto(target, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(e => console.log("nav warn:", e.message));
await page.bringToFront();
console.log("now at:", page.url());
await b.close();
