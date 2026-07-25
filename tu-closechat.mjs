import { chromium } from "playwright-core";
const b = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = b.contexts()[0].pages().find(p => /transunion/.test(p.url()));
const result = await page.evaluate(() => {
  const tried = [];
  // LivePerson chat close: try known close affordances across main doc + LP containers
  const sels = [
    '[aria-label="close"]','[aria-label="Close"]','button[title="Close"]',
    '.lp_close','.lpc_maximized-header__close','.lpview_close',
    '[data-lp-event="close"]','#lpChat [aria-label="close"]'
  ];
  for (const s of sels) {
    const el = document.querySelector(s);
    if (el) { try { el.click(); tried.push('clicked '+s); } catch(e){} }
  }
  // LivePerson often renders in an iframe — hide any chat iframe/container as a fallback
  let hidden = 0;
  document.querySelectorAll('iframe[src*="liveperson"],iframe[title*="chat" i],div[id*="lpChat"],div[class*="lpChat"],div[class*="LPMcontainer"]').forEach(e=>{ e.style.display='none'; hidden++; });
  return { tried, hidden };
});
console.log(JSON.stringify(result));
await b.close();
