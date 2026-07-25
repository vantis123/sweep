/**
 * fsn-hold — log into MFSN, open the Credit Report page, and HOLD the browser open
 * (no clicking) so Phillip can demonstrate the refresh flow live. Snapshots the URL +
 * Report Date every 10s so we can see when it changes to today's date.
 *
 * Usage: node_modules/.bin/tsx fsn-hold.ts <username> <password>
 */
import { chromium } from "playwright";
import { fsnLogin } from "@sweep/playwright-flows";

const [username, password] = process.argv.slice(2);
const browser = await chromium.launch({ headless: false, args: ["--window-size=1600,1100", "--disable-blink-features=AutomationControlled"] });
const context = await browser.newContext({ viewport: { width: 1600, height: 1100 }, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36", acceptDownloads: true });
await context.addInitScript(() => { Object.defineProperty(navigator, "webdriver", { get: () => undefined }); Object.defineProperty(navigator, "plugins", { get: () => [1,2,3] }); /* @ts-ignore */ window.chrome = { runtime: {} }; });
const page = await context.newPage();
const ctx: any = { page, context, sandboxDir: "/tmp/fsn-hold", log: (m: string) => console.log("[fsn]", m), warnings: [], screenshots: [] };

const reportDate = async () => page.evaluate(() => {
  const el = (Array.from(document.querySelectorAll("*")) as HTMLElement[]).find(e => /report date\s*:\s*[\d]/i.test(e.textContent || "") && (e.textContent || "").length < 120);
  const m = (el?.textContent || "").match(/report date\s*:\s*([\d\-/]+)/i); return m ? m[1] : "";
});

try {
  await fsnLogin(ctx, username, password);
  await page.waitForTimeout(3000);
  for (const s of ['a:has-text("Credit Report")', 'text="Credit Report"']) { try { await page.locator(s).first().click({ timeout: 2500 }); break; } catch {} }
  await page.waitForTimeout(6000);
  console.log("[fsn] HELD OPEN at:", page.url(), "— NOT clicking anything. Phillip, go ahead and show me the refresh.");
  let last = "";
  for (let i = 0; i < 180; i++) {           // ~30 min, snapshot every 10s
    const d = await reportDate().catch(() => "");
    if (d && d !== last) { console.log(`[fsn] t=${i*10}s  URL=${page.url()}  ReportDate=${d}${last && d !== last ? "  <<< CHANGED" : ""}`); last = d; }
    else if (i % 6 === 0) console.log(`[fsn] t=${i*10}s  URL=${page.url()}  ReportDate=${d || "(none)"}`);
    await page.waitForTimeout(10000);
  }
} catch (e) { console.error("HOLD FAIL", (e as Error).message); }
finally { await browser.close().catch(() => {}); }
