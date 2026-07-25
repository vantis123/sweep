/**
 * fsn-order-debug — step through the "Order An Updated One" flow and CAPTURE each step
 * so we see the real order/confirm dialog. Does NOT blindly click confirms.
 */
import { chromium } from "playwright";
import { fsnLogin } from "@sweep/playwright-flows";
import * as fs from "fs";

const OUT = "/tmp/fsn-order-dbg"; fs.mkdirSync(OUT, { recursive: true });
const [username, password] = process.argv.slice(2);

const browser = await chromium.launch({ headless: false, args: ["--window-size=1600,1100", "--disable-blink-features=AutomationControlled"] });
const context = await browser.newContext({ viewport: { width: 1600, height: 1100 }, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36", acceptDownloads: true });
await context.addInitScript(() => { Object.defineProperty(navigator, "webdriver", { get: () => undefined }); Object.defineProperty(navigator, "plugins", { get: () => [1,2,3] }); /* @ts-ignore */ window.chrome = { runtime: {} }; });
const page = await context.newPage();
const ctx: any = { page, context, sandboxDir: OUT, log: (m: string) => console.log("[fsn]", m), warnings: [], screenshots: [] };

const reportDate = async () => {
  return await page.evaluate(() => {
    const el = (Array.from(document.querySelectorAll("*")) as HTMLElement[]).find(e => /report date\s*:/i.test(e.textContent || "") && (e.textContent || "").length < 80);
    return el ? (el.textContent || "").trim().replace(/\s+/g, " ") : "";
  });
};
const dumpButtons = async (tag: string) => {
  const b = await page.evaluate(() => (Array.from(document.querySelectorAll('button, a, [role="button"]')) as HTMLElement[])
    .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
    .map(e => ({ text: (e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 50), cls: (e.className || "").toString().slice(0, 40) }))
    .filter(x => x.text));
  fs.writeFileSync(`${OUT}/${tag}-buttons.json`, JSON.stringify(b, null, 2));
  return b;
};

try {
  await fsnLogin(ctx, username, password);
  await page.waitForTimeout(3000);
  for (const s of ['a:has-text("Credit Report")', 'text="Credit Report"']) { try { await page.locator(s).first().click({ timeout: 2500 }); break; } catch {} }
  await page.waitForTimeout(5000);

  const before = await reportDate();
  console.log("[fsn] REPORT DATE BEFORE:", before);
  await page.screenshot({ path: `${OUT}/1-before.png`, fullPage: false });

  // click Order An Updated One
  let clicked = false;
  for (const s of ['button:has-text("Order An Updated One")', 'a:has-text("Order An Updated One")', 'text="Order An Updated One"']) {
    try { const el = page.locator(s).first(); await el.waitFor({ state: "visible", timeout: 3000 }); await el.click(); clicked = true; console.log("[fsn] clicked Order via", s); break; } catch {}
  }
  console.log("[fsn] order button clicked:", clicked);
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${OUT}/2-after-order-click.png`, fullPage: false });
  const modalBtns = await dumpButtons("after-order");
  console.log("[fsn] BUTTONS AFTER ORDER CLICK:", JSON.stringify(modalBtns.slice(0, 25)));

  // capture any modal text
  const modalText = await page.evaluate(() => {
    const m = document.querySelector('[role="dialog"], .modal, .MuiDialog-root, .swal2-popup');
    return m ? (m as HTMLElement).innerText.slice(0, 600) : "(no modal element found)";
  });
  console.log("[fsn] MODAL TEXT:", modalText);
  console.log("[fsn] STOP — not clicking further. Browser open 3 min to inspect.");
  await page.waitForTimeout(180000);
} catch (e) { console.error("DBG FAIL", (e as Error).message); await page.screenshot({ path: `${OUT}/error.png` }).catch(()=>{}); }
finally { await browser.close().catch(() => {}); }
