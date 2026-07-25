/**
 * iiq-check-freshness — headless login + freshness check for IdentityIQ (read-only).
 * Logs in, detects invalid/locked/inactive, reads Dashboard "Last Updated: MM/DD/YYYY".
 * NEVER clicks Refresh/Purchase. Prints: FRESHNESS {ok, login, lastUpdated, daysAgo, fresh}
 *
 * Usage: node_modules/.bin/tsx iiq-check-freshness.ts <username> <password> [last4] [lastPulledISO]
 */
import { chromium } from "playwright";
import { iiqLogin } from "@sweep/playwright-flows";

const [username, password, last4, lastPulledISO] = process.argv.slice(2);
if (!username || !password) { console.error("need <username> <password> [last4]"); process.exit(1); }

const browser = await chromium.launch({ headless: true, args: ["--window-size=1600,1100", "--disable-blink-features=AutomationControlled"] });
const context = await browser.newContext({ viewport: { width: 1600, height: 1100 }, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36" });
await context.addInitScript(() => { Object.defineProperty(navigator, "webdriver", { get: () => undefined }); Object.defineProperty(navigator, "plugins", { get: () => [1,2,3] }); /* @ts-ignore */ window.chrome = { runtime: {} }; });
const page = await context.newPage();
const ctx: any = { page, context, sandboxDir: "/tmp/iiq-fresh", log: () => {}, warnings: [], screenshots: [] };

try {
  await iiqLogin(ctx, username, password, last4);
  await page.waitForTimeout(3000);
  const url = page.url();
  // inactive / billing-suspended accounts route to a membership/billing page
  const body = (await page.evaluate(() => document.body?.innerText || "")).toLowerCase();
  if (/reactivat|suspend|past due|billing|update.*payment|membership.*expired/i.test(body) && !/dashboard/i.test(url)) {
    console.log("FRESHNESS " + JSON.stringify({ ok: true, site: "iiq", needsReactivation: true, fresh: false, reportUrl: url, note: "IIQ account appears INACTIVE/suspended (billing) — cannot pull. Ask client to update payment." }));
    await browser.close().catch(() => {});
    process.exit(0);
  }
  // read Dashboard "Last Updated: MM/DD/YYYY"
  try { await page.goto("https://member.identityiq.com/Dashboard.aspx", { waitUntil: "domcontentloaded", timeout: 20000 }); await page.waitForTimeout(2500); } catch {}
  const lastUpdated = await page.evaluate(() => {
    const el = (Array.from(document.querySelectorAll("*")) as HTMLElement[]).find(e => /last updated\s*[:]?\s*\d{1,2}\/\d{1,2}\/\d{2,4}/i.test(e.textContent || "") && (e.textContent || "").length < 120);
    const m = (el?.textContent || "").match(/last updated\s*[:]?\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i); return m ? m[1] : "";
  });
  let daysAgo: number | null = null;
  if (lastUpdated) { const d = new Date(lastUpdated); if (!isNaN(d.getTime())) daysAgo = Math.round((Date.now() - d.getTime()) / 86400000); }
  let fresh = true;
  if (lastPulledISO && daysAgo != null) { const lp = Math.round((Date.now() - new Date(lastPulledISO).getTime()) / 86400000); fresh = daysAgo < lp; }
  console.log("FRESHNESS " + JSON.stringify({ ok: true, site: "iiq", login: "WORKS", lastUpdated, daysAgo, fresh, reportUrl: url }));
} catch (e) {
  console.log("FRESHNESS " + JSON.stringify({ ok: false, site: "iiq", error: (e as Error).message }));
} finally { await browser.close().catch(() => {}); }
