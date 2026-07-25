/**
 * fsn-map-confirm — maps the MFSN "Order Updated Report" confirm step WITHOUT ordering.
 * Logs in, clicks "Order Updated Report", lands on the confirm page, screenshots + dumps
 * the page text and all buttons. Does NOT click any confirm/order button.
 *
 * Usage: node_modules/.bin/tsx fsn-map-confirm.ts <username> <password>
 * Output: /tmp/fsn-confirm/ (confirm.png + confirm-controls.json + confirm-text.txt)
 */
import { chromium } from "playwright";
import { fsnLogin } from "@sweep/playwright-flows";
import * as fs from "fs";

const OUT = "/tmp/fsn-confirm";
fs.mkdirSync(OUT, { recursive: true });
const [username, password] = process.argv.slice(2);
if (!username || !password) { console.error("need <username> <password>"); process.exit(1); }

const browser = await chromium.launch({ headless: false, args: ["--window-size=1920,1200", "--disable-blink-features=AutomationControlled"] });
const context = await browser.newContext({
  viewport: { width: 1920, height: 1200 },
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
const ctx: any = { page, context, sandboxDir: OUT, log: (m: string) => console.log("[fsn]", m), warnings: [], screenshots: [] };

try {
  await fsnLogin(ctx, username, password);
  await page.waitForTimeout(4000);

  // Click the "Order Updated Report" link (lands on the confirm page — does NOT order yet)
  const sels = ['a:has-text("Order Updated Report")', 'text="Order Updated Report"', 'a[href*="3b/confirm"]'];
  let clicked = false;
  for (const s of sels) {
    try { const el = page.locator(s).first(); await el.waitFor({ state: "visible", timeout: 2500 }); await el.click(); clicked = true; console.log("[fsn] clicked:", s); break; } catch {}
  }
  if (!clicked) { console.log("[fsn] link not found, navigating directly"); await page.goto("https://member.myfreescorenow.com/member/credit-report/3b/confirm.htm", { waitUntil: "domcontentloaded" }); }
  await page.waitForTimeout(4000);

  console.log("CONFIRM URL:", page.url());
  await page.screenshot({ path: `${OUT}/confirm.png`, fullPage: true });

  const dump = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('a, button, input[type="button"], input[type="submit"], [role="button"]')) as HTMLElement[];
    const controls = btns.map(el => {
      const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return null;
      const t = (el.textContent || (el as HTMLInputElement).value || "").trim().replace(/\s+/g, " ").slice(0, 60);
      if (!t) return null;
      return { text: t, tag: el.tagName.toLowerCase(), href: el.getAttribute("href") || "", id: el.id || "", cls: (el.className || "").toString().slice(0, 50) };
    }).filter(Boolean);
    const bodyText = (document.body.innerText || "").replace(/\n{2,}/g, "\n").slice(0, 2500);
    return { controls, bodyText };
  });
  fs.writeFileSync(`${OUT}/confirm-controls.json`, JSON.stringify(dump.controls, null, 2));
  fs.writeFileSync(`${OUT}/confirm-text.txt`, dump.bodyText);
  console.log("\n=== CONFIRM PAGE BUTTONS ===\n", JSON.stringify(dump.controls, null, 2));
  console.log("\n=== CONFIRM PAGE TEXT (first 1200) ===\n", dump.bodyText.slice(0, 1200));
  console.log("\n[fsn] NOT clicking confirm. Browser open 3 min.");
  await page.waitForTimeout(180000);
} catch (e) {
  console.error("MAP FAIL", (e as Error).message);
  await page.screenshot({ path: `${OUT}/error.png`, fullPage: true }).catch(() => {});
} finally { await browser.close().catch(() => {}); }
