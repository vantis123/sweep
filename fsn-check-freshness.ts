/**
 * fsn-check-freshness — the monthly-loop GATE for MFSN.
 * Logs into a client's MyFreeScoreNow, reads "View Last Update: X days ago" from the dashboard,
 * and reports whether a fresh 3-bureau report is available. NEVER clicks "Order Updated Report"
 * ($19.95 paid pull) — MFSN auto-refreshes the report monthly for free, so we only PULL the
 * existing "View Last Report" once it's new.
 *
 * Usage: node_modules/.bin/tsx fsn-check-freshness.ts <username> <password> [lastPulledISO]
 * Prints: FRESHNESS {ok, lastUpdateText, daysAgo, reportUrl, fresh}
 *   fresh = true when daysAgo is small enough that this is a new cycle's report vs lastPulled.
 */
import { chromium } from "playwright";
import { fsnLogin } from "@sweep/playwright-flows";

const [username, password, lastPulledISO] = process.argv.slice(2);
if (!username || !password) { console.error("need <username> <password>"); process.exit(1); }

const browser = await chromium.launch({ headless: true, args: ["--window-size=1920,1200", "--disable-blink-features=AutomationControlled"] });
const context = await browser.newContext({
  viewport: { width: 1920, height: 1200 },
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
});
await context.addInitScript(() => {
  Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  Object.defineProperty(navigator, "languages", { get: () => ["en-US", "en"] });
  Object.defineProperty(navigator, "plugins", { get: () => [1, 2, 3, 4, 5] });
  // @ts-ignore
  window.chrome = { runtime: {} };
});
const page = await context.newPage();
const ctx: any = { page, context, sandboxDir: "/tmp/fsn-fresh", log: () => {}, warnings: [], screenshots: [] };

function parseDaysAgo(text: string): number | null {
  const t = text.toLowerCase();
  let m = t.match(/(\d+)\s*day/);        if (m) return +m[1];
  if (/today|hour|minute|just now/.test(t)) return 0;
  m = t.match(/(\d+)\s*month/);          if (m) return +m[1] * 30;
  m = t.match(/(\d+)\s*week/);           if (m) return +m[1] * 7;
  return null;
}

try {
  await fsnLogin(ctx, username, password);
  await page.waitForTimeout(4000);
  // inactive subscription / lapsed card → MFSN routes to account-reactivation. Can't pull — needs card update.
  if (/account-reactivation|reactivat/i.test(page.url())) {
    console.log("FRESHNESS " + JSON.stringify({ ok: true, site: "new", needsReactivation: true, fresh: false, reportUrl: page.url(), note: "Account is INACTIVE (reactivation required) — subscription/card lapsed. Cannot pull a report. Trigger disputes_notify_card_update to ask the client to update their card on file." }));
    await browser.close().catch(() => {});
    process.exit(0);
  }
  const info = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll("*")) as HTMLElement[];
    // LEGACY site (member.myfreescorenow.com): "View Last Update: X days ago"
    const legacy = els.find(el => /view\s*last\s*update/i.test((el.textContent || "")) && (el.textContent || "").length < 60);
    // NEW site (app.myfreescorenow.com): "...Report from <Bureau> as of <Month DD, YYYY>"
    let asOf = "";
    const asOfEl = els.find(el => /\bas of\b\s+[A-Z][a-z]+\s+\d{1,2},?\s+\d{4}/.test(el.textContent || "") && (el.textContent || "").length < 200);
    if (asOfEl) { const m = (asOfEl.textContent || "").match(/as of\s+([A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/); asOf = m ? m[1] : ""; }
    const link = (Array.from(document.querySelectorAll('a[href*="smart-3b"], a[href*="credit-report"]')) as HTMLAnchorElement[])[0];
    return {
      site: location.host.includes("app.myfreescorenow") ? "new" : "legacy",
      lastUpdateText: legacy ? (legacy.textContent || "").trim().replace(/\s+/g, " ") : "",
      asOfDate: asOf,
      reportUrl: link ? link.href : "",
    };
  });
  let daysAgo = parseDaysAgo(info.lastUpdateText);
  if (daysAgo == null && info.asOfDate) {
    const d = new Date(info.asOfDate);
    if (!isNaN(d.getTime())) daysAgo = Math.round((Date.now() - d.getTime()) / 86400000);
  }
  // fresh = report updated since we last pulled (or first ever). Default cycle ~30d.
  let fresh = true;
  if (lastPulledISO && daysAgo != null) {
    const lastPulledDaysAgo = Math.round((Date.now() - new Date(lastPulledISO).getTime()) / 86400000);
    fresh = daysAgo < lastPulledDaysAgo; // report's update is more recent than our last pull
  }
  console.log("FRESHNESS " + JSON.stringify({ ok: true, site: info.site, lastUpdateText: info.lastUpdateText, asOfDate: info.asOfDate, daysAgo, reportUrl: info.reportUrl, fresh, note: fresh ? "New report available — safe to pull free. Do NOT click Order ($19.95)." : "No new report yet — wait for the monthly auto-refresh; do not pay to re-order." }));
} catch (e) {
  console.log("FRESHNESS " + JSON.stringify({ ok: false, error: (e as Error).message }));
} finally { await browser.close().catch(() => {}); }
