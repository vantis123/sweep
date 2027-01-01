/**
 * SmartCredit capture flow.
 *
 * Headful-stealth SmartCredit pull.
 * SmartCredit (member.smartcredit.com) uses bot detection, so we:
 *   1. Mask webdriver fingerprints (headful stealth pattern)
 *   2. Login with email + password
 *   3. Navigate to the 3-Bureau Credit Report page
 *   4. Scroll to load all lazy content
 *   5. Capture via print popup → download → tradeline loop (ConsumerDirect engine)
 *
 * Unlike FSN/IIQ, SmartCredit may show a "security verification" interstitial
 * or a billing banner — both are handled without aborting.
 */

import type { Page } from "playwright";
import { readFile } from "node:fs/promises";
import { sleep, scrollPass, findVisible, snap } from "./util.ts";
import type { CaptureSource, FlowContext } from "./types.ts";

async function extractPdfText(path: string): Promise<string> {
  try {
    const { PDFParse } = await import("pdf-parse");
    const buf = await readFile(path);
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    const result = await parser.getText();
    await parser.destroy();
    if (Array.isArray(result.pages)) {
      return result.pages
        .map((p: { text?: string }) => p.text ?? "")
        .filter(Boolean)
        .join("\n\n");
    }
    return (result as { text?: string }).text ?? "";
  } catch {
    return "";
  }
}

const SC_LOGIN_URLS = [
  "https://member.smartcredit.com/login",
  "https://app.smartcredit.com/login",
  "https://www.smartcredit.com/login",
];

const SC_REPORT_URLS = [
  "https://member.smartcredit.com/reports/3b",
  "https://member.smartcredit.com/reports/3b/classic",
  "https://member.smartcredit.com/report/3b",
  "https://member.smartcredit.com/report",
  "https://member.smartcredit.com/credit-report",
  "https://member.smartcredit.com/dashboard/report",
  "https://member.smartcredit.com/member/credit-report/smart-3b/",
  "https://member.smartcredit.com/member/credit-report/smart-3b",
  "https://app.smartcredit.com/credit-report",
  "https://app.smartcredit.com/3b-report",
  "https://app.smartcredit.com/report",
  "https://member.smartcredit.com/3b-report",
  "https://www.smartcredit.com/credit-report",
  "https://www.smartcredit.com/3b-report",
];

const SPA_404_PHRASES = [
  "this page doesn't exist",
  "page not found",
];

const BOT_PHRASES = [
  "security verification",
  "verify you are human",
  "are you a robot",
  "captcha",
  "unusual traffic",
  "security service",
];

const AUTH_FAIL_PHRASES = [
  "invalid email",
  "invalid password",
  "incorrect password",
  "invalid login credentials",
  "invalid login",
  "login failed",
  "unable to log in",
  "does not match",
  "not recognized",
];

const BILLING_PHRASES = [
  "subscription",
  "expired",
  "renew",
  "plan has expired",
];

