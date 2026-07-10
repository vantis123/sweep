import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import type { Page, Response } from "playwright";
import type { FlowContext } from "./types.ts";

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Thrown when a portal/bureau returns a datacenter-IP block, a Cloudflare
 * challenge, or an HTTP 403/429. This is the failure mode the Railway runner
 * hits that used to be indistinguishable from "the client has no report".
 * Callers surface this distinctly (stage: "blocked") so the operator knows to
 * route the pull through a residential/stealth proxy instead of assuming the
 * account is empty.
 */
export class BlockedError extends Error {
  readonly blocked = true;
  constructor(message: string) {
    super(message);
    this.name = "BlockedError";
  }
}

// Body/HTML markers that mean an edge (Cloudflare/Akamai/Incapsula/WAF)
// interstitial or block page loaded instead of the real portal.
const BLOCK_MARKERS = [
  "just a moment",
  "attention required",
  "cf-chl", // cloudflare challenge script/element
  "cf_chl",
  "checking your browser before accessing",
  "enable javascript and cookies to continue",
  "access denied",
  "you have been blocked",
  "please verify you are a human",
  "verifying you are human",
  "ddos protection by",
  "request unsuccessful. incapsula",
  "error 1020", // cloudflare access-rule block
  "error 1015", // cloudflare rate-limited
];

// HTTP statuses that mean blocked/rate-limited (as opposed to a transient 5xx,
// which is retried rather than surfaced as a block).
const BLOCK_STATUSES = new Set([403, 429]);

/** Marker-only block check against a chunk of page text/HTML. */
export function detectBlockText(text: string | null | undefined): string | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  const hit = BLOCK_MARKERS.find((m) => lower.includes(m));
  return hit
    ? `Portal returned a bot-challenge/block page (matched "${hit}"). This is an IP/Cloudflare block, not an empty account — retry from a residential/stealth proxy.`
    : null;
}

/**
 * Inspect an HTTP response + the rendered page for a block/challenge/403.
 * Returns a human-readable reason when blocked, null when the page looks real.
 */
export async function detectBlock(
  page: Page,
  response: Response | null | undefined
): Promise<string | null> {
  const status = response?.status();
  if (status && BLOCK_STATUSES.has(status)) {
    return `Portal returned HTTP ${status} (blocked/rate-limited). This is an IP block, not an empty account — retry from a residential/stealth proxy.`;
  }
  let html = "";
  try {
    html = await page.content();
  } catch {
    /* page may be mid-navigation; fall through to null */
  }
  return detectBlockText(html);
}

/**
 * page.goto with bounded retry + exponential backoff + jitter, and block
 * detection. Transient failures (timeouts, network errors, 5xx) are retried;
 * a detected block is NOT retried (same IP will keep being blocked) and is
 * surfaced immediately as a BlockedError. Auth steps are unchanged — this only
 * hardens the navigation itself.
 */
export async function gotoWithRetry(
  ctx: FlowContext,
  url: string,
  opts: Parameters<Page["goto"]>[1],
  attempts = 3,
  baseDelayMs = 1500
): Promise<Response | null> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const resp = await ctx.page.goto(url, opts);
      const blockReason = await detectBlock(ctx.page, resp);
      if (blockReason) throw new BlockedError(blockReason);
      return resp;
    } catch (err) {
      if (err instanceof BlockedError) throw err; // never retry a block
      lastErr = err;
      if (attempt < attempts - 1) {
        const backoff = baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 500);
        ctx.log(
          `  -> nav attempt ${attempt + 1}/${attempts} failed (${(err as Error).message.split("\n")[0]}); retrying in ${backoff}ms`
        );
        await sleep(backoff);
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** True when the captured text carries a positive 3-bureau report signal. */
export function hasReportSignal(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  const bureaus =
    Number(lower.includes("equifax")) +
    Number(lower.includes("experian")) +
    Number(lower.includes("transunion"));
  return bureaus >= 3;
}

export function ts(): string {
  return new Date().toISOString().slice(11, 19);
}

export function defaultLogger(line: string) {
  console.log(`[${ts()}] ${line}`);
}

export async function ensureSandbox(dir: string | undefined): Promise<string> {
  const path = resolve(dir ?? ".bank-sandbox");
  await mkdir(path, { recursive: true });
  return path;
}

export async function snap(
  ctx: FlowContext,
  page: Page,
  label: string
): Promise<string | null> {
  try {
    const path = resolve(ctx.sandboxDir, `${label}-${Date.now()}.png`);
    await page.screenshot({ path, fullPage: true });
    ctx.screenshots.push(path);
    ctx.log(`  -> screenshot: ${path}`);
    return path;
  } catch (err) {
    ctx.log(`  -> screenshot ${label} failed: ${(err as Error).message}`);
    return null;
  }
}

/** Scroll the page to trigger lazy-loaded content. */
export async function scrollPass(page: Page, passes = 20, stepPx = 800, delayMs = 400) {
  await page.evaluate(
    async ({ passes, stepPx, delayMs }) => {
      for (let i = 0; i < passes; i++) {
        window.scrollBy(0, stepPx);
        await new Promise((r) => setTimeout(r, delayMs));
      }
      window.scrollTo(0, 0);
    },
    { passes, stepPx, delayMs }
  );
}

/** Best-effort visible-element finder across a list of selectors. */
export async function findVisible(page: Page, selectors: string[]): Promise<string | null> {
  for (const sel of selectors) {
    try {
      const el = await page.$(sel);
      if (el && (await el.isVisible())) return sel;
    } catch {}
  }
  return null;
}
