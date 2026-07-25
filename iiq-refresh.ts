/**
 * iiq-refresh — refresh a client's IdentityIQ 3-bureau report by clicking "Refresh Now"
 * (#ucCreditReport_ibtnRefreshReport on CreditReport.aspx) — the FREE monthly refresh.
 * NEVER clicks "Purchase Report" (the paid à-la-carte option). Polls "Last Updated" until it
 * flips to today.
 *
 * Usage: node_modules/.bin/tsx iiq-refresh.ts <username> <password> <last4>
 */
import { chromium } from "playwright";
import { iiqLogin } from "@sweep/playwright-flows";

const [username, password, last4] = process.argv.slice(2);
if (!username || !password) { console.error("need <username> <password> [last4]"); process.exit(1); }

const browser = await chromium.launch({ headless: false, args: ["--window-size=1600,1100", "--disable-blink-features=AutomationControlled"] });
const context = await browser.newContext({ viewport: { width: 1600, height: 1100 }, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36", acceptDownloads: true });
await context.addInitScript(() => { Object.defineProperty(navigator, "webdriver", { get: () => undefined }); Object.defineProperty(navigator, "plugins", { get: () => [1,2,3] }); /* @ts-ignore */ window.chrome = { runtime: {} }; });
const page = await context.newPage();
const ctx: any = { page, context, sandboxDir: "/tmp/iiq-refresh", log: (m: string) => console.log("[iiq]", m), warnings: [], screenshots: [] };
const log = (m: string) => console.log("[iiq]", m);

const lastUpdated = async () => page.evaluate(() => {
  const el = (Array.from(document.querySelectorAll("*")) as HTMLElement[]).find(e => /last updated\s*[:]?\s*\d{1,2}\/\d{1,2}\/\d{2,4}/i.test(e.textContent || "") && (e.textContent || "").length < 120);
  const m = (el?.textContent || "").match(/last updated\s*[:]?\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i); return m ? m[1] : "";
});

try {
  await iiqLogin(ctx, username, password, last4);
  await page.waitForTimeout(3000);
  // baseline "Last Updated" lives on the Dashboard
  const before = await lastUpdated();
  log("Last Updated BEFORE (dashboard): " + (before || "(not found)"));
  await page.goto("https://member.identityiq.com/CreditReport.aspx", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForTimeout(6000);

  // click "Refresh Now" — the free refresh (id ucCreditReport_ibtnRefreshReport). NEVER Purchase Report.
  let clicked = false;
  for (const s of ['#ucCreditReport_ibtnRefreshReport', 'a:has-text("Refresh Now")', 'text="Refresh Now"']) {
    try { const el = page.locator(s).first(); await el.waitFor({ state: "visible", timeout: 8000 }); await el.scrollIntoViewIfNeeded(); await el.click(); clicked = true; log("CLICKED Refresh Now via " + s); break; } catch {}
  }
  if (!clicked) log("WARN: 'Refresh Now' not found");

  // IIQ may show a confirm dialog/page — accept the FREE refresh, never a purchase
  if (clicked) {
    await page.waitForTimeout(3000);
    for (const s of ['button:has-text("Yes")', 'button:has-text("Refresh")', 'button:has-text("Continue")', 'button:has-text("OK")', 'a:has-text("Refresh")', 'input[value*="Refresh" i]']) {
      try { const el = page.locator(s).first(); if (await el.isVisible({ timeout: 2000 })) { await el.click(); log("clicked confirm: " + s); break; } } catch {}
    }
    log("refresh requested — polling Dashboard 'Last Updated' for change (up to ~5 min)...");
    let after = before;
    for (let i = 0; i < 50; i++) {
      await page.waitForTimeout(6000);
      // the "Last Updated MM/DD/YY" lives on the Dashboard — check there
      try { await page.goto("https://member.identityiq.com/Dashboard.aspx", { waitUntil: "domcontentloaded", timeout: 20000 }); await page.waitForTimeout(2000); after = await lastUpdated(); } catch {}
      if (after && after !== before) { log("LAST UPDATED CHANGED: " + before + " -> " + after); break; }
      if (i % 4 === 0) log(`  still processing... ${(i + 1) * 6}s (Last Updated: ${after || "(none)"})`);
    }
    log("ORDER_DONE " + JSON.stringify({ clicked, dateBefore: before, dateAfter: after, changed: !!after && after !== before, url: page.url() }));
  } else {
    log("ORDER_DONE " + JSON.stringify({ clicked: false, dateBefore: before, url: page.url() }));
  }
  await page.waitForTimeout(60000);
} catch (e) { console.error("IIQ REFRESH FAIL", (e as Error).message); }
finally { await browser.close().catch(() => {}); }