export async function smartcreditLogin(
  ctx: FlowContext,
  username: string,
  password: string
): Promise<void> {
  // Mask webdriver fingerprint before any navigation (headful stealth pattern)
  await ctx.page.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  });

  let lastErr: Error | null = null;

  for (const loginUrl of SC_LOGIN_URLS) {
    try {
      ctx.log(`  -> Trying SmartCredit: ${loginUrl}`);
      await ctx.page.goto(loginUrl, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await sleep(3000);

      // Bot-wall detection on login page
      const bodyText = await ctx.page.evaluate(() =>
        (document.body?.innerText || "").toLowerCase()
      );
      if (BOT_PHRASES.some((p) => bodyText.includes(p))) {
        throw new Error(
          "SmartCredit bot wall detected on login page — headful mode required"
        );
      }

      const userField = await findVisible(ctx.page, [
        'input[name="loginId"]',
        "#loginId",
        'input[name="email"]',
        'input[type="email"]',
        'input[name="username"]',
        'input[name="userName"]',
        "#email",
        "#login-email",
        "#username",
        'input[placeholder*="email" i]',
        'input[autocomplete="username"]',
      ]);
      const passField = await findVisible(ctx.page, [
        'input[name="password"]',
        'input[type="password"]',
        "#password",
      ]);

      if (!userField || !passField) {
        ctx.log(`  -> Login fields not found at ${loginUrl}, trying next`);
        continue;
      }

      ctx.log("  -> Filling credentials");
      await ctx.page.fill(userField, username);
      await sleep(400);
      await ctx.page.fill(passField, password);
      await sleep(700);

      const submitSelectors = [
        'button[type="submit"]',
        'button:has-text("Sign In")',
        'button:has-text("Log In")',
        'button:has-text("Login")',
        ".login-btn",
        ".btn-login",
        'a:has-text("Sign In")',
      ];
      const submit = await findVisible(ctx.page, submitSelectors);
      if (submit) {
        await ctx.page.click(submit);
      } else {
        await ctx.page.press(passField, "Enter");
      }

      try {
        await ctx.page.waitForNavigation({ waitUntil: "networkidle", timeout: 25000 });
      } catch {
        await sleep(7000);
      }

      const finalUrl = ctx.page.url();
      ctx.log(`  -> Post-login URL: ${finalUrl}`);

      // Bot-wall detection after login
      const postBody = await ctx.page.evaluate(() =>
        (document.body?.innerText || "").toLowerCase()
      );
      if (BOT_PHRASES.some((p) => postBody.includes(p))) {
        throw new Error("SmartCredit security check after login — try again later");
      }

      const stillOnLogin =
        finalUrl.includes("/login") ||
        finalUrl.includes("/signin") ||
        finalUrl.includes("auth.smartcredit.com") ||
        finalUrl.includes("/oauth2/authorize");

      // Auth-failure detection
      if (stillOnLogin && AUTH_FAIL_PHRASES.some((p) => postBody.includes(p))) {
        throw new Error("SmartCredit login failed — invalid credentials");
      }

      if (stillOnLogin) {
        // SPA: might have navigated in-place — check for dashboard hints
        const hints = await ctx.page.$$(
          'nav, .dashboard, .sidebar, [class*="dashboard"], [class*="member"]'
        );
        if (hints.length === 0) {
          ctx.log(`  -> Landed on ${finalUrl} — not a dashboard, trying next`);
          continue;
        }
      }

      if (
        /\/enroll\//i.test(finalUrl) ||
        /\/signup\b/i.test(finalUrl)
      ) {
        ctx.log(`  -> Landed on ${finalUrl} — not a dashboard, trying next`);
        continue;
      }

      // Billing interstitial — creds are valid, warn but don't abort
      if (BILLING_PHRASES.some((p) => postBody.includes(p)) && !stillOnLogin) {
        ctx.warnings.push("SmartCredit account has a billing/subscription issue");
      }

      ctx.log(`  -> SmartCredit login OK`);
      return;
    } catch (err) {
      lastErr = err as Error;
      ctx.log(`  -> ${loginUrl} threw: ${(err as Error).message}`);
    }
  }

  throw lastErr ?? new Error("SmartCredit login failed on all known URLs");
}

async function dismissModalOverlay(ctx: FlowContext): Promise<void> {
  try {
    const modal = ctx.page.locator('[data-test-id="dialog-modal-overlay"], [class*="modal"], [role="dialog"]');
    if (await modal.isVisible({ timeout: 2000 })) {
      ctx.log("  -> Dismissing modal overlay");
      const closeBtn = ctx.page.locator(
        '[data-test-id="dialog-modal-overlay"] button[aria-label="Close"], ' +
        '[class*="modal"] button[aria-label="Close"], ' +
        '[role="dialog"] button[aria-label="Close"], ' +
        '[class*="modal-close"], [class*="close-button"], ' +
        'button:has-text("Close"), button:has-text("×")'
      ).first();
      if (await closeBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
        await closeBtn.click();
      } else {
        await ctx.page.keyboard.press("Escape");
      }
      await sleep(500);
      if (await modal.isVisible({ timeout: 500 }).catch(() => false)) {
        await ctx.page.keyboard.press("Escape");
        await sleep(500);
      }
    }
  } catch {}
}

