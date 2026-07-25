/**
 * fsn-explore — walkthrough helper for finding the MFSN "refresh report" control.
 * Logs into a client's MyFreeScoreNow (reusing the known-good login flow), screenshots
 * the dashboard, and dumps every visible button/link/clickable text so we can identify
 * the refresh/update-report action and wire fsnRefreshReport against real selectors.
 *
 * Usage: node_modules/.bin/tsx fsn-explore.ts <username> <password>
 * Output: /tmp/fsn-explore/ (dashboard.png + controls.json)
 */
import { chromium } from "playwright";
import { fsnLogin } from "@sweep/playwright-flows";
import * as fs from "fs";

const OUT = "/tmp/fsn-explore";
fs.mkdirSync(OUT, { recursive: true });

const [username, password] = process.argv.slice(2);
if (!username || !password) { console.error("need <username> <password>"); process.exit(1); }

const browser = await chromium.launch({
  headless: false,
  args: ["--window-size=1920,1200", "--disable-blink-features=AutomationControlled"],
});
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
  await page.waitForTimeout(5000);
  await page.screenshot({ path: `${OUT}/dashboard.png`, fullPage: true });
  console.log("DASHBOARD URL:", page.url());

  // dump every clickable control (text + selector hints) — to find the refresh action
  const controls = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('a, button, [role="button"], input[type="button"], input[type="submit"], [onclick]')) as HTMLElement[];
    return els.map(el => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return null;
      const t = (el.textContent || (el as HTMLInputElement).value || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 60);
      if (!t) return null;
      return { text: t, tag: el.tagName.toLowerCase(), href: el.getAttribute("href") || "", id: el.id || "", cls: (el.className || "").toString().slice(0, 50) };
    }).filter(Boolean);
  });
  fs.writeFileSync(`${OUT}/controls.json`, JSON.stringify(controls, null, 2));
  const refreshish = (controls as any[]).filter(c => /refresh|update|renew|new report|pull|re-?run|get.*report|latest/i.test(c.text + " " + c.href));
  console.log("\nCANDIDATE REFRESH CONTROLS:", JSON.stringify(refreshish, null, 2));
  console.log(`\nFull control list + screenshot in ${OUT}/. Leaving browser OPEN 5 min so Phillip can point at the refresh button.`);
  await page.waitForTimeout(300000);
} catch (e) {
  console.error("EXPLORE FAIL", (e as Error).message);
  await page.screenshot({ path: `${OUT}/error.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close().catch(() => {});
}
