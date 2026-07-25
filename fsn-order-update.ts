/**
 * fsn-order-update — clicks "Order An Updated One" on the NEW MFSN UI to pull a FRESH report
 * (free monthly refresh once past the cycle). Does NOT just download the current report.
 *
 * Usage: node_modules/.bin/tsx fsn-order-update.ts <username> <password>
 */
import { chromium } from "playwright";
import { fsnLogin } from "@sweep/playwright-flows";

const [username, password] = process.argv.slice(2);
if (!username || !password) { console.error("need <username> <password>"); process.exit(1); }

const browser = await chromium.launch({ headless: false, args: ["--window-size=1600,1100", "--disable-blink-features=AutomationControlled"] });
const context = await browser.newContext({
  viewport: { width: 1600, height: 1100 },
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  acceptDownloads: true,
});
await context.addInitScript(() => {
  Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  Object.defineProperty(navigator, "languages", { get: () => ["en-US", "en"] });
  Object.defineProperty(navigator, "plugins", { get: () => [1, 2, 3, 4, 5] });
  // @ts-ignore
  window.chrome = { runtime: {} };
});
const page = await context.newPage();
const ctx: any = { page, context, sandboxDir: "/tmp/fsn-order", log: (m: string) => console.log("[fsn]", m), warnings: [], screenshots: [] };

const log = (m: string) => console.log("[fsn]", m);
try {
  await fsnLogin(ctx, username, password);
  await page.waitForTimeout(3000);
  // go to the credit report page (new UI)
  for (const s of ['a:has-text("Credit Report")', 'text="Credit Report"']) {
    try { await page.locator(s).first().click({ timeout: 2500 }); log("clicked nav: " + s); break; } catch {}
  }
  // wait for the report + its refresh button to render (heavier reports load slower)
  try { await page.getByText(/Refresh Your 3B Report|Order An Updated One/i).first().waitFor({ state: "visible", timeout: 30000 }); log("report rendered (refresh button visible)"); }
  catch { log("refresh button not visible after 30s; will still try selectors"); await page.waitForTimeout(4000); }

  // click the refresh button — actual new-UI text is "Refresh Your 3B Report" (green). Fallbacks incl. the banner link + older "Order An Updated One".
  let clicked = false;
  for (const s of [
    'button:has-text("Refresh Your 3B Report")', 'a:has-text("Refresh Your 3B Report")', 'text="Refresh Your 3B Report"',
    'a:has-text("Refresh your 3B report")', '*:has-text("Refresh Your 3B Report"):visible',
    'button:has-text("Order An Updated One")', 'text="Order An Updated One"',
  ]) {
    try { const el = page.locator(s).first(); await el.waitFor({ state: "visible", timeout: 8000 }); await el.scrollIntoViewIfNeeded(); await el.click(); clicked = true; log("CLICKED refresh via " + s); break; } catch {}
  }
  if (!clicked) { log("could not find 'Order An Updated One' button"); await page.screenshot({ path: "/tmp/fsn-order/no-button.png", fullPage: true }); }
  const dateText = async () => page.evaluate(() => {
    const el = (Array.from(document.querySelectorAll("*")) as HTMLElement[]).find(e => /report date\s*:\s*\d/i.test(e.textContent || "") && (e.textContent || "").length < 120);
    const m = (el?.textContent || "").match(/report date\s*:\s*([\d\-/]+)/i); return m ? m[1] : "";
  });
  let dateBefore = "", dateAfter = "", confirmed = false;
  if (clicked) {
    dateBefore = await dateText();
    await page.waitForTimeout(2500);
    // the confirm modal: "Yes, Order Another Report"
    for (const s of ['button:has-text("Yes, Order Another Report")', 'text="Yes, Order Another Report"', '*:has-text("Yes, Order Another Report"):visible']) {
      try { const el = page.locator(s).first(); await el.waitFor({ state: "visible", timeout: 4000 }); await el.click(); confirmed = true; log("CONFIRMED: Yes, Order Another Report"); break; } catch {}
    }
    if (!confirmed) log("WARN: confirm button 'Yes, Order Another Report' not found");
    log("ordered — waiting for new report to generate (polling up to ~6 min)...");
    // MFSN re-pulls the bureaus; takes a few minutes. Poll the report date until it changes.
    for (let i = 0; i < 60; i++) {
      await page.waitForTimeout(6000);
      try { await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {}); } catch {}
      dateAfter = await dateText();
      if (dateAfter && dateAfter !== dateBefore) { log("REPORT DATE CHANGED: " + dateBefore + " -> " + dateAfter); break; }
      if (i % 5 === 0) log(`  still processing... ${(i + 1) * 6}s (date still ${dateAfter || dateBefore})`);
    }
    await page.screenshot({ path: "/tmp/fsn-order/after-order.png", fullPage: true });
    log("URL now: " + page.url());
  }
  log("ORDER_DONE " + JSON.stringify({ clicked, confirmed, dateBefore, dateAfter, changed: !!dateAfter && dateAfter !== dateBefore, url: page.url() }));
  await page.waitForTimeout(120000); // keep open so Phillip can watch it finish
} catch (e) {
  console.error("ORDER FAIL", (e as Error).message);
  await page.screenshot({ path: "/tmp/fsn-order/error.png", fullPage: true }).catch(() => {});
} finally { await browser.close().catch(() => {}); }