function isSpa404(bodyText: string): boolean {
  const lower = bodyText.toLowerCase();
  if (SPA_404_PHRASES.some((p) => lower.includes(p))) return true;
  // Match an actual "404" heading — e.g. a line that is just "404" or "Error 404"
  if (/\b404\b/.test(lower) && /\berror\b/.test(lower)) return true;
  return false;
}

async function navigateToReport(
  ctx: FlowContext
): Promise<{ url: string; source: CaptureSource } | null> {
  ctx.log("  -> Looking for report link in nav");

  await dismissModalOverlay(ctx);

  // Skip "View Report" — it navigates to the 1B report, not the 3B
  for (const text of ["Credit Report", "3B Report", "View Full Report"]) {
    try {
      const el = ctx.page.getByText(text, { exact: true }).first();
      if (await el.isVisible({ timeout: 1500 })) {
        ctx.log(`  -> Clicking text: "${text}"`);
        await el.click();
        await sleep(6000);
        const bodyText = await ctx.page.evaluate(() => document.body?.innerText || "");
        if (isSpa404(bodyText)) {
          ctx.log(`  -> SPA 404 after clicking "${text}", trying next`);
          continue;
        }
        return { url: ctx.page.url(), source: "smartcredit" };
      }
    } catch {}
  }

  for (const url of SC_REPORT_URLS) {
    try {
      ctx.log(`  -> Trying direct URL: ${url}`);
      const resp = await ctx.page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: 15000,
      });
      if (resp && resp.status() < 400) {
        await sleep(4000);
        const bodyText = await ctx.page.evaluate(() => document.body?.innerText || "");
        if (isSpa404(bodyText)) {
          ctx.log(`  -> SPA 404 at ${url}, trying next`);
          continue;
        }
        const finalUrl = ctx.page.url();
        if (!finalUrl.endsWith("/dashboard") && !finalUrl.endsWith("/login")) {
          return { url: finalUrl, source: "smartcredit" };
        }
      }
    } catch {}
  }
  return null;
}

