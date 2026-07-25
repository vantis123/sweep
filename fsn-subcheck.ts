/**
 * fsn-subcheck — lightweight SUBSCRIPTION check for one MFSN client via a real browser.
 * Logs in (reusing the proven fsnLogin anti-detection flow), then classifies the landing page:
 *   active          -> logged in, normal dashboard
 *   no_subscription -> logged in but on a reactivation/suspended/expired page (payment lapsed = cancelled)
 *   password_reset  -> provider forces a password change
 *   bad_credentials -> login rejected
 * No report capture — just login + read the landing, so it's fast and gentle (one at a time avoids the
 * rate limit that rapid raw-HTTP tripped).
 */
import { chromium } from "playwright";
import { fsnLogin } from "@sweep/playwright-flows";

const [username, password] = process.argv.slice(2);

const REACTIVATE = /reactivat|suspend|expired|past[\s-]?due|renew now|subscription (?:has )?lapsed|payment (?:failed|declined|past due|required)|account (?:is )?inactive|not active|cancel/i;

const browser = await chromium.launch({
  headless: true,
  args: ["--window-size=1920,1200", "--disable-blink-features=AutomationControlled"],
});
try {
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1200 },
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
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
  const ctx: any = { page, context, sandboxDir: "/tmp", log: () => {}, warnings: [], screenshots: [] };

  try {
    await fsnLogin(ctx, username, password);          // throws on pwd-reset / total login failure
    const url = (page.url() || "").toLowerCase();
    let body = "";
    try { body = (await page.content()).toLowerCase(); } catch {}
    const status = REACTIVATE.test(url + " " + body.slice(0, 20000)) ? "no_subscription" : "active";
    console.log("SUBRESULT " + JSON.stringify({ status, url }));
  } catch (e) {
    const m = (e as Error).message || "";
    // On failure, inspect the actual landing to distinguish REAL bad-creds from a rate-limit/block —
    // otherwise a 429 masquerades as "cancelled". This is the whole ballgame for accuracy.
    let url = "", body = "";
    try { url = (page.url() || "").toLowerCase(); } catch {}
    try { body = (await page.content()).toLowerCase(); } catch {}
    let status: string;
    if (/password|reset|change-required/i.test(m) || /password-recovery|change-required/.test(url)) {
      status = "password_reset";
    } else if (/429|too many|rate.?limit|temporarily blocked|unusual traffic|access denied|forbidden/i.test(url + " " + body.slice(0, 8000)) ||
               /fields not found/i.test(m)) {
      status = "rate_limited";                         // NOT a real answer — retry later
    } else if (/invalid-login|error=/.test(url)) {
      status = "bad_credentials";
    } else {
      status = "login_failed";                         // ambiguous — flag for manual/retry, do NOT call cancelled
    }
    console.log("SUBRESULT " + JSON.stringify({ status, url: url.slice(-60), error: m.slice(0, 100) }));
  }
} catch (e) {
  console.log("SUBRESULT " + JSON.stringify({ status: "error", error: (e as Error).message.slice(0, 120) }));
} finally {
  await browser.close();
}
