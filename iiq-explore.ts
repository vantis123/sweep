/**
 * iiq-explore — log into IdentityIQ, find the "refresh/update report" control.
 * Screenshots the dashboard + the CreditReport page and dumps every clickable control so we can
 * identify the refresh button and build the IIQ refresh tool. Holds the browser open ~12 min.
 *
 * Usage: node_modules/.bin/tsx iiq-explore.ts <username> <password> <last4>
 * Output: /tmp/iiq-explore/ (dashboard.png, report.png, controls.json)
 */
import { chromium } from "playwright";
import { iiqLogin } from "@sweep/playwright-flows";
import * as fs from "fs";

const OUT = "/tmp/iiq-explore"; fs.mkdirSync(OUT, { recursive: true });
const [username, password, last4] = process.argv.slice(2);
if (!username || !password) { console.error("need <username> <password> [last4]"); process.exit(1); }

const browser = await chromium.launch({ headless: false, args: ["--window-size=1600,1100", "--disable-blink-features=AutomationControlled"] });
const context = await browser.newContext({ viewport: { width: 1600, height: 1100 }, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36", acceptDownloads: true });
await context.addInitScript(() => { Object.defineProperty(navigator, "webdriver", { get: () => undefined }); Object.defineProperty(navigator, "plugins", { get: () => [1,2,3] }); /* @ts-ignore */ window.chrome = { runtime: {} }; });
const page = await context.newPage();
const ctx: any = { page, context, sandboxDir: OUT, log: (m: string) => console.log("[iiq]", m), warnings: [], screenshots: [] };

const dumpControls = async (tag: string) => {
  const controls = await page.evaluate(() => (Array.from(document.querySelectorAll('a, button, input[type="button"], input[type="submit"], [role="button"], [onclick]')) as HTMLElement[])
    .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
    .map(e => { const t = (e.textContent || (e as HTMLInputElement).value || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 60); return t ? { text: t, tag: e.tagName.toLowerCase(), href: e.getAttribute("href") || "", id: e.id || "" } : null; })
    .filter(Boolean));
  fs.writeFileSync(`${OUT}/${tag}-controls.json`, JSON.stringify(controls, null, 2));
  const refreshish = (controls as any[]).filter(c => /refresh|update|renew|new report|re-?pull|get.*report|latest|generate/i.test(c.text + " " + c.href + " " + c.id));
  console.log(`[iiq] ${tag} CANDIDATE REFRESH CONTROLS:`, JSON.stringify(refreshish, null, 2));
};

try {
  await iiqLogin(ctx, username, password, last4);
  await page.waitForTimeout(4000);
  console.log("[iiq] post-login URL:", page.url());
  await page.screenshot({ path: `${OUT}/dashboard.png`, fullPage: true });
  await dumpControls("dashboard");

  // also load the full report page
  try { await page.goto("https://member.identityiq.com/CreditReport.aspx", { waitUntil: "domcontentloaded", timeout: 30000 }); await page.waitForTimeout(6000); } catch {}
  console.log("[iiq] report URL:", page.url());
  await page.screenshot({ path: `${OUT}/report.png`, fullPage: true });
  await dumpControls("report");

  console.log("[iiq] HELD OPEN — NOT clicking anything. Phillip, point me at the refresh control. Browser open ~12 min.");
  await page.waitForTimeout(720000);
} catch (e) { console.error("IIQ EXPLORE FAIL", (e as Error).message); await page.screenshot({ path: `${OUT}/error.png` }).catch(() => {}); }
finally { await browser.close().catch(() => {}); }