export async function smartcreditCaptureReport(
  ctx: FlowContext
): Promise<{ text: string; source: CaptureSource; pdfPath?: string }> {
  await sleep(4000);
  await snap(ctx, ctx.page, "smartcredit-dashboard");

  const currentUrl = ctx.page.url();
  if (
    /^https?:\/\/(www\.)?smartcredit\.com/i.test(currentUrl) &&
    !/member\.smartcredit\.com/i.test(currentUrl) &&
    !/app\.smartcredit\.com/i.test(currentUrl)
  ) {
    throw new Error(
      "Landed on the public smartcredit.com marketing site, not a member dashboard. " +
      "Client may not have an active SmartCredit subscription."
    );
  }

  const nav = await navigateToReport(ctx);
  if (!nav) {
    ctx.warnings.push("Could not navigate to a credit-report page; capturing dashboard");
  }

  const reportText = await ctx.page.evaluate(() =>
    (document.body?.innerText || "").toLowerCase()
  );
  if (!reportText.includes("account history")) {
    throw new Error(
      "SmartCredit /reports/3b page does not contain Account History — client may not " +
      "have an existing 3B report. Will not order one automatically."
    );
  }

  ctx.log("  -> Scrolling to trigger lazy content");
  await scrollPass(ctx.page, 20);
  await sleep(2000);
  await snap(ctx, ctx.page, "smartcredit-credit-report");

  const printResult = await tryPrintFlow(ctx);
  if (printResult.captured && printResult.text.length >= 200) {
    ctx.log(`  -> PRINT CAPTURED via ${printResult.source} (${printResult.text.length} chars)`);
    return {
      text: printResult.text,
      source: printResult.source,
      pdfPath: printResult.pdfPath,
    };
  }
  if (printResult.captured) {
    ctx.log(`  -> Print path returned thin text (${printResult.text.length} chars) — falling back to tradeline loop`);
  } else {
    ctx.log(`  -> Print path no-op (${printResult.reason}) — falling back`);
  }

  const seeDetailsCount = await ctx.page.locator('text="See Details"').count();
  ctx.log(`  -> See Details elements: ${seeDetailsCount}`);

  if (seeDetailsCount === 0) {
    const text = await ctx.page.evaluate(() => document.body?.innerText || "");
    return { text, source: nav?.source ?? "smartcredit" };
  }

  ctx.log(`  -> Per-tradeline capture loop`);
  const segments: string[] = [];
  let captured = 0;
  let failed = 0;

  for (let i = 0; i < seeDetailsCount; i++) {
    try {
      const el = ctx.page.locator('text="See Details"').nth(i);
      await el.scrollIntoViewIfNeeded({ timeout: 3000 });
      await sleep(150);
      await el.click({ timeout: 3000 });
      await sleep(400);

      const segment = await ctx.page.evaluate(() => {
        const seeLessEls = Array.from(document.querySelectorAll("*")).filter((el) => {
          const t = (el.textContent || "").trim();
          return /See Less\s*$/.test(t) && el.children.length < 5;
        });
        if (seeLessEls.length === 0) return null;
        const seeLessEl = seeLessEls[seeLessEls.length - 1];
        if (!seeLessEl) return null;
        let container: Element | null = seeLessEl;
        for (let depth = 0; depth < 12 && container; depth++) {
          if (container.textContent && /Account Name/i.test(container.textContent)) break;
          container = container.parentElement;
        }
        if (!container) return null;
        return (container as HTMLElement).innerText || container.textContent || "";
      });

      if (segment && segment.length > 200) {
        segments.push(`\n=== Tradeline ${i + 1} ===\n${segment}\n`);
        captured++;
      }

      if ((i + 1) % 10 === 0) {
        ctx.log(`     ... ${i + 1}/${seeDetailsCount} processed (${captured} ok, ${failed} failed)`);
      }
    } catch {
      failed++;
    }
  }

  ctx.log(`  -> Tradeline capture: ${captured} ok / ${failed} failed / ${seeDetailsCount} total`);

  const baselineText = await ctx.page.evaluate(() => document.body?.innerText || "");
  const fullText = baselineText + "\n\n=== EXPANDED TRADELINES ===\n" + segments.join("\n");

  return { text: fullText, source: "smartcredit-tradeline-loop" };
}

interface PrintResult {
  captured: boolean;
  source: CaptureSource;
  text: string;
  pdfPath?: string;
  reason?: string;
}

