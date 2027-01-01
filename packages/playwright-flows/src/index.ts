/**
 * @sweep/playwright-flows
 *
 *   captureFSN({ username, password })          →  Promise<CaptureResult>
 *   captureIIQ({ username, password, last4 })   →  Promise<CaptureResult>
 *   captureSmartCredit({ username, password })   →  Promise<CaptureResult>
 *   captureFreezeCard({ username, password })    →  Promise<CaptureResult>
 *
 * Headed by default — Skool users see the bot work, builds trust.
 * Returns text suitable for piping into @sweep/parsers.
 */

import { chromium } from "playwright";
import { fsnLogin, fsnCaptureReport } from "./fsn.ts";
import { iiqLogin, iiqCaptureReport } from "./iiq.ts";
import { smartcreditLogin, smartcreditCaptureReport } from "./smartcredit.ts";
import { freezecardLogin, freezecardCaptureReport } from "./freezecard.ts";
import {
  readFreezeStatus,
  type FreezeCardResult,
} from "./freeze-manage.ts";
import { defaultLogger, ensureSandbox, hasReportSignal, detectBlockText, BlockedError } from "./util.ts";
import type {
  CaptureOptions,
  CaptureResult,
  FlowContext,
} from "./types.ts";

export type {
  CaptureCredentials,
  CaptureOptions,
  CaptureResult,
  CaptureSource,
  Platform,
} from "./types.ts";

export type {
  FreezeCardResult,
  BureauFreezeState,
  FreezeStatus,
} from "./freeze-manage.ts";

// Re-export the inner login/capture functions so test harnesses (like the
// stepper) can drive only part of the flow without duplicating Sweep's code.
export { iiqLogin, iiqCaptureReport } from "./iiq.ts";
export { fsnLogin, fsnCaptureReport } from "./fsn.ts";
export { smartcreditLogin, smartcreditCaptureReport } from "./smartcredit.ts";
export { freezecardLogin, freezecardCaptureReport } from "./freezecard.ts";

export async function captureFSN(opts: CaptureOptions): Promise<CaptureResult> {
  return runFlow("fsn", opts, async (ctx) => {
    await fsnLogin(ctx, opts.username, opts.password);
    return fsnCaptureReport(ctx);
  });
}

export async function captureIIQ(opts: CaptureOptions): Promise<CaptureResult> {
  // IIQ capture renders the report via page.pdf(), which only works in headless
  // Chromium. Force headless regardless of the caller's `headed` preference so
  // dashboard pulls (which default headed:true) don't throw "PDF generation is
  // only supported in headless mode".
  return runFlow("iiq", { ...opts, headed: false }, async (ctx) => {
    await iiqLogin(ctx, opts.username, opts.password, opts.last4);
    return iiqCaptureReport(ctx);
  });
}

export async function captureSmartCredit(opts: CaptureOptions): Promise<CaptureResult> {
  return runFlow("smartcredit", opts, async (ctx) => {
    await smartcreditLogin(ctx, opts.username, opts.password);
    return smartcreditCaptureReport(ctx);
  });
}

export async function captureFreezeCard(opts: CaptureOptions): Promise<CaptureResult> {
  return runFlow("freezecard", opts, async (ctx) => {
    await freezecardLogin(ctx, opts.username, opts.password);
    return freezecardCaptureReport(ctx);
  });
}

export async function freezeCardStatus(
  opts: CaptureOptions
): Promise<FreezeCardResult> {
  const log = opts.onLog ?? defaultLogger;
  const sandboxDir = await ensureSandbox(opts.sandboxDir);
  const headed = opts.headed ?? true;

  log(`FreezeCard status — SmartCredit — ${opts.username}`);
  const browser = await chromium.launch({ headless: !headed });
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  });
  const page = await context.newPage();
  const ctx: FlowContext = { page, context, sandboxDir, log, warnings: [], screenshots: [] };

  try {
    await smartcreditLogin(ctx, opts.username, opts.password);
    return await readFreezeStatus(ctx);
  } catch (err) {
    return {
      ok: false,
      states: [],
      warnings: ctx.warnings,
      error: (err as Error).message,
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

// ── plumbing ─────────────────────────────────────────────────────

async function runFlow(
  platform: "fsn" | "iiq" | "smartcredit" | "freezecard",
  opts: CaptureOptions,
  fn: (ctx: FlowContext) => Promise<{ text: string; source: CaptureResult["source"]; pdfPath?: string }>
): Promise<CaptureResult> {
  const log = opts.onLog ?? defaultLogger;
  const sandboxDir = await ensureSandbox(opts.sandboxDir);
  const headed = opts.headed ?? true;

  log(`Sweep capture — ${platform.toUpperCase()} — ${opts.username}`);
  log(`Headed: ${headed} · sandbox: ${sandboxDir}`);

  // Anti-bot-detection setup. IIQ and the new FSN tabbed UI both fingerprint
  // for Playwright/headless via navigator.webdriver, missing plugins, etc.
  const browser = await chromium.launch({
    headless: !headed,
    args: [
      "--window-size=1920,1200",
      "--disable-blink-features=AutomationControlled",
    ],
  });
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

  const ctx: FlowContext = {
    page,
    context,
    sandboxDir,
    log,
    warnings: [],
    screenshots: [],
  };

  try {
    const out = await fn(ctx);
    log(`Capture complete — ${out.text.length} chars`);
    const signal = hasReportSignal(out.text);
    const blockReason = signal ? null : detectBlockText(out.text);
    if (blockReason) log(`Capture blocked: ${blockReason}`);
    return {
      ok: signal,
      blocked: !!blockReason,
      platform,
      source: out.source,
      text: out.text,
      pdfPath: out.pdfPath,
      screenshots: ctx.screenshots,
      warnings: ctx.warnings,
      reportUrl: page.url(),
      error: blockReason ?? undefined,
    };
  } catch (err) {
    const msg = (err as Error).message;
    const blocked = err instanceof BlockedError;
    log(`Capture ${blocked ? "blocked" : "failed"}: ${msg}`);
    return {
      ok: false,
      blocked,
      platform,
      source: platform === "iiq" ? "iiq-credit-report" : platform === "smartcredit" ? "smartcredit" : platform === "freezecard" ? "freezecard" : "fsn-new",
      text: "",
      screenshots: ctx.screenshots,
      warnings: ctx.warnings,
      error: msg,
    };
  } finally {
    await browser.close().catch(() => {});
  }
}