async function tryPrintFlow(ctx: FlowContext): Promise<PrintResult> {
  const page = ctx.page;
  const context = ctx.context;
  let popupPage: Page | null = null;
  let downloadPath: string | null = null;
  let printCalled = false;

  await page.evaluate(() => {
    (window as any).__printIntercepted = false;
    const orig = window.print;
    window.print = function () {
      (window as any).__printIntercepted = true;
    };
  });

  const popupPromise = context
    .waitForEvent("page", { timeout: 8000 })
    .then((p) => { popupPage = p; return p; })
    .catch(() => null);
  const downloadPromise = page
    .waitForEvent("download", { timeout: 8000 })
    .then(async (d) => {
      const fileName = `sc-print-download-${Date.now()}.pdf`;
      const path = `${ctx.sandboxDir}/${fileName}`;
      await d.saveAs(path);
      downloadPath = path;
      return d;
    })
    .catch(() => null);

  await dismissModalOverlay(ctx);

  let clicked = false;
  for (const sel of [
    'button:has-text("Print Selected Document")',
    'button[aria-label*="Print"]',
    'button:has-text("Print")',
  ]) {
    try {
      const all = page.locator(sel);
      const count = await all.count();
      for (let i = 0; i < count; i++) {
        const el = all.nth(i);
        if (await el.isVisible({ timeout: 2000 })) {
          await el.click();
          clicked = true;
          break;
        }
      }
      if (clicked) break;
    } catch (e) {
      ctx.log(`  -> Print click error for ${sel}: ${(e as Error).message}`);
    }
  }

  if (!clicked) {
    // Fallback: generate PDF directly from the current page
    ctx.log("  -> Print button not found — falling back to page.pdf()");
    try {
      await page.emulateMedia({ media: "screen" });
      const pdfPath = `${ctx.sandboxDir}/sc-page-pdf-${Date.now()}.pdf`;
      await page.pdf({
        path: pdfPath,
        format: "Letter",
        printBackground: true,
        margin: { top: "0.4in", bottom: "0.4in", left: "0.4in", right: "0.4in" },
      });
      const text = await page.evaluate(() => document.body?.innerText || "");
      if (text.length >= 200) {
        return { captured: true, source: "smartcredit", text, pdfPath };
      }
      const fromPdf = await extractPdfText(pdfPath);
      if (fromPdf.length > text.length) {
        return { captured: true, source: "smartcredit", text: fromPdf, pdfPath };
      }
      return { captured: true, source: "smartcredit", text, pdfPath };
    } catch (e) {
      ctx.log(`  -> page.pdf() fallback failed: ${e}`);
      return { captured: false, source: "smartcredit", text: "", reason: "print button not found and page.pdf() failed" };
    }
  }

  await sleep(3000);
  printCalled = await page.evaluate(() => !!(window as any).__printIntercepted);
  await Promise.race([popupPromise, downloadPromise, sleep(5000)]);

  if (popupPage) {
    const p = popupPage as Page;
    try {
      await p.waitForLoadState("domcontentloaded", { timeout: 15000 });
      await sleep(3000);
      await p.emulateMedia({ media: "screen" });
      await scrollPass(p, 20);
      await sleep(1000);

      let text = await p.evaluate(() => document.body?.innerText || "");
      const pdfPath = `${ctx.sandboxDir}/sc-print-popup-${Date.now()}.pdf`;
      await p.pdf({
        path: pdfPath,
        format: "Letter",
        printBackground: true,
        margin: { top: "0.4in", bottom: "0.4in", left: "0.4in", right: "0.4in" },
      });

      if (text.length < 200) {
        const fromPdf = await extractPdfText(pdfPath);
        if (fromPdf.length > text.length) text = fromPdf;
      }

      return { captured: true, source: "smartcredit-print-popup", text, pdfPath };
    } finally {
      await p.close().catch(() => {});
    }
  }

  if (downloadPath) {
    const text = await extractPdfText(downloadPath);
    return { captured: true, source: "smartcredit-print-download", text, pdfPath: downloadPath };
  }

  if (printCalled) {
    await page.emulateMedia({ media: "screen" });
    await sleep(1500);
    const text = await page.evaluate(() => document.body?.innerText || "");
    return { captured: true, source: "smartcredit", text };
  }

  // Same-tab print navigation: clicking Print navigated to /reports/3b/print
  // in the same tab (no popup, no download, no window.print). The print page
  // contains the report twice, so go back to the original page and capture there.
  if (/\/print\b/i.test(page.url())) {
    ctx.log("  -> Print navigated same tab to /print — going back to original page");
    await page.goBack({ waitUntil: "domcontentloaded", timeout: 15000 });
    await sleep(3000);
    await scrollPass(page, 20);
    await sleep(1000);
    const text = await page.evaluate(() => document.body?.innerText || "");
    return { captured: true, source: "smartcredit", text };
  }

  return { captured: false, source: "smartcredit", text: "", reason: "no popup, no download, no intercept" };
}
